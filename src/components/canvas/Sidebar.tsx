"use client";

import type { DragEvent } from "react";
import {
  Globe,
  Code2,
  Webhook,
  GitBranch,
  Timer,
  Braces,
  Boxes,
} from "lucide-react";
import type { NodeType } from "../../types/execution";

interface PaletteItem {
  type: NodeType;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PALETTE: PaletteItem[] = [
  {
    type: "WEBHOOK_TRIGGER",
    label: "Webhook Trigger",
    description: "Start on inbound HTTP call",
    icon: Webhook,
  },
  {
    type: "HTTP_REQUEST",
    label: "HTTP Request",
    description: "Call any REST endpoint",
    icon: Globe,
  },
  {
    type: "CODE",
    label: "Code Node",
    description: "Run sandboxed JavaScript",
    icon: Code2,
  },
  {
    type: "LOGIC_CONDITION",
    label: "Logic Condition",
    description: "Branch true / false",
    icon: GitBranch,
  },
  {
    type: "DELAY",
    label: "Delay",
    description: "Pause before continuing",
    icon: Timer,
  },
  {
    type: "JSON_TRANSFORMER",
    label: "JSON Transformer",
    description: "Reshape upstream data",
    icon: Braces,
  },
  {
    type: "SUB_WORKFLOW",
    label: "Sub-Workflow",
    description: "Call another workflow",
    icon: Boxes,
  },
];

function onDragStart(event: DragEvent<HTMLDivElement>, nodeType: NodeType) {
  event.dataTransfer.setData("application/flowstate-node", nodeType);
  event.dataTransfer.effectAllowed = "move";
}

export function Sidebar() {
  return (
    <aside className="flex h-full w-64 flex-col border-r border-slate-800 bg-[#0F172A] p-4">
      <h2 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
        Node Palette
      </h2>
      <p className="mb-4 text-[11px] text-slate-500">Drag onto the canvas</p>

      <div className="flex flex-col gap-2 overflow-y-auto">
        {PALETTE.map((item) => (
          <div
            key={item.type}
            draggable
            onDragStart={(e) => onDragStart(e, item.type)}
            className="group flex cursor-grab items-center gap-3 rounded-lg border border-slate-800 bg-[#1E293B] p-3 transition-colors hover:border-sky-500/60 hover:bg-slate-800 active:cursor-grabbing"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-700/60 group-hover:bg-sky-500/20">
              <item.icon className="h-4 w-4 text-sky-300" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-100">
                {item.label}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {item.description}
              </p>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
