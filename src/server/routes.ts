import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { audit, prisma } from './db';
import { auth, sign } from './auth';
import { connection, EVENT_CHANNEL, runQueue, syncSchedule } from './queue';
import { encrypt } from './security';
import { ingest } from './rag';
import { makeLLM } from './ai/llm';
import { generateWorkflow, healNode, suggestConfig } from './ai/generate';
import { aiCalls, register } from './metrics';
import { TEMPLATES } from './templates';
import { validateGraph } from '../shared/graph';
import type { Graph } from '../shared/types';

export const router = Router();
const h = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
const limiter = (limit: number) => rateLimit({ windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false });
const ws = (req: Request) => req.user!.workspaceId;
const EMPTY: Graph = { nodes: [{ id: 'n1', type: 'trigger', data: {}, position: { x: 0, y: 0 } }], edges: [] };

/* ---------- health, metrics, templates ---------- */
router.get('/healthz', (_q, r) => void r.json({ ok: true }));
router.get('/metrics', h(async (_q, r) => { r.setHeader('content-type', register.contentType); r.end(await register.metrics()); }));
router.get('/api/templates', auth(), (_q, r) => void r.json(TEMPLATES));

/* ---------- auth ---------- */
const cred = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8).max(100) });
router.post('/api/auth/register', limiter(10), h(async (req, res) => {
  const { email, password } = cred.parse(req.body);
  if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ error: 'email already registered' });
  const user = await prisma.user.create({
    data: { email, passwordHash: await bcrypt.hash(password, 10), members: { create: { role: 'admin', workspace: { create: { name: `${email.split('@')[0]}'s workspace` } } } } },
    include: { members: true },
  });
  const m = user.members[0];
  await audit(m.workspaceId, user.id, 'register');
  res.json({ token: sign({ id: user.id, workspaceId: m.workspaceId, role: m.role as any }) });
}));
router.post('/api/auth/login', limiter(10), h(async (req, res) => {
  const { email, password } = cred.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email }, include: { members: true } });
  if (!user || !user.members[0] || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ error: 'wrong email or password' });
  const m = user.members[0];
  await audit(m.workspaceId, user.id, 'login');
  res.json({ token: sign({ id: user.id, workspaceId: m.workspaceId, role: m.role as any }) });
}));

/* ---------- workflows ---------- */
const wfBody = z.object({
  name: z.string().min(1).max(80).optional(), graph: z.any().optional(),
  triggerType: z.enum(['manual', 'webhook', 'cron']).optional(), cron: z.string().max(64).nullable().optional(), active: z.boolean().optional(),
});
const getWf = (req: Request) => prisma.workflow.findFirst({ where: { id: req.params.id, workspaceId: ws(req) } });

router.get('/api/workflows', auth(), h(async (req, res) => {
  res.json(await prisma.workflow.findMany({ where: { workspaceId: ws(req) }, orderBy: { updatedAt: 'desc' }, select: { id: true, name: true, version: true, triggerType: true, cron: true, active: true, webhookToken: true, updatedAt: true } }));
}));
router.post('/api/workflows', auth('editor'), h(async (req, res) => {
  const b = wfBody.parse(req.body);
  const v = validateGraph(b.graph ?? EMPTY);
  if (!v.ok) return res.status(400).json({ error: v.error });
  const wf = await prisma.workflow.create({ data: { workspaceId: ws(req), name: b.name ?? 'Untitled workflow', graph: v.graph as any, versions: { create: { version: 1, graph: v.graph as any } } } });
  await audit(ws(req), req.user!.id, 'workflow.create', { id: wf.id });
  res.json(wf);
}));
router.get('/api/workflows/:id', auth(), h(async (req, res) => { const wf = await getWf(req); wf ? res.json(wf) : res.status(404).json({ error: 'not found' }); }));
router.put('/api/workflows/:id', auth('editor'), h(async (req, res) => {
  const wf = await getWf(req);
  if (!wf) return res.status(404).json({ error: 'not found' });
  const b = wfBody.parse(req.body);
  const data: Record<string, unknown> = {};
  if (b.name) data.name = b.name;
  if (b.triggerType) data.triggerType = b.triggerType;
  if (b.cron !== undefined) data.cron = b.cron;
  if (b.active !== undefined) data.active = b.active;
  if (b.graph) {
    const v = validateGraph(b.graph);
    if (!v.ok) return res.status(400).json({ error: v.error });
    if (JSON.stringify(v.graph) !== JSON.stringify(wf.graph)) {
      data.graph = v.graph; data.version = wf.version + 1;
      await prisma.workflowVersion.create({ data: { workflowId: wf.id, version: wf.version + 1, graph: v.graph as any } });
    }
  }
  const next = await prisma.workflow.update({ where: { id: wf.id }, data });
  try { await syncSchedule(next); } catch { return res.status(400).json({ error: 'invalid cron expression' }); }
  await audit(ws(req), req.user!.id, 'workflow.update', { id: wf.id, version: next.version });
  res.json(next);
}));
router.delete('/api/workflows/:id', auth('admin'), h(async (req, res) => {
  const wf = await getWf(req);
  if (!wf) return res.status(404).json({ error: 'not found' });
  await syncSchedule({ ...wf, active: false });
  await prisma.workflow.delete({ where: { id: wf.id } });
  await audit(ws(req), req.user!.id, 'workflow.delete', { id: wf.id });
  res.json({ ok: true });
}));
router.get('/api/workflows/:id/versions', auth(), h(async (req, res) => {
  if (!(await getWf(req))) return res.status(404).json({ error: 'not found' });
  res.json(await prisma.workflowVersion.findMany({ where: { workflowId: req.params.id }, orderBy: { version: 'desc' }, take: 30, select: { version: true, createdAt: true } }));
}));
router.post('/api/workflows/:id/rollback/:version', auth('editor'), h(async (req, res) => {
  const wf = await getWf(req);
  const old = wf && await prisma.workflowVersion.findUnique({ where: { workflowId_version: { workflowId: wf.id, version: Number(req.params.version) } } });
  if (!wf || !old) return res.status(404).json({ error: 'version not found' });
  await prisma.workflowVersion.create({ data: { workflowId: wf.id, version: wf.version + 1, graph: old.graph as any } });
  const next = await prisma.workflow.update({ where: { id: wf.id }, data: { graph: old.graph as any, version: wf.version + 1 } });
  await audit(ws(req), req.user!.id, 'workflow.rollback', { id: wf.id, to: old.version });
  res.json(next);
}));

