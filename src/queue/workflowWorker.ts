/**
 * FlowState — Distributed Workflow Job Processor
 * ----------------------------------------------------------------------------
 * Consumes workflow-run jobs from BullMQ, backed by Redis. Each job represents
 * a single workflow execution. The worker delegates actual DAG traversal to
 * the executor engine and is responsible only for:
 *   - Concurrency control (how many workflows run in parallel per worker)
 *   - Rate limiting (protects downstream HTTP targets / DB from bursts)
 *   - Retry + exponential backoff policy at the execution level
 *   - Persisting execution status transitions
 *   - Bridging queue lifecycle events -> Socket.io telemetry
 */

import { Worker, Job, QueueEvents, type ConnectionOptions } from "bullmq";
import IORedis from "ioredis";
import { PrismaClient, ExecutionStatus } from "@prisma/client";
import { Server as SocketIOServer } from "socket.io";
import { runWorkflow } from "../engine/executor";
import { WORKFLOW_QUEUE_NAME } from "../config/queue.config";

const prisma = new PrismaClient();

// ----------------------------------------------------------------------------
// Redis connection
// ----------------------------------------------------------------------------
// BullMQ requires maxRetriesPerRequest: null on the connection it manages
// internally so it can hold blocking connections open indefinitely.
const connection: ConnectionOptions = new IORedis(
  process.env.REDIS_URL ?? "redis://localhost:6379",
  {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  }
);

export interface WorkflowJobPayload {
  executionId: string;
  workflowId: string;
  triggerPayload: Record<string, unknown>;
  organizationId: string;
}

/**
 * Factory so the API server and the worker process can share the same
 * Socket.io instance when co-located, or the worker can run standalone with
 * a Redis adapter for cross-process emission (recommended in production).
 */
export function createWorkflowWorker(io: SocketIOServer) {
  const worker = new Worker<WorkflowJobPayload>(
    WORKFLOW_QUEUE_NAME,
    async (job: Job<WorkflowJobPayload>) => {
      const { executionId, workflowId, triggerPayload, organizationId } =
        job.data;

      await prisma.execution.update({
        where: { id: executionId },
        data: { status: ExecutionStatus.RUNNING, startedAt: new Date() },
      });

      io.to(`workflow:${workflowId}`).emit("execution:started", {
        executionId,
        workflowId,
        startedAt: new Date().toISOString(),
      });

      const startedAt = Date.now();

      try {
        const result = await runWorkflow({
          executionId,
          workflowId,
          triggerPayload,
          organizationId,
          io,
          // Surface live progress to BullMQ (visible in Bull Board / dashboards)
          onProgress: async (pct: number) => {
            await job.updateProgress(pct);
          },
        });

        const durationMs = Date.now() - startedAt;
        const finalStatus = result.hasFailures
          ? ExecutionStatus.PARTIAL_SUCCESS
          : ExecutionStatus.SUCCESS;

        await prisma.execution.update({
          where: { id: executionId },
          data: {
            status: finalStatus,
            finishedAt: new Date(),
            durationMs,
            contextSnapshot: result.context as any,
          },
        });

        io.to(`workflow:${workflowId}`).emit("execution:completed", {
          executionId,
          workflowId,
          status: finalStatus,
          durationMs,
        });

        return { executionId, status: finalStatus, durationMs };
      } catch (err) {
        const durationMs = Date.now() - startedAt;
        const message = err instanceof Error ? err.message : "Unknown error";

        await prisma.execution.update({
          where: { id: executionId },
          data: {
            status: ExecutionStatus.FAILED,
            finishedAt: new Date(),
            durationMs,
            error: message,
          },
        });

        io.to(`workflow:${workflowId}`).emit("execution:failed", {
          executionId,
          workflowId,
          error: message,
          durationMs,
        });

        // Re-throw so BullMQ registers the job as failed and applies the
        // configured retry/backoff strategy below.
        throw err;
      }
    },
    {
      connection,
      // Horizontal scale-out: multiple worker processes across machines can
      // all consume from the same queue; this only bounds concurrency
      // *within this process*.
      concurrency: Number(process.env.WORKFLOW_WORKER_CONCURRENCY ?? 10),

      // Protects downstream services (webhooks, third-party APIs) from
      // being hammered when many workflow executions fire simultaneously.
      limiter: {
        max: Number(process.env.WORKFLOW_RATE_LIMIT_MAX ?? 50),
        duration: Number(process.env.WORKFLOW_RATE_LIMIT_WINDOW_MS ?? 1000),
      },

      // Auto-remove completed/failed jobs to keep Redis memory bounded while
      // retaining enough history for the dashboard.
      removeOnComplete: { count: 1000, age: 24 * 3600 },
      removeOnFail: { count: 5000 },
    }
  );

  worker.on("failed", (job, err) => {
    console.error(
      `[workflowWorker] Job ${job?.id} failed (attempt ${job?.attemptsMade}):`,
      err.message
    );
  });

  worker.on("error", (err) => {
    console.error("[workflowWorker] Worker-level error:", err);
  });

  return worker;
}

/**
 * QueueEvents lets any process (not just the one running the Worker) observe
 * job lifecycle events — useful for a lightweight API-side listener that
 * updates in-memory dashboards without importing the full executor.
 */
export function createWorkflowQueueEvents() {
  return new QueueEvents(WORKFLOW_QUEUE_NAME, { connection });
}

// ----------------------------------------------------------------------------
// Job enqueue helper — called from the API layer (e.g. POST /workflows/:id/run)
// ----------------------------------------------------------------------------
import { Queue } from "bullmq";

export const workflowQueue = new Queue<WorkflowJobPayload>(
  WORKFLOW_QUEUE_NAME,
  { connection }
);

export interface EnqueueOptions {
  /** Per-execution override of the default retry attempts (default: 3) */
  attempts?: number;
  /** Base delay in ms for exponential backoff (default: 2000) */
  backoffDelayMs?: number;
  /** Delay before the job becomes eligible to run, for scheduled workflows */
  delayMs?: number;
  /** Priority: lower number = higher priority (BullMQ convention) */
  priority?: number;
}

export async function enqueueWorkflowExecution(
  payload: WorkflowJobPayload,
  options: EnqueueOptions = {}
) {
  return workflowQueue.add("run-workflow", payload, {
    attempts: options.attempts ?? 3,
    backoff: {
      type: "exponential",
      delay: options.backoffDelayMs ?? 2000,
    },
    delay: options.delayMs,
    priority: options.priority,
    // Idempotency guard: prevents double-enqueue of the same execution row
    // if the API request is retried by a flaky client.
    jobId: payload.executionId,
  });
}
