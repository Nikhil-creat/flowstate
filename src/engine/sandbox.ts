/**
 * FlowState — Secure Script Execution Sandbox
 * ----------------------------------------------------------------------------
 * Executes user-authored "Code" node scripts inside an isolated-vm context
 * with no access to the host process, filesystem, or network. This is what
 * makes user-supplied JS safe to run multi-tenant on shared infrastructure.
 *
 * Design notes:
 *   - A fresh Isolate + Context is created per invocation and disposed
 *     immediately after, so no state or memory leaks across tenants/executions.
 *   - `input` is copied into the isolate as a plain value (structured clone via
 *     isolated-vm's Reference transfer), never a live object reference — the
 *     script cannot reach back into host memory.
 *   - A hard wall-clock timeout prevents infinite loops / runaway scripts from
 *     starving worker concurrency slots.
 *   - Memory is capped per-isolate to bound worst-case resource usage.
 */

import ivm from "isolated-vm";

export interface SandboxRunOptions {
  /** The user's JS source. Must define a function `run(input) { ... return x }` */
  source: string;
  input: unknown;
  timeoutMs?: number;
  memoryLimitMb?: number;
}

export interface SandboxRunResult {
  output: unknown;
  consoleLogs: string[];
}

export async function runInSandbox(
  options: SandboxRunOptions
): Promise<SandboxRunResult> {
  const { source, input, timeoutMs = 5000, memoryLimitMb = 64 } = options;

  const isolate = new ivm.Isolate({ memoryLimit: memoryLimitMb });
  const consoleLogs: string[] = [];

  try {
    const context = await isolate.createContext();
    const jail = context.global;

    // Expose only a minimal, inert console.log — nothing else from the host
    // global scope leaks in (no require, no process, no fetch, no fs).
    await jail.set(
      "__hostLog",
      new ivm.Reference((...args: unknown[]) => {
        consoleLogs.push(
          args
            .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
            .join(" ")
        );
      })
    );

    await jail.set("__input", new ivm.ExternalCopy(input).copyInto());

    const bootstrap = `
      const console = { log: (...args) => __hostLog.applySync(undefined, args) };
      ${source}
      (function() {
        if (typeof run !== "function") {
          throw new Error("Code node must define: function run(input) { ... }");
        }
        return run(__input);
      })();
    `;

    const script = await isolate.compileScript(bootstrap);
    const resultRef = await script.run(context, {
      timeout: timeoutMs,
      copy: true,
    });

    return { output: resultRef, consoleLogs };
  } finally {
    isolate.dispose();
  }
}