/* ---------- runs ---------- */
async function startRun(wf: { id: string; graph: unknown; version: number }, trigger: object, replayOf?: string) {
  const run = await prisma.run.create({ data: { workflowId: wf.id, graph: wf.graph as any, version: wf.version, trigger: trigger as any, replayOf } });
  await runQueue.add('run', { runId: run.id }, { attempts: 1 });
  return run;
}
router.post('/api/workflows/:id/run', auth('editor'), limiter(60), h(async (req, res) => {
  const wf = await getWf(req);
  if (!wf) return res.status(404).json({ error: 'not found' });
  const run = await startRun(wf, { source: 'manual', ...(req.body?.input ?? {}) });
  await audit(ws(req), req.user!.id, 'run.start', { runId: run.id });
  res.json({ runId: run.id });
}));
router.get('/api/workflows/:id/runs', auth(), h(async (req, res) => {
  if (!(await getWf(req))) return res.status(404).json({ error: 'not found' });
  res.json(await prisma.run.findMany({ where: { workflowId: req.params.id }, orderBy: { startedAt: 'desc' }, take: 20, select: { id: true, status: true, version: true, startedAt: true, finishedAt: true, error: true, replayOf: true } }));
}));
const getRun = (req: Request, events = false) => prisma.run.findFirst({ where: { id: req.params.id, workflow: { workspaceId: ws(req) } }, include: { events: events ? { orderBy: { seq: 'asc' } } : false } });
router.get('/api/runs/:id', auth(), h(async (req, res) => { const r = await getRun(req, true); r ? res.json(r) : res.status(404).json({ error: 'not found' }); }));
router.post('/api/runs/:id/replay', auth('editor'), h(async (req, res) => {
  const r = await getRun(req);
  if (!r) return res.status(404).json({ error: 'not found' });
  res.json({ runId: (await startRun({ id: r.workflowId, graph: r.graph, version: r.version }, r.trigger as object, r.id)).id });
}));
router.post('/api/runs/:id/approve', auth('editor'), h(async (req, res) => {
  const r = await getRun(req);
  if (!r) return res.status(404).json({ error: 'not found' });
  if (r.status !== 'waiting') return res.status(409).json({ error: 'run is not waiting for approval' });
  const nodeId = z.object({ nodeId: z.string() }).parse(req.body).nodeId;
  const state = (r.state ?? {}) as Record<string, any>;
  if (state[nodeId]?.status !== 'waiting') return res.status(409).json({ error: 'that node is not waiting' });
  // mark the approval as granted by recording it as finished; finished nodes are never re-run on resume
  state[nodeId] = { status: 'success', output: { approved: true, by: req.user!.id } };
  await prisma.run.update({ where: { id: r.id }, data: { state, status: 'queued' } });
  const event = { type: 'node', nodeId, status: 'success', output: state[nodeId].output };
  await prisma.runEvent.create({ data: { runId: r.id, seq: await prisma.runEvent.count({ where: { runId: r.id } }), payload: event as any } });
  await connection.publish(EVENT_CHANNEL, JSON.stringify({ runId: r.id, event }));
  await runQueue.add('run', { runId: r.id }, { attempts: 1 });
  await audit(ws(req), req.user!.id, 'run.approve', { runId: r.id, nodeId });
  res.json({ ok: true });
}));

