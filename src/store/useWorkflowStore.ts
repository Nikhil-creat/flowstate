/**
 * FlowState — Canvas Global State (Zustand)
 * ----------------------------------------------------------------------------
 * Single source of truth for the React Flow canvas. Responsibilities:
 *   - Node/edge CRUD driven by drag-and-drop, the config drawer, and
 *     programmatic graph edits.
 *   - Undo/redo via a bounded past/future stack of graph snapshots, debounced
 *     so every keystroke in the config drawer doesn't spam history.
 *   - Live telemetry injection: Socket.io "node:status" events update each
 *     node's `data.status` / `data.latencyMs` in place, which drives the
 *     Idle -> Running -> Success/Failure border animation on the node card.
 *   - Execution step log buffer for the bottom terminal panel.
 *
 * Kept dependency-free beyond `zustand` itself (no zundo) so history behavior
 * is fully explicit and easy to reason about.
 */

import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type {
  Connection,
  Edge,
  EdgeChange,
  Node,
  NodeChange,
  Viewport,
} from "reactflow";
import { addEdge, applyEdgeChanges, applyNodeChanges } from "reactflow";
import type { NodeType, StepStatus } from "../types/execution";

// ----------------------------------------------------------------------------
// Domain types
// ----------------------------------------------------------------------------

export interface FlowNodeData {
  label: string;
  nodeType: NodeType;
  config: Record<string, any>;
  status: StepStatus;
  latencyMs?: number;
  error?: string;
}

export type FlowNode = Node<FlowNodeData>;
export type FlowEdge = Edge<{
  conditionValue?: "true" | "false";
  isErrorBranch?: boolean;
}>;

export interface StepLogEntry {
  id: string;
  nodeId: string; // clientId
  nodeLabel: string;
  status: StepStatus;
  latencyMs?: number;
  error?: string;
  timestamp: string;
}

interface GraphSnapshot {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

const MAX_HISTORY = 50;
const HISTORY_DEBOUNCE_MS = 400;

// ----------------------------------------------------------------------------
// Store shape
// ----------------------------------------------------------------------------

interface WorkflowStoreState {
  workflowId: string | null;
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport: Viewport;

  selectedNodeId: string | null;
  isConfigDrawerOpen: boolean;
  isTerminalOpen: boolean;

  stepLogs: StepLogEntry[];
  activeExecutionId: string | null;

  past: GraphSnapshot[];
  future: GraphSnapshot[];

  // ---- graph lifecycle ----
  loadWorkflow: (workflowId: string, nodes: FlowNode[], edges: FlowEdge[]) => void;
  setViewport: (viewport: Viewport) => void;

  // ---- React Flow wiring ----
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;

  // ---- node/edge editing ----
  addNode: (node: FlowNode) => void;
  updateNodeConfig: (nodeId: string, config: Record<string, any>) => void;
  updateNodeLabel: (nodeId: string, label: string) => void;
  removeNode: (nodeId: string) => void;
  setEdgeCondition: (edgeId: string, conditionValue: "true" | "false") => void;

  // ---- selection / drawer ----
  selectNode: (nodeId: string | null) => void;
  toggleConfigDrawer: (open?: boolean) => void;
  toggleTerminal: (open?: boolean) => void;

  // ---- undo / redo ----
  commitHistory: () => void;
  undo: () => void;
  redo: () => void;

