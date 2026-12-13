export type NodeType =
  | 'trigger' | 'http' | 'llm' | 'code' | 'condition' | 'loop'
  | 'delay' | 'approval' | 'rag' | 'agent' | 'notify' | 'subflow';

export const NODE_TYPES: NodeType[] = [
  'trigger', 'http', 'llm', 'code', 'condition', 'loop',
  'delay', 'approval', 'rag', 'agent', 'notify', 'subflow',
];

export interface FlowNode {
  id: string;
  type: NodeType;
  data: Record<string, any>;
  position?: { x: number; y: number };
}
export interface FlowEdge { id: string; source: string; target: string; sourceHandle?: string | null }
export interface Graph { nodes: FlowNode[]; edges: FlowEdge[] }

export type NodeStatus = 'running' | 'success' | 'failed' | 'skipped' | 'waiting';
export type RunStatus = 'queued' | 'running' | 'success' | 'failed' | 'waiting';
export interface NodeState { status: NodeStatus; output?: unknown; error?: string }

export type RunEvent =
  | { type: 'node'; nodeId: string; status: NodeStatus; output?: unknown; error?: string; attempt?: number; ms?: number; warning?: string }
  | { type: 'token'; nodeId: string; token: string }
  | { type: 'run'; status: RunStatus; error?: string };
