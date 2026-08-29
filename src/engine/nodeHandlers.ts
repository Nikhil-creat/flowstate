/**
 * FlowState — Node Type Handlers
 * ----------------------------------------------------------------------------
 * Each handler receives its fully variable-resolved config and returns a
 * plain-serializable output that gets merged into the ExecutionContext under
 * `nodes.<id>.data`. Handlers throw on failure; the executor is responsible
 * for catching, logging, and applying retry policy.
 */

import { runInSandbox } from "./sandbox";
import type { GraphNode } from "../types/execution";

export interface NodeExecutionResult {
  output: unknown;
  /** For LOGIC_CONDITION nodes: which outgoing handle to traverse */
  branch?: "true" | "false";
}

async function handleHttpRequest(config: any): Promise<NodeExecutionResult> {
  const {
    method = "GET",
    url,
    headers = {},
    body,
    timeoutMs = 15000,
  } = config;

  if (!url) throw new Error("HTTP Request node: 'url' is required");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method,
      headers,
      body:
        body !== undefined && method !== "GET" && method !== "HEAD"
          ? typeof body === "string"
            ? body
            : JSON.stringify(body)
          : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get("content-type") ?? "";
    const data = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : await response.text();

    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} ${response.statusText}: ${
          typeof data === "string" ? data.slice(0, 500) : JSON.stringify(data)
        }`
      );
    }

    return {
      output: {
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        data,
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function handleCode(config: any, input: unknown): Promise<NodeExecutionResult> {
  const { source, timeoutMs = 5000 } = config;
  if (!source) throw new Error("Code node: 'source' is required");

  const { output, consoleLogs } = await runInSandbox({
    source,
    input,
    timeoutMs,
  });

  return { output: { result: output, logs: consoleLogs } };
}

async function handleLogicCondition(config: any): Promise<NodeExecutionResult> {
  // `expression` is pre-resolved by the variable resolver before this runs,
  // so by the time we get here it's a plain JS-evaluable boolean expression
  // string with literal values substituted in, e.g. "150 > 100".
  const { expression } = config;
  if (typeof expression !== "string") {
    throw new Error("Logic Condition node: 'expression' is required");
  }

  // Evaluated in the same isolated-vm sandbox as Code nodes — never via
  // host-side eval() — since the expression may contain interpolated,
  // user/upstream-controlled data.
  const { output } = await runInSandbox({
    source: `function run(input) { return Boolean(${JSON.stringify(
      expression
    )} === "true" ? true : (${safeExpressionOrFalse(expression)})); }`,
    input: null,
    timeoutMs: 2000,
  });

  const branch: "true" | "false" = output ? "true" : "false";
  return { output: { result: Boolean(output) }, branch };
}

function safeExpressionOrFalse(expr: string): string {
  // Defense-in-depth: only allow a restricted character set for condition
  // expressions (comparisons, booleans, numbers, quoted strings, basic
  // logical operators) before it ever reaches the sandbox evaluator.
  const allowed = /^[\s\w"'.<>=!&|()+\-*/%,\[\]:]*$/;
  if (!allowed.test(expr)) {
    throw new Error("Logic Condition: expression contains disallowed characters");
  }
  return expr;
}

async function handleDelay(config: any): Promise<NodeExecutionResult> {
  const { durationMs = 1000 } = config;
  await new Promise((resolve) => setTimeout(resolve, Math.min(durationMs, 300_000)));
  return { output: { delayedMs: durationMs } };
}

async function handleJsonTransformer(
  config: any,
  input: unknown
): Promise<NodeExecutionResult> {
  // `mapping` is a resolved plain object describing the desired output shape;
  // values were already interpolated by the variable resolver up-stream, so
  // this handler just passes the resolved shape through.
  const { mapping } = config;
  return { output: mapping ?? input };
}

async function handleWebhookTrigger(
  config: any,
  triggerPayload: unknown
): Promise<NodeExecutionResult> {
  // Trigger nodes are "sources": their output IS the payload that kicked off
  // the execution (already captured on ExecutionContext.trigger).
  return { output: triggerPayload ?? {} };
}

/**
 * SUB_WORKFLOW nodes let one workflow invoke another as a single step,
 * enabling composability (shared "notify-on-failure" or "enrich-lead"
 * workflows reused across many parents) instead of copy-pasting node chains.
 *
 * The actual recursive call into the DAG executor is injected via
 * `deps.runSubWorkflow` rather than imported directly here, which avoids a
 * circular import between executor.ts <-> nodeHandlers.ts and keeps this
 * file unit-testable without spinning up the whole engine.
 */
export interface NodeHandlerDeps {
  runSubWorkflow?: (
    workflowId: string,
    payload: Record<string, unknown>
  ) => Promise<{ hasFailures: boolean; output: unknown }>;
}

async function handleSubWorkflow(
  config: any,
  input: unknown,
  deps: NodeHandlerDeps
): Promise<NodeExecutionResult> {
  const { targetWorkflowId, waitForCompletion = true } = config;
  if (!targetWorkflowId) {
    throw new Error("Sub-Workflow node: 'targetWorkflowId' is required");
  }
  if (!deps.runSubWorkflow) {
    throw new Error("Sub-Workflow execution is not available in this context");
  }

  if (!waitForCompletion) {
    // Fire-and-forget: don't block the parent branch on the child's result.
    void deps.runSubWorkflow(targetWorkflowId, input as Record<string, unknown>);
    return { output: { dispatched: true, targetWorkflowId } };
  }

  const result = await deps.runSubWorkflow(
    targetWorkflowId,
    input as Record<string, unknown>
  );

  if (result.hasFailures) {
    throw new Error(
      `Sub-workflow ${targetWorkflowId} completed with failures`
    );
  }

  return { output: result.output };
}

export async function executeNode(
  node: GraphNode,
  resolvedConfig: Record<string, any>,
  input: unknown,
  triggerPayload: unknown,
  deps: NodeHandlerDeps = {}
): Promise<NodeExecutionResult> {
  switch (node.type) {
    case "HTTP_REQUEST":
      return handleHttpRequest(resolvedConfig);
    case "CODE":
      return handleCode(resolvedConfig, input);
    case "LOGIC_CONDITION":
      return handleLogicCondition(resolvedConfig);
    case "DELAY":
      return handleDelay(resolvedConfig);
    case "JSON_TRANSFORMER":
      return handleJsonTransformer(resolvedConfig, input);
    case "WEBHOOK_TRIGGER":
    case "CRON_TRIGGER":
      return handleWebhookTrigger(resolvedConfig, triggerPayload);
    case "SUB_WORKFLOW":
      return handleSubWorkflow(resolvedConfig, input, deps);
    default:
      throw new Error(`Unsupported node type: ${node.type}`);
  }
}
