import type { FlowEdge, FlowNode, Graph, NodeState, NodeType, RunEvent } from '../../shared/types';
import { resolve, Scope } from './variableResolver';

export class ApprovalRequired extends Error {
  constructor(public nodeId: string) { super('approval required'); }
}

export interface NodeCtx {
  node: FlowNode;
  data: any; // data with {{...}} resolved
  raw: any; // data exactly as saved (for nodes that resolve lazily, e.g. loop/code)
  scope: Scope;
  approved: boolean;
  emit: (e: RunEvent) => void;
}
export type Handler = (ctx: NodeCtx) => Promise<any>;

export interface ExecOptions {
  graph: Graph;
  trigger: any;
  secrets?: Record<string, string>;
  handlers: Partial<Record<NodeType, Handler>>;
  onEvent?: (e: RunEvent) => void;
  initial?: Record<string, NodeState>; // states of an earlier, paused run
  approved?: string[];
  concurrency?: number;
  sleep?: (ms: number) => Promise<void>;
}
export interface ExecResult { status: 'success' | 'failed' | 'waiting'; states: Record<string, NodeState>; error?: string }

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const timer = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error(`timed out after ${ms}ms`)), ms); });
  return Promise.race([p, timer]).finally(() => clearTimeout(t));
}

export async function execute(o: ExecOptions): Promise<ExecResult> {
  const emit = o.onEvent ?? (() => {});
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const approved = new Set(o.approved ?? []);
  const states: Record<string, NodeState> = {};
  // only finished-successfully nodes are kept; everything else is recomputed on resume
  for (const [id, s] of Object.entries(o.initial ?? {})) if (s.status === 'success') states[id] = s;

  const incoming = new Map<string, FlowEdge[]>(o.graph.nodes.map((n) => [n.id, []]));
  o.graph.edges.forEach((e) => incoming.get(e.target)?.push(e));

  const edgeActive = (e: FlowEdge) => {
    const s = states[e.source];
    if (!s || s.status !== 'success') return false;
    const branch = (s.output as any)?.__branch;
    return !e.sourceHandle || branch === undefined || e.sourceHandle === branch;
  };
  const outputs = () => Object.fromEntries(Object.entries(states).filter(([, s]) => s.status === 'success').map(([id, s]) => [id, s.output]));

  let firstError: string | undefined;
  let waiting = false;

  async function runNode(n: FlowNode) {
    const handler = o.handlers[n.type];
    const fail = (msg: string) => { states[n.id] = { status: 'failed', error: msg }; firstError ??= `${n.id}: ${msg}`; emit({ type: 'node', nodeId: n.id, status: 'failed', error: msg }); };
    if (!handler) return fail(`no handler for node type "${n.type}"`);
    const scope: Scope = { nodes: outputs(), trigger: o.trigger, secrets: o.secrets ?? {} };
    const retries = Math.min(Number(n.data.retries ?? 0), 5);
    const backoff = Number(n.data.backoffMs ?? 500);
    const timeout = Number(n.data.timeoutMs ?? 30000);
    for (let attempt = 0; attempt <= retries; attempt++) {
      const t0 = Date.now();
      emit({ type: 'node', nodeId: n.id, status: 'running', attempt });
      try {
        const out = await withTimeout(handler({ node: n, data: resolve(n.data, scope), raw: n.data, scope, approved: approved.has(n.id), emit }), timeout);
        states[n.id] = { status: 'success', output: out };
        emit({ type: 'node', nodeId: n.id, status: 'success', output: out, ms: Date.now() - t0, attempt });
        return;
      } catch (err) {
        if (err instanceof ApprovalRequired) {
          states[n.id] = { status: 'waiting' }; waiting = true;
          emit({ type: 'node', nodeId: n.id, status: 'waiting' });
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt < retries) { emit({ type: 'node', nodeId: n.id, status: 'running', error: `${msg} (retrying)`, attempt: attempt + 1 }); await sleep(backoff * 2 ** attempt); continue; }
        return fail(msg);
      }
    }
  }

  const width = Math.max(1, o.concurrency ?? 4);
  for (;;) {
    const ready = o.graph.nodes.filter((n) => !states[n.id] && incoming.get(n.id)!.every((e) => states[e.source]));
    if (!ready.length) break;
    for (let i = 0; i < ready.length; i += width) {
      await Promise.all(ready.slice(i, i + width).map(async (n) => {
        const inc = incoming.get(n.id)!;
        if (inc.length && !inc.some(edgeActive)) {
          states[n.id] = { status: 'skipped' };
          emit({ type: 'node', nodeId: n.id, status: 'skipped' });
          return;
        }
        await runNode(n);
      }));
    }
  }
  const status = firstError ? 'failed' : waiting ? 'waiting' : 'success';
  return { status, states, error: firstError };
}