/* ---------- webhook trigger (public, token-protected, idempotent) ---------- */
router.post('/hooks/:token', limiter(120), h(async (req, res) => {
  const wf = await prisma.workflow.findUnique({ where: { webhookToken: req.params.token } });
  if (!wf || !wf.active || wf.triggerType !== 'webhook') return res.status(404).json({ error: 'not found' });
  const idem = req.header('idempotency-key');
  if (idem) {
    const first = await connection.set(`idem:${wf.id}:${idem}`, '1', 'EX', 86400, 'NX');
    if (!first) return res.status(200).json({ duplicate: true });
  }
  const run = await startRun(wf, { source: 'webhook', body: req.body, query: req.query });
  res.status(202).json({ runId: run.id });
}));

/* ---------- AI helpers ---------- */
const ai = limiter(20);
router.post('/api/ai/generate-workflow', auth('editor'), ai, h(async (req, res) => {
  aiCalls.inc({ kind: 'generate' });
  const { prompt } = z.object({ prompt: z.string().min(5).max(2000) }).parse(req.body);
  res.json(await generateWorkflow(makeLLM(), prompt));
}));
router.post('/api/ai/suggest-config', auth('editor'), ai, h(async (req, res) => {
  aiCalls.inc({ kind: 'suggest' });
  const b = z.object({ node: z.object({ type: z.string(), data: z.record(z.any()) }), upstream: z.array(z.object({ id: z.string(), type: z.string() })).default([]) }).parse(req.body);
  res.json(await suggestConfig(makeLLM(), b.node as any, b.upstream));
}));
router.post('/api/ai/heal', auth('editor'), ai, h(async (req, res) => {
  aiCalls.inc({ kind: 'heal' });
  const { runId } = z.object({ runId: z.string() }).parse(req.body);
  const run = await prisma.run.findFirst({ where: { id: runId, workflow: { workspaceId: ws(req) } }, include: { events: { orderBy: { seq: 'asc' } } } });
  if (!run) return res.status(404).json({ error: 'not found' });
  const failed = [...run.events].reverse().map((e) => e.payload as any).find((p) => p.type === 'node' && p.status === 'failed');
  const node = failed && (run.graph as unknown as Graph).nodes.find((n) => n.id === failed.nodeId);
  if (!node) return res.status(400).json({ error: 'this run has no failed node' });
  res.json(await healNode(makeLLM(), node, String(failed.error ?? ''), run.state));
}));

/* ---------- knowledge + secrets ---------- */
router.post('/api/docs', auth('editor'), limiter(30), h(async (req, res) => {
  const b = z.object({ source: z.string().max(120), text: z.string().min(1).max(200_000) }).parse(req.body);
  res.json({ chunks: await ingest(ws(req), b.source, b.text) });
}));
router.get('/api/secrets', auth('admin'), h(async (req, res) => {
  res.json((await prisma.secret.findMany({ where: { workspaceId: ws(req) }, select: { name: true } })).map((s) => s.name));
}));
router.put('/api/secrets', auth('admin'), h(async (req, res) => {
  const b = z.object({ name: z.string().regex(/^[A-Z0-9_]{1,64}$/, 'use UPPER_SNAKE_CASE'), value: z.string().min(1).max(4000) }).parse(req.body);
  await prisma.secret.upsert({ where: { workspaceId_name: { workspaceId: ws(req), name: b.name } }, create: { workspaceId: ws(req), name: b.name, cipher: encrypt(b.value) }, update: { cipher: encrypt(b.value) } });
  await audit(ws(req), req.user!.id, 'secret.set', { name: b.name });
  res.json({ ok: true });
}));
router.delete('/api/secrets/:name', auth('admin'), h(async (req, res) => {
  await prisma.secret.deleteMany({ where: { workspaceId: ws(req), name: req.params.name } });
  await audit(ws(req), req.user!.id, 'secret.delete', { name: req.params.name });
  res.json({ ok: true });
}));

/* ---------- errors ---------- */
export const errorHandler = (err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError) return void res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
  const id = randomUUID().slice(0, 8);
  console.error(`[${id}]`, err);
  res.status(/^(AI|LLM|No LLM|model did not)/.test(String(err?.message)) ? 502 : 500).json({ error: String(err?.message ?? 'server error').slice(0, 300), id });
};
