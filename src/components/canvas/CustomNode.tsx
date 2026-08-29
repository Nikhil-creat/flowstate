"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps } from "reactflow";
import { motion } from "framer-motion";
import {
  Globe,
  Code2,
  Webhook,
  GitBranch,
  Timer,
  Braces,
  Boxes,
  Loader2,
  CheckCircle2,
  XCircle,
  MinusCircle,
} from "lucide-react";
import type { FlowNodeData } from "../../store/useWorkflowStore";

const NODE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  HTTP_REQUEST: Globe,
  CODE: Code2,
  WEBHOOK_TRIGGER: Webhook,
  LOGIC_CONDITION: GitBranch,
  DELAY: Timer,
  JSON_TRANSFORMER: Braces,
  CRON_TRIGGER: Timer,
  SUB_WORKFLOW: Boxes,
};

const STATUS_BORDER: Record<string, string> = {
  IDLE: "border-slate-700",
  RUNNING: "border-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.55)]",
  SUCCESS: "border-emerald-500 shadow-[0_0_14px_rgba(16,185,129,0.45)]",
  FAILED: "border-red-500 shadow-[0_0_14px_rgba(239,68,68,0.5)]",
  SKIPPED: "border-slate-600 opacity-50",
};

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case "RUNNING":
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />;
    case "SUCCESS":
      return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />;
    case "FAILED":
      return <XCircle className="h-3.5 w-3.5 text-red-500" />;
    case "SKIPPED":
      return <MinusCircle className="h-3.5 w-3.5 text-slate-500" />;
    default:
      return <span className="h-2 w-2 rounded-full bg-slate-600" />;
  }
}

function CustomNodeImpl({ data, selected }: NodeProps<FlowNodeData>) {
  const Icon = NODE_ICONS[data.nodeType] ?? Globe;
  const borderClass = STATUS_BORDER[data.status] ?? STATUS_BORDER.IDLE;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className={[
        "min-w-[220px] rounded-xl border-2 bg-[#1E293B] px-4 py-3 transition-colors duration-300",
        borderClass,
        selected ? "ring-2 ring-sky-400/60" : "",
      ].join(" ")}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-3 !w-3 !border-2 !border-slate-500 !bg-[#0F172A]"
      />

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-700/60">
            <Icon className="h-4 w-4 text-sky-300" />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-100">{data.label}</p>
            <p className="text-[11px] uppercase tracking-wide text-slate-400">
              {data.nodeType.replace(/_/g, " ")}
            </p>
          </div>
        </div>
        <StatusIcon status={data.status} />
      </div>

      {typeof data.latencyMs === "number" && (
        <p className="mt-2 text-[11px] text-slate-400">
          {data.latencyMs.toLocaleString()} ms
        </p>
      )}

      {data.error && (
        <p className="mt-1 line-clamp-2 text-[11px] text-red-400">{data.error}</p>
      )}

      {data.nodeType === "LOGIC_CONDITION" ? (
        <>
          <Handle
            type="source"
            position={Position.Right}
            id="true"
            style={{ top: "35%" }}
            className="!h-3 !w-3 !border-2 !border-emerald-500 !bg-[#0F172A]"
          />
          <Handle
            type="source"
            position={Position.Right}
            id="false"
            style={{ top: "65%" }}
            className="!h-3 !w-3 !border-2 !border-red-500 !bg-[#0F172A]"
          />
        </>
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-3 !w-3 !border-2 !border-slate-500 !bg-[#0F172A]"
        />
      )}

      {/* Error-branch output — connect this to a fallback/notify path.
          Fires only if this node fails after exhausting its retries. */}
      <Handle
        type="source"
        position={Position.Bottom}
        id="error"
        title="On error"
        className="!h-2.5 !w-2.5 !border-2 !border-red-500/70 !bg-[#0F172A]"
      />
    </motion.div>
  );
}

export const CustomNode = memo(CustomNodeImpl);
export const nodeTypes = { flowstateNode: CustomNode };
