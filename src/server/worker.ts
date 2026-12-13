import 'dotenv/config';
import http from 'node:http';
import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { prisma } from './db';
import { connection, deadLetters, EVENT_CHANNEL, QUEUE, REDIS_URL } from './queue';
import { execute } from './engine/executor';
import { buildHandlers, Deps } from './engine/nodeHandlers';
import { runSandbox } from './engine/sandbox';
import { safeFetch } from './engine/ssrf';
import { makeLLM } from './ai/llm';
import { search } from './rag';
import { decrypt } from './security';
import { nodeSeconds, register, runsTotal } from './metrics';
import { startTelemetry } from './telemetry';
import type { Graph, NodeState, RunEvent } from '../shared/types';

const pub = new IORedis(REDIS_URL);
const llm = makeLLM();

function makeDeps(workspaceId: string, secrets: Record<string, string>, depth: number): Deps {
  return {
    llm, fetch: safeFetch, sandbox: runSandbox,
    rag: (q, k) => search(workspaceId, q, k),
    subflow: async (workflowId, input) => {
      if (depth >= 3) throw new Error('sub-workflow depth limit (3) reached');
      const wf = await prisma.workflow.findFirst({ where: { id: workflowId, workspaceId } });
      if (!wf) throw new Error('sub-workflow not found in this workspace');
      const r = await execute({ graph: wf.graph as unknown as Graph, trigger: input, secrets, handlers: buildHandlers(makeDeps(workspaceId, secrets, depth + 1)) });
      if (r.status !== 'success') throw new Error(`sub-workflow ${r.status}: ${r.error ?? 'paused for approval'}`);
      return Object.fromEntries(Object.entries(r.states).map(([id, s]) => [id, s.output]));
    },
  };
}

async function loadSecrets(workspaceId: string) {
  const out: Record<string, string> = {};
  for (const s of await prisma.secret.findMany({ where: { workspaceId } })) {
    try { out[s.name] = decrypt(s.cipher); } catch { /* wrong key: skip */ }
  }
  return out;
}

export async function processRun(runId: string) {
  const run = await prisma.run.findUnique({ where: { id: runId }, include: { workflow: true } });
  if (!run) return;
  const workspaceId = run.workflow.workspaceId;
  const secrets = await loadSecrets(workspaceId);
  let seq = await prisma.runEvent.count({ where: { runId } });
  let chain: Promise<unknown> = Promise.resolve();

  const onEvent = (event: RunEvent) => {
    pub.publish(EVENT_CHANNEL, JSON.stringify({ runId, event })).catch(() => {});
    if (event.type === 'token') return; // live only, never stored
    if (event.type === 'node' && (event.status === 'success' || event.status === 'failed') && event.ms != null) {
      const type = (run.graph as unknown as Graph).nodes.find((n) => n.id === event.nodeId)?.type ?? 'unknown';
      nodeSeconds.observe({ type, status: event.status }, event.ms / 1000);
    }
    const n = seq++;
    chain = chain.then(() => prisma.runEvent.create({ data: { runId, seq: n, payload: event as any } }));
  };

  await prisma.run.update({ where: { id: runId }, data: { status: 'running', error: null } });
  onEvent({ type: 'run', status: 'running' });

  const result = await execute({
    graph: run.graph as unknown as Graph,
    trigger: run.trigger,
    secrets,
    handlers: buildHandlers(makeDeps(workspaceId, secrets, 0)),
    initial: (run.state ?? {}) as Record<string, NodeState>,
    onEvent,
  }).catch((e) => ({ status: 'failed' as const, states: {} as Record<string, NodeState>, error: (e as Error).message }));

  onEvent({ type: 'run', status: result.status, error: result.error });
  await chain;
  await prisma.run.update({
    where: { id: runId },
    data: { status: result.status, state: result.states as any, error: result.error ?? null, finishedAt: result.status === 'waiting' ? null : new Date() },
  });
  runsTotal.inc({ status: result.status });
}

async function main() {
  await startTelemetry('flowstate-worker');
  const worker = new Worker(QUEUE, async (job) => {
    if (job.name === 'cron') {
      const wf = await prisma.workflow.findUnique({ where: { id: job.data.workflowId } });
      if (!wf || !wf.active) return;
      const run = await prisma.run.create({ data: { workflowId: wf.id, graph: wf.graph as any, version: wf.version, trigger: { source: 'cron', at: new Date().toISOString() } } });
      return processRun(run.id);
    }
    return processRun(job.data.runId);
  }, { connection, concurrency: Number(process.env.WORKER_CONCURRENCY ?? 5) });

  worker.on('failed', (job, err) => {
    if (job) deadLetters.add('dead', { name: job.name, data: job.data, error: err.message, at: new Date().toISOString() }).catch(() => {});
    console.error('job failed', job?.id, err.message);
  });
  http.createServer(async (_req, res) => { res.setHeader('content-type', register.contentType); res.end(await register.metrics()); }).listen(9100);
  console.log('flowstate worker ready');
}

if (require.main === module) main();
