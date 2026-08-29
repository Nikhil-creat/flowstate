/**
 * FlowState — Shared Execution Types
 * Used by both the DAG executor (server) and, via type-only imports, the
 * frontend telemetry consumers so the Socket.io event contract stays in sync.
 */

export type NodeType =
  | "HTTP_REQUEST"
  | "CODE"
  | "WEBHOOK_TRIGGER"
  | "LOGIC_CONDITION"
  | "DELAY"
  | "JSON_TRANSFORMER"
  | "CRON_TRIGGER"
  | "SUB_WORKFLOW";

export type StepStatus = "IDLE" | "RUNNING" | "SUCCESS" | "FAILED" | "SKIPPED";

export interface GraphNode {
  id: string; // DB id
  clientId: string; // React Flow id
  type: NodeType;
  label: string;
  config: Record<string, any>;
  retryLimit?: number | null;
  retryBackoffMs?: number | null;
}

export interface GraphEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  conditionValue?: string | null;
  /** True if this edge should only be traversed when its source node FAILED. */
  isErrorBranch?: boolean;
}

export interface WorkflowGraph {
  id: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * Execution context accumulates each node's output keyed by node id so
 * downstream nodes can reference `{{nodes.<id>.data.<path>}}`.
 */
export interface ExecutionContext {
  trigger: Record<string, unknown>;
  nodes: Record<
    string,
    {
      status: StepStatus;
      data: unknown;
      error?: string;
      latencyMs?: number;
    }
  >;
  secrets: Record<string, string>;
}

// ----------------------------------------------------------------------------
// Socket.io telemetry event payloads — the "wire format" the canvas listens to
// ----------------------------------------------------------------------------

export interface NodeStatusEvent {
  executionId: string;
  workflowId: string;
  nodeId: string; // clientId, so the canvas can find the React Flow node directly
  status: StepStatus;
  latencyMs?: number;
  attempt?: number;
  error?: string;
  output?: unknown;
  timestamp: string;
}

export interface ExecutionLifecycleEvent {
  executionId: string;
  workflowId: string;
  status: "STARTED" | "SUCCESS" | "FAILED" | "PARTIAL_SUCCESS";
  durationMs?: number;
  error?: string;
}
