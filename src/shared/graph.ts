import { Graph, NODE_TYPES, FlowNode, FlowEdge } from './types';

export type Validation = { ok: true; graph: Graph } | { ok: false; error: string };

export function validateGraph(g: any): Validation {
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return { ok: false, error: 'graph needs nodes[] and edges[]' };
  if (g.nodes.length > 60 || g.edges.length > 200) return { ok: false, error: 'graph too large (max 60 nodes, 200 edges)' };
  const ids = new Set<string>();
  const nodes: FlowNode[] = [];
  for (const n of g.nodes) {
    if (!n || typeof n.id !== 'string' || !n.id) return { ok: false, error: 'every node needs a string id' };
    if (ids.has(n.id)) return { ok: false, error: `duplicate node id ${n.id}` };
    if (!NODE_TYPES.includes(n.type)) return { ok: false, error: `unknown node type ${n.type}` };
    ids.add(n.id);
    const data = n.data && typeof n.data === 'object' && !Array.isArray(n.data) ? n.data : {};
    nodes.push({ id: n.id, type: n.type, data, position: n.position });
  }
  const edges: FlowEdge[] = [];
  for (const e of g.edges) {
    if (!ids.has(e?.source) || !ids.has(e?.target)) return { ok: false, error: `edge references unknown node (${e?.source} -> ${e?.target})` };
    if (e.source === e.target) return { ok: false, error: 'self-loop edges are not allowed' };
    edges.push({ id: e.id ?? `${e.source}-${e.target}-${e.sourceHandle ?? ''}`, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null });
  }
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  edges.forEach((e) => indeg.set(e.target, indeg.get(e.target)! + 1));
  const q = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  let seen = 0;
  while (q.length) {
    const id = q.shift()!; seen++;
    for (const e of edges) if (e.source === id && indeg.set(e.target, indeg.get(e.target)! - 1).get(e.target) === 0) q.push(e.target);
  }
  if (seen !== nodes.length) return { ok: false, error: 'graph has a cycle (workflows must be DAGs)' };
  return { ok: true, graph: { nodes, edges } };
}

/** Assigns x/y by dependency depth for nodes without a position. */
export function autoLayout(graph: Graph): Graph {
  const depth = new Map<string, number>();
  const visit = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!;
    const parents = graph.edges.filter((e) => e.target === id).map((e) => visit(e.source));
    const d = parents.length ? Math.max(...parents) + 1 : 0;
    depth.set(id, d); return d;
  };
  graph.nodes.forEach((n) => visit(n.id));
  const rows = new Map<number, number>();
  return {
    edges: graph.edges,
    nodes: graph.nodes.map((n) => {
      if (n.position) return n;
      const d = depth.get(n.id)!; const r = rows.get(d) ?? 0; rows.set(d, r + 1);
      return { ...n, position: { x: d * 280, y: r * 150 } };
    }),
  };
}
