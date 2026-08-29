/**
 * FlowState — DAG Execution Engine
 * ----------------------------------------------------------------------------
 * Given a workflow graph, this module:
 *   1. Topologically sorts nodes into "layers" — groups of nodes with no
 *      dependency relationship between them within the same layer, which are
 *      then executed concurrently via Promise.all (parallel branch execution).
 *   2. Resolves `{{nodes.id.key}}` / `{{trigger.*}}` / `{{secrets.*}}` tokens
 *      in each node's config against the live ExecutionContext immediately
 *      before that node runs, so it always sees the freshest upstream data.
 *   3. Applies per-node retry with exponential backoff on failure.
 *   4. Emits Socket.io telemetry (Idle -> Running -> Success/Failure) with
 *      per-step latency so the canvas can animate node borders and the
 *      bottom-panel terminal can stream live logs.
 *   5. Persists every step transition to ExecutionStepLog for replay.
 *   6. Honors conditional branching: a LOGIC_CONDITION node's outgoing edges
 *      carry a `conditionValue` ("true" | "false"); only the matching branch
 *      is traversed, and everything exclusively reachable via the untaken
 *      branch is marked SKIPPED rather than executed.
 */

import {
  PrismaClient,
  StepStatus as PrismaStepStatus,
  ExecutionStatus as PrismaExecutionStatus,
} from "@prisma/client";
import type { Server as SocketIOServer } from "socket.io";
import { executeNode } from "./nodeHandlers";
import { resolveDeep } from "./variableResolver";
import { decryptSecret } from "../lib/crypto";
import type {
  ExecutionContext,
  GraphEdge,
  GraphNode,
  WorkflowGraph,
} from "../types/execution";

const prisma = new PrismaClient();

export interface RunWorkflowArgs {
  executionId: string;
  workflowId: string;
  organizationId: string;
  triggerPayload: Record<string, unknown>;
  io: SocketIOServer;
  onProgress?: (percentComplete: number) => Promise<void> | void;
  /**
   * Internal recursion guard for SUB_WORKFLOW nodes: tracks the chain of
   * workflow ids already on the call stack so a cycle (A calls B calls A)
   * fails fast with a clear error instead of hanging the worker.
   */
  _callStack?: Set<string>;
}

const MAX_SUB_WORKFLOW_DEPTH = 8;

export interface RunWorkflowResult {
  context: ExecutionContext;
  hasFailures: boolean;
}

const DEFAULT_RETRY_LIMIT = 2;
const DEFAULT_RETRY_BACKOFF_MS = 1000;

// ----------------------------------------------------------------------------
// Graph loading
// ----------------------------------------------------------------------------

async function loadGraph(workflowId: string): Promise<WorkflowGraph> {
  const [nodes, edges] = await Promise.all([
    prisma.nodeConfig.findMany({ where: { workflowId } }),
    prisma.edgeConfig.findMany({ where: { workflowId } }),
  ]);

  return {
    id: workflowId,
    nodes: nodes.map((n) => ({
      id: n.id,
      clientId: n.clientId,
      type: n.type as GraphNode["type"],
      label: n.label,
      config: (n.config as Record<string, any>) ?? {},
      retryLimit: n.retryLimit,
      retryBackoffMs: n.retryBackoffMs,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      sourceNodeId: e.sourceNodeId,
      targetNodeId: e.targetNodeId,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
      conditionValue: e.conditionValue,
      isErrorBranch: e.isErrorBranch,
    })),
  };
}

// ----------------------------------------------------------------------------
// Topological layering (Kahn's algorithm, grouped by wavefront)
// ----------------------------------------------------------------------------

function buildLayers(nodes: GraphNode[], edges: GraphEdge[]): GraphNode[][] {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  for (const node of nodes) {
    inDegree.set(node.id, 0);
    adjacency.set(node.id, []);
  }
  for (const edge of edges) {
    inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1);
    adjacency.get(edge.sourceNodeId)?.push(edge.targetNodeId);
  }

  const layers: GraphNode[][] = [];
  let frontier = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0);
  const visited = new Set<string>();

  while (frontier.length > 0) {
    layers.push(frontier);
    frontier.forEach((n) => visited.add(n.id));

    const nextFrontierIds = new Set<string>();
    for (const node of frontier) {
      for (const neighborId of adjacency.get(node.id) ?? []) {
        const remaining = (inDegree.get(neighborId) ?? 0) - 1;
        inDegree.set(neighborId, remaining);
        if (remaining === 0) nextFrontierIds.add(neighborId);
      }
    }
    frontier = [...nextFrontierIds]
      .map((id) => nodeById.get(id))
      .filter((n): n is GraphNode => Boolean(n));
  }

  if (visited.size !== nodes.length) {
    const stuck = nodes.filter((n) => !visited.has(n.id)).map((n) => n.label);
    throw new Error(
      `Workflow graph contains a cycle or unreachable nodes: ${stuck.join(", ")}`
    );
  }

  return layers;
}

// ----------------------------------------------------------------------------
// Retry wrapper with exponential backoff
// ----------------------------------------------------------------------------

