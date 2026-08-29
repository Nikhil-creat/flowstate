"use client";

import { useEffect, useRef } from "react";
import { Terminal, X, Trash2, CheckCircle2, XCircle, Loader2, MinusCircle } from "lucide-react";
import { useWorkflowStore } from "../../store/useWorkflowStore";

const STATUS_STYLES: Record<string, { icon: React.ComponentType<{ className?: string }>; color: string }> = {
  RUNNING: { icon: Loader2, color: "text-sky-400" },
  SUCCESS: { icon: CheckCircle2, color: "text-emerald-500" },
  FAILED: { icon: XCircle, color: "text-red-500" },
  SKIPPED: { icon: MinusCircle, color: "text-slate-500" },
};

export function TerminalPanel() {
  const isOpen = useWorkflowStore((s) => s.isTerminalOpen);
  const toggleTerminal = useWorkflowStore((s) => s.toggleTerminal);
  const stepLogs = useWorkflowStore((s) => s.stepLogs);
  const clearStepLogs = useWorkflowStore((s) => s.clearStepLogs);
  const activeExecutionId = useWorkflowStore((s) => s.activeExecutionId);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [stepLogs.length]);

  if (!isOpen) return null;

  return (
    <div className="flex h-64 flex-col border-t border-slate-800 bg-[#0B1120]">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          <Terminal className="h-3.5 w-3.5" />
          Execution Replay
          {activeExecutionId && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-sky-400">
              {activeExecutionId.slice(0, 12)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={clearStepLogs}
            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
            title="Clear log"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => toggleTerminal(false)}
            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
            title="Close (Cmd+J)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 py-2 font-mono text-[12px] leading-relaxed"
      >
        {stepLogs.length === 0 ? (
          <p className="text-slate-600">
            No telemetry yet — run the workflow to see live step logs.
          </p>
        ) : (
          stepLogs.map((log) => {
            const style = STATUS_STYLES[log.status] ?? {
              icon: MinusCircle,
              color: "text-slate-500",
            };
            const Icon = style.icon;
            return (
              <div key={log.id} className="flex items-start gap-2 py-0.5">
                <span className="shrink-0 text-slate-600">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
                <Icon
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${style.color} ${
                    log.status === "RUNNING" ? "animate-spin" : ""
                  }`}
                />
                <span className="text-slate-300">{log.nodeLabel}</span>
                <span className={style.color}>{log.status}</span>
                {typeof log.latencyMs === "number" && (
                  <span className="text-slate-500">{log.latencyMs}ms</span>
                )}
                {log.error && (
                  <span className="text-red-400">— {log.error}</span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
