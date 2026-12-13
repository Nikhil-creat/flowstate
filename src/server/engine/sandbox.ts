/** Runs user JavaScript inside an isolated-vm isolate (separate heap, memory cap, hard timeout, no I/O). */
export async function runSandbox(code: string, input: unknown, timeoutMs = 2000): Promise<unknown> {
  const ivm = (await import('isolated-vm')).default;
  const isolate = new ivm.Isolate({ memoryLimit: 64 });
  try {
    const context = await isolate.createContext();
    await context.global.set('input', new ivm.ExternalCopy(input).copyInto());
    const script = await isolate.compileScript(`(function(){ ${code}\n})()`);
    return await script.run(context, { timeout: Math.min(timeoutMs, 10000), copy: true });
  } finally {
    isolate.dispose();
  }
}