  // ---- live telemetry ----
  setActiveExecution: (executionId: string | null) => void;
  applyNodeStatusEvent: (event: {
    nodeId: string;
    status: StepStatus;
    latencyMs?: number;
    error?: string;
  }) => void;
  appendStepLog: (entry: StepLogEntry) => void;
  clearStepLogs: () => void;
  resetAllNodeStatuses: () => void;
}

let historyDebounceTimer: ReturnType<typeof setTimeout> | null = null;

export const useWorkflowStore = create<WorkflowStoreState>()(
  subscribeWithSelector((set, get) => ({
    workflowId: null,
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },

    selectedNodeId: null,
    isConfigDrawerOpen: false,
    isTerminalOpen: false,

    stepLogs: [],
    activeExecutionId: null,

    past: [],
    future: [],

    loadWorkflow: (workflowId, nodes, edges) =>
      set({
        workflowId,
        nodes,
        edges,
        past: [],
        future: [],
        stepLogs: [],
        selectedNodeId: null,
      }),

    setViewport: (viewport) => set({ viewport }),

    onNodesChange: (changes) => {
      set((state) => ({ nodes: applyNodeChanges(changes, state.nodes) }));
      // Only commit history for structural changes, not drag-in-progress
      // position updates (those fire dozens of times per drag gesture).
      const isStructural = changes.some(
        (c) => c.type === "remove" || c.type === "add"
      );
      const isDragEnd = changes.some(
        (c) => c.type === "position" && c.dragging === false
      );
      if (isStructural || isDragEnd) get().commitHistory();
    },

    onEdgesChange: (changes) => {
      set((state) => ({ edges: applyEdgeChanges(changes, state.edges) }));
      get().commitHistory();
    },

    onConnect: (connection) => {
      const isErrorBranch = connection.sourceHandle === "error";
      set((state) => ({
        edges: addEdge(
          {
            ...connection,
            animated: true,
            data: { isErrorBranch },
            style: {
              stroke: isErrorBranch ? "#EF4444" : "#38BDF8",
              strokeDasharray: isErrorBranch ? "4 3" : undefined,
            },
            label: isErrorBranch ? "on error" : undefined,
            labelStyle: isErrorBranch
              ? { fill: "#EF4444", fontSize: 10, fontWeight: 600 }
              : undefined,
          },
          state.edges
        ),
      }));
      get().commitHistory();
    },

    addNode: (node) => {
      set((state) => ({ nodes: [...state.nodes, node] }));
      get().commitHistory();
    },

    updateNodeConfig: (nodeId, config) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, config: { ...n.data.config, ...config } } }
            : n
        ),
      }));
      scheduleDebouncedHistoryCommit(get().commitHistory);
    },

    updateNodeLabel: (nodeId, label) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId ? { ...n, data: { ...n.data, label } } : n
        ),
      }));
      scheduleDebouncedHistoryCommit(get().commitHistory);
    },

    removeNode: (nodeId) => {
      set((state) => ({
        nodes: state.nodes.filter((n) => n.id !== nodeId),
        edges: state.edges.filter(
          (e) => e.source !== nodeId && e.target !== nodeId
        ),
        selectedNodeId:
          state.selectedNodeId === nodeId ? null : state.selectedNodeId,
      }));
      get().commitHistory();
    },

    setEdgeCondition: (edgeId, conditionValue) => {
      set((state) => ({
        edges: state.edges.map((e) =>
          e.id === edgeId
            ? {
                ...e,
                data: { ...e.data, conditionValue },
                label: conditionValue,
                labelStyle: {
                  fill: conditionValue === "true" ? "#10B981" : "#EF4444",
                  fontWeight: 600,
                },
              }
            : e
        ),
      }));
      get().commitHistory();
    },

    selectNode: (nodeId) =>
      set({ selectedNodeId: nodeId, isConfigDrawerOpen: nodeId !== null }),

    toggleConfigDrawer: (open) =>
      set((state) => ({
        isConfigDrawerOpen: open ?? !state.isConfigDrawerOpen,
      })),

    toggleTerminal: (open) =>
      set((state) => ({ isTerminalOpen: open ?? !state.isTerminalOpen })),

    // ---- undo / redo ----
    commitHistory: () => {
      const { nodes, edges, past } = get();
      const snapshot: GraphSnapshot = {
        nodes: structuredCloneSafe(nodes),
        edges: structuredCloneSafe(edges),
      };
      const nextPast = [...past, snapshot].slice(-MAX_HISTORY);
      set({ past: nextPast, future: [] });
    },

    undo: () => {
      const { past, future, nodes, edges } = get();
      if (past.length < 2) return; // nothing before the current state
      const current = past[past.length - 1];
      const previous = past[past.length - 2];
      set({
        nodes: previous.nodes,
        edges: previous.edges,
        past: past.slice(0, -1),
        future: [{ nodes, edges }, ...future].slice(0, MAX_HISTORY),
      });
      void current; // current retained conceptually via `future` push above
    },

    redo: () => {
      const { past, future } = get();
      if (future.length === 0) return;
      const [next, ...rest] = future;
      set({
        nodes: next.nodes,
        edges: next.edges,
        past: [...past, next].slice(-MAX_HISTORY),
        future: rest,
      });
    },

    // ---- live telemetry ----
    setActiveExecution: (executionId) =>
      set({ activeExecutionId: executionId, stepLogs: [] }),

    applyNodeStatusEvent: ({ nodeId, status, latencyMs, error }) => {
      set((state) => ({
        nodes: state.nodes.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, status, latencyMs, error } }
            : n
        ),
      }));
    },

    appendStepLog: (entry) =>
      set((state) => ({ stepLogs: [...state.stepLogs, entry].slice(-500) })),

    clearStepLogs: () => set({ stepLogs: [] }),

    resetAllNodeStatuses: () =>
      set((state) => ({
        nodes: state.nodes.map((n) => ({
          ...n,
          data: { ...n.data, status: "IDLE" as StepStatus, latencyMs: undefined, error: undefined },
        })),
      })),
  }))
);

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function scheduleDebouncedHistoryCommit(commit: () => void) {
  if (historyDebounceTimer) clearTimeout(historyDebounceTimer);
  historyDebounceTimer = setTimeout(commit, HISTORY_DEBOUNCE_MS);
}

/** structuredClone isn't guaranteed in every runtime target; fall back to JSON clone. */
function structuredCloneSafe<T>(value: T): T {
  try {
    return typeof structuredClone === "function"
      ? structuredClone(value)
      : JSON.parse(JSON.stringify(value));
  } catch {
    return JSON.parse(JSON.stringify(value));
  }
}

// ----------------------------------------------------------------------------
// Convenience selectors (avoid re-render storms from selecting the whole store)
// ----------------------------------------------------------------------------

export const useSelectedNode = () =>
  useWorkflowStore((state) =>
    state.nodes.find((n) => n.id === state.selectedNodeId) ?? null
  );

export const useCanUndo = () =>
  useWorkflowStore((state) => state.past.length > 1);

export const useCanRedo = () =>
  useWorkflowStore((state) => state.future.length > 0);