async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  retryLimit: number,
  backoffMs: number
): Promise<{ result: T; attempts: number }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= retryLimit + 1; attempt++) {
    try {
      const result = await fn(attempt);
      return { result, attempts: attempt };
    } catch (err) {
      lastError = err;
      if (attempt <= retryLimit) {
        const delay = backoffMs * 2 ** (attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

// ----------------------------------------------------------------------------
// Main entry point
// ----------------------------------------------------------------------------

export async function runWorkflow(
  args: RunWorkflowArgs
): Promise<RunWorkflowResult> {
  const { executionId, workflowId, organizationId, triggerPayload, io, onProgress } =
    args;

  const callStack = args._callStack ?? new Set<string>();
  if (callStack.has(workflowId)) {
    throw new Error(
      `Sub-workflow cycle detected: ${[...callStack, workflowId].join(" -> ")}`
    );
  }
  if (callStack.size >= MAX_SUB_WORKFLOW_DEPTH) {
    throw new Error(
      `Sub-workflow nesting exceeded max depth of ${MAX_SUB_WORKFLOW_DEPTH}`
    );
  }
  callStack.add(workflowId);

  const graph = await loadGraph(workflowId);
  const layers = buildLayers(graph.nodes, graph.edges);
  const totalNodes = graph.nodes.length;
  let completedNodes = 0;
  let hasFailures = false;

  const secrets = await loadDecryptedSecrets(organizationId);

  const context: ExecutionContext = {
    trigger: triggerPayload,
    nodes: {},
    secrets,
  };

  // Tracks which node ids are reachable given branches taken so far. Starts
  // with every node "active"; a LOGIC_CONDITION result deactivates the
  // subtree exclusively reachable through the untaken branch.
  const skipped = new Set<string>();

  const edgesByTarget = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = edgesByTarget.get(edge.targetNodeId) ?? [];
    list.push(edge);
    edgesByTarget.set(edge.targetNodeId, list);
  }
  const edgesBySource = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = edgesBySource.get(edge.sourceNodeId) ?? [];
    list.push(edge);
    edgesBySource.set(edge.sourceNodeId, list);
  }

  const workflowRoom = `workflow:${workflowId}`;

  for (const layer of layers) {
    // Parallel branch execution: every node in this layer has all of its
    // dependencies already resolved, so they run concurrently.
    await Promise.all(
      layer.map(async (node) => {
        const incomingEdges = edgesByTarget.get(node.id) ?? [];

        // A node is skipped if it has incoming edges but NONE of them
        // actually activate it — every edge is either from a skipped node,
        // a conditional edge whose branch wasn't taken, a normal edge whose
        // source failed (failure doesn't propagate down non-error paths),
        // or an error-branch edge whose source did NOT fail.
        const isSkipped =
          incomingEdges.length > 0 && !incomingEdges.some((edge) => edgeActivatesTarget(edge, context, skipped));

        if (isSkipped) {
          skipped.add(node.id);
          context.nodes[node.id] = { status: "SKIPPED", data: null };
          emitNodeStatus(io, workflowRoom, {
            executionId,
            workflowId,
            nodeId: node.clientId,
            status: "SKIPPED",
            timestamp: new Date().toISOString(),
          });
          completedNodes++;
          return;
        }

        await executeSingleNode({
          node,
          context,
          incomingEdges,
          executionId,
          workflowId,
          organizationId,
          io,
          workflowRoom,
          callStack,
        });

        if (context.nodes[node.id]?.status === "FAILED") {
          hasFailures = true;
        }

        completedNodes++;
        await onProgress?.(Math.round((completedNodes / totalNodes) * 100));
      })
    );
  }

  return { context, hasFailures };
}

// ----------------------------------------------------------------------------
// Single node execution: resolve config -> run handler -> persist -> emit
// ----------------------------------------------------------------------------

interface ExecuteSingleNodeArgs {
  node: GraphNode;
  context: ExecutionContext;
  incomingEdges: GraphEdge[];
  executionId: string;
  workflowId: string;
  organizationId: string;
  io: SocketIOServer;
  workflowRoom: string;
  callStack: Set<string>;
}

async function executeSingleNode(args: ExecuteSingleNodeArgs): Promise<void> {
  const {
    node,
    context,
    incomingEdges,
    executionId,
    workflowId,
    organizationId,
    io,
    workflowRoom,
    callStack,
  } = args;

  const retryLimit = node.retryLimit ?? DEFAULT_RETRY_LIMIT;
  const retryBackoffMs = node.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;

  emitNodeStatus(io, workflowRoom, {
    executionId,
    workflowId,
    nodeId: node.clientId,
    status: "RUNNING",
    timestamp: new Date().toISOString(),
  });

  const stepLog = await prisma.executionStepLog.create({
    data: {
      executionId,
      nodeId: node.id,
      status: PrismaStepStatus.RUNNING,
      startedAt: new Date(),
      input: buildNodeInput(incomingEdges, context) as any,
    },
  });

  const startedAt = Date.now();

  try {
    const resolvedConfig = resolveDeep(node.config, context);
    const nodeInput = buildNodeInput(incomingEdges, context);

    const { result, attempts } = await withRetry(
      () =>
        executeNode(node, resolvedConfig, nodeInput, context.trigger, {
          runSubWorkflow: async (targetWorkflowId, payload) => {
            const childExecution = await prisma.execution.create({
              data: {
                workflowId: targetWorkflowId,
                status: PrismaExecutionStatus.RUNNING,
                triggerPayload: payload as any,
                startedAt: new Date(),
              },
            });
            const childResult = await runWorkflow({
              executionId: childExecution.id,
              workflowId: targetWorkflowId,
              organizationId,
              triggerPayload: payload,
              io,
              _callStack: new Set(callStack),
            });
            await prisma.execution.update({
              where: { id: childExecution.id },
              data: {
                status: childResult.hasFailures
                  ? PrismaExecutionStatus.PARTIAL_SUCCESS
                  : PrismaExecutionStatus.SUCCESS,
                finishedAt: new Date(),
                contextSnapshot: childResult.context as any,
              },
            });
            return {
              hasFailures: childResult.hasFailures,
              output: childResult.context,
            };
          },
        }),
      retryLimit,
      retryBackoffMs
    );

    const latencyMs = Date.now() - startedAt;

    context.nodes[node.id] = {
      status: "SUCCESS",
      data: result.branch
        ? { ...(result.output as object), __branch: result.branch }
        : result.output,
      latencyMs,
    };

    await prisma.executionStepLog.update({
      where: { id: stepLog.id },
      data: {
        status: PrismaStepStatus.SUCCESS,
        finishedAt: new Date(),
        latencyMs,
        attempt: attempts,
        output: result.output as any,
      },
    });

    emitNodeStatus(io, workflowRoom, {
      executionId,
      workflowId,
      nodeId: node.clientId,
      status: "SUCCESS",
      latencyMs,
      attempt: attempts,
      output: result.output,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : "Unknown error";

    context.nodes[node.id] = { status: "FAILED", data: null, error: message, latencyMs };

    await prisma.executionStepLog.update({
      where: { id: stepLog.id },
      data: {
        status: PrismaStepStatus.FAILED,
        finishedAt: new Date(),
        latencyMs,
        error: message,
      },
    });

    emitNodeStatus(io, workflowRoom, {
      executionId,
      workflowId,
      nodeId: node.clientId,
      status: "FAILED",
      latencyMs,
      error: message,
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Determines whether a given incoming edge actually delivers activation to
 * its target, accounting for skipped ancestors, conditional (true/false)
 * branches, and error-handling branches.
 */
function edgeActivatesTarget(
  edge: GraphEdge,
  context: ExecutionContext,
  skipped: Set<string>
): boolean {
  if (skipped.has(edge.sourceNodeId)) return false;

  const sourceResult = context.nodes[edge.sourceNodeId];
  const sourceFailed = sourceResult?.status === "FAILED";

  if (edge.isErrorBranch) {
    // Error branches only fire when the upstream node exhausted retries.
    return sourceFailed;
  }

  if (sourceFailed) {
    // A normal (non-error-branch) edge never propagates past a failure.
    return false;
  }

  if (edge.conditionValue) {
    const takenBranch = (sourceResult?.data as any)?.__branch;
    return takenBranch === edge.conditionValue;
  }

  return true;
}

/** Merges outputs of all upstream nodes into a single input object for the current node. */
function buildNodeInput(
  incomingEdges: GraphEdge[],
  context: ExecutionContext
): unknown {
  if (incomingEdges.length === 0) return context.trigger;
  if (incomingEdges.length === 1) {
    return context.nodes[incomingEdges[0].sourceNodeId]?.data ?? null;
  }
  return incomingEdges.reduce<Record<string, unknown>>((acc, edge) => {
    acc[edge.sourceNodeId] = context.nodes[edge.sourceNodeId]?.data ?? null;
    return acc;
  }, {});
}

function emitNodeStatus(
  io: SocketIOServer,
  room: string,
  payload: {
    executionId: string;
    workflowId: string;
    nodeId: string;
    status: "RUNNING" | "SUCCESS" | "FAILED" | "SKIPPED";
    latencyMs?: number;
    attempt?: number;
    error?: string;
    output?: unknown;
    timestamp: string;
  }
): void {
  io.to(room).emit("node:status", payload);
}

async function loadDecryptedSecrets(
  organizationId: string
): Promise<Record<string, string>> {
  const secretRows = await prisma.environmentSecret.findMany({
    where: { organizationId },
  });

  const secrets: Record<string, string> = {};
  for (const row of secretRows) {
    try {
      secrets[row.key] = decryptSecret({
        encryptedValue: row.encryptedValue,
        iv: row.iv,
        authTag: row.authTag,
      });
    } catch {
      // A single corrupt/rotated secret shouldn't fail the whole execution;
      // nodes referencing it will simply fail with an "undefined" resolution.
      continue;
    }
  }
  return secrets;
}
