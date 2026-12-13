'use client';
import { create } from 'zustand';
import { addEdge, applyEdgeChanges, applyNodeChanges, type Connection, type Edge, type EdgeChange, type Node, type NodeChange } from '@xyflow/react';
import { autoLayout } from '@/shared/graph';
import { NODE_SPECS } from '@/shared/nodeSpecs';
import type { Graph, NodeStatus, NodeType, RunEvent } from '@/shared/types';

export interface Log { id: number; kind: 'info' | 'ok' | 'err' | 'warn' | 'ai'; text: string; node?: string }
interface Snap { nodes: Node[]; edges: Edge[] }

export function toFlow(g: Graph): Snap {
  const laid = autoLayout(g);
  return {
    nodes: laid.nodes.map((n) => ({ id: n.id, type: 'flow', position: n.position!, data: { kind: n.type, ...n.data } })),
    edges: laid.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? undefined })),
  };
}
export function fromFlow(nodes: Node[], edges: Edge[]): Graph {
  return {
    nodes: nodes.map((n) => { const { kind, ...data } = n.data as any; return { id: n.id, type: kind as NodeType, data, position: n.position }; }),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null })),
  };
}

let logId = 0;
const mk = (kind: Log['kind'], text: string, node?: string): Log => ({ id: ++logId, kind, text, node });

interface S {
  workflowId: string | null; name: string; nodes: Node[]; edges: Edge[]; selected: string | null;
  past: Snap[]; future: Snap[]; status: Record<string, NodeStatus>; logs: Log[]; runId: string | null; runStatus: string | null;
  load: (id: string, name: string, g: Graph) => void; setGraph: (g: Graph) => void; setName: (n: string) => void;
  onNodesChange: (c: NodeChange[]) => void; onEdgesChange: (c: EdgeChange[]) => void; onConnect: (c: Connection) => void;
  snapshot: () => void; undo: () => void; redo: () => void;
  addNode: (kind: NodeType) => void; removeNode: (id: string) => void; patchNode: (id: string, patch: Record<string, unknown>) => void; select: (id: string | null) => void;
  toGraph: () => Graph; beginRun: (runId: string) => void; resetRun: () => void; applyEvent: (e: RunEvent) => void; log: (k: Log['kind'], t: string) => void;
}

export const useWF = create<S>((set, get) => ({
  workflowId: null, name: '', nodes: [], edges: [], selected: null, past: [], future: [], status: {}, logs: [], runId: null, runStatus: null,

  load: (id, name, g) => set({ workflowId: id, name, ...toFlow(g), selected: null, past: [], future: [], status: {}, logs: [], runId: null, runStatus: null }),
  setGraph: (g) => { get().snapshot(); set({ ...toFlow(g), selected: null, status: {} }); },
  setName: (name) => set({ name }),

  onNodesChange: (c) => { if (c.some((x) => x.type === 'remove')) get().snapshot(); set((s) => ({ nodes: applyNodeChanges(c, s.nodes) })); },
  onEdgesChange: (c) => { if (c.some((x) => x.type === 'remove')) get().snapshot(); set((s) => ({ edges: applyEdgeChanges(c, s.edges) })); },
  onConnect: (c) => { get().snapshot(); set((s) => ({ edges: addEdge({ ...c, id: `e${Date.now().toString(36)}` }, s.edges) })); },

  snapshot: () => set((s) => ({ past: [...s.past.slice(-49), { nodes: s.nodes, edges: s.edges }], future: [] })),
  undo: () => set((s) => { const p = s.past[s.past.length - 1]; return p ? { past: s.past.slice(0, -1), future: [{ nodes: s.nodes, edges: s.edges }, ...s.future], nodes: p.nodes, edges: p.edges } : {}; }),
  redo: () => set((s) => { const f = s.future[0]; return f ? { future: s.future.slice(1), past: [...s.past, { nodes: s.nodes, edges: s.edges }], nodes: f.nodes, edges: f.edges } : {}; }),

  addNode: (kind) => {
    get().snapshot();
    const id = `n${Date.now().toString(36)}`;
    const count = get().nodes.length;
    set((s) => ({ nodes: [...s.nodes, { id, type: 'flow', position: { x: 80 + (count % 4) * 260, y: 80 + Math.floor(count / 4) * 160 }, data: { kind } }], selected: id }));
  },
  removeNode: (id) => { get().snapshot(); set((s) => ({ nodes: s.nodes.filter((n) => n.id !== id), edges: s.edges.filter((e) => e.source !== id && e.target !== id), selected: null })); },
  patchNode: (id, patch) => set((s) => ({ nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) })),
  select: (selected) => set({ selected }),
  toGraph: () => fromFlow(get().nodes, get().edges),

  beginRun: (runId) => set({ runId, runStatus: 'queued', status: {}, logs: [mk('info', 'run queued')] }),
  resetRun: () => set({ status: {}, logs: [], runStatus: null }),
  log: (k, t) => set((s) => ({ logs: [...s.logs, mk(k, t)] })),
  applyEvent: (e) => set((s) => {
    if (e.type === 'run') return { runStatus: e.status, logs: [...s.logs, mk(e.status === 'failed' ? 'err' : e.status === 'success' ? 'ok' : 'info', `run ${e.status}${e.error ? `: ${e.error}` : ''}`)] };
    if (e.type === 'token') {
      const last = s.logs[s.logs.length - 1];
      if (last?.kind === 'ai' && last.node === e.nodeId) return { logs: [...s.logs.slice(0, -1), { ...last, text: last.text + e.token }] };
      return { logs: [...s.logs, mk('ai', e.token, e.nodeId)] };
    }
    const kind = (s.nodes.find((n) => n.id === e.nodeId)?.data as any)?.kind as NodeType | undefined;
    const label = `${kind ? NODE_SPECS[kind].label : 'node'} (${e.nodeId})`;
    const logs = [...s.logs];
    if (e.warning) logs.push(mk('warn', `${label}: ${e.warning}`, e.nodeId));
    if (e.status !== 'running' || e.error) {
      const detail = e.status === 'failed' || e.error ? ` - ${e.error}` : e.status === 'success' && e.output !== undefined ? ` - ${JSON.stringify(e.output).slice(0, 160)}` : '';
      logs.push(mk(e.status === 'failed' ? 'err' : e.status === 'success' ? 'ok' : 'info', `${label} ${e.status}${e.ms != null ? ` in ${e.ms}ms` : ''}${detail}`, e.nodeId));
    }
    return { status: { ...s.status, [e.nodeId]: e.status }, logs };
  }),
}));
