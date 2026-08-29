"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  Globe,
  Code2,
  Webhook,
  GitBranch,
  Timer,
  Braces,
  Boxes,
  Play,
  Save,
  Undo2,
  Redo2,
  History,
  BarChart3,
  KeyRound,
  CornerDownLeft,
} from "lucide-react";
import { useWorkflowStore, type FlowNode } from "../../store/useWorkflowStore";
import type { NodeType } from "../../types/execution";

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  group: "Insert Node" | "Actions" | "Navigate";
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

const NODE_ICONS: Record<NodeType, React.ComponentType<{ className?: string }>> = {
  HTTP_REQUEST: Globe,
  CODE: Code2,
  WEBHOOK_TRIGGER: Webhook,
  LOGIC_CONDITION: GitBranch,
  DELAY: Timer,
  JSON_TRANSFORMER: Braces,
  CRON_TRIGGER: Timer,
  SUB_WORKFLOW: Boxes,
};

const NODE_LABELS: Record<NodeType, string> = {
  HTTP_REQUEST: "HTTP Request",
  CODE: "Code Node",
  WEBHOOK_TRIGGER: "Webhook Trigger",
  LOGIC_CONDITION: "Logic Condition",
  DELAY: "Delay",
  JSON_TRANSFORMER: "JSON Transformer",
  CRON_TRIGGER: "Cron Trigger",
  SUB_WORKFLOW: "Sub-Workflow",
};

function defaultConfigFor(nodeType: NodeType): Record<string, any> {
  switch (nodeType) {
    case "HTTP_REQUEST":
      return { method: "GET", url: "", headers: {}, body: "" };
    case "CODE":
      return { source: "function run(input) {\n  return input;\n}" };
    case "LOGIC_CONDITION":
      return { expression: "" };
    case "DELAY":
      return { durationMs: 1000 };
    case "JSON_TRANSFORMER":
      return { mapping: {} };
    case "SUB_WORKFLOW":
      return { targetWorkflowId: "", waitForCompletion: true };
    default:
      return {};
  }
}

export interface CommandPaletteProps {
  onRunWorkflow: () => void;
  onSaveWorkflow: () => void;
  onOpenAnalytics: () => void;
  onOpenVersionHistory: () => void;
  onOpenSecretsVault: () => void;
}

export function CommandPalette({
  onRunWorkflow,
  onSaveWorkflow,
  onOpenAnalytics,
  onOpenVersionHistory,
  onOpenSecretsVault,
}: CommandPaletteProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [mounted, setMounted] = useState(false);

  const addNode = useWorkflowStore((s) => s.addNode);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const toggleTerminal = useWorkflowStore((s) => s.toggleTerminal);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => !prev);
        setQuery("");
        setActiveIndex(0);
      }
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const insertNodeAtCenter = (nodeType: NodeType) => {
    const newNode: FlowNode = {
      id: crypto.randomUUID(),
      type: "flowstateNode",
      position: { x: 240 + Math.random() * 120, y: 180 + Math.random() * 120 },
      data: {
        label: NODE_LABELS[nodeType],
        nodeType,
        config: defaultConfigFor(nodeType),
        status: "IDLE",
      },
    };
    addNode(newNode);
  };

  const items = useMemo<CommandItem[]>(() => {
    const nodeItems: CommandItem[] = (Object.keys(NODE_LABELS) as NodeType[]).map(
      (type) => ({
        id: `insert-${type}`,
        label: `Insert ${NODE_LABELS[type]}`,
        group: "Insert Node",
        icon: NODE_ICONS[type],
        run: () => insertNodeAtCenter(type),
      })
    );

    const actionItems: CommandItem[] = [
      {
        id: "run",
        label: "Run Workflow",
        hint: "⌘⏎",
        group: "Actions",
        icon: Play,
        run: onRunWorkflow,
      },
      {
        id: "save",
        label: "Save Workflow",
        hint: "⌘S",
        group: "Actions",
        icon: Save,
        run: onSaveWorkflow,
      },
      {
        id: "undo",
        label: "Undo",
        hint: "⌘Z",
        group: "Actions",
        icon: Undo2,
        run: undo,
      },
      {
        id: "redo",
        label: "Redo",
        hint: "⌘⇧Z",
        group: "Actions",
        icon: Redo2,
        run: redo,
      },
      {
        id: "terminal",
        label: "Toggle Execution Terminal",
        hint: "⌘J",
        group: "Actions",
        icon: Search,
        run: () => toggleTerminal(),
      },
    ];

    const navItems: CommandItem[] = [
      {
        id: "analytics",
        label: "Open Execution Analytics",
        group: "Navigate",
        icon: BarChart3,
        run: onOpenAnalytics,
      },
      {
        id: "history",
        label: "Open Version History",
        group: "Navigate",
        icon: History,
        run: onOpenVersionHistory,
      },
      {
        id: "secrets",
        label: "Open Secrets Vault",
        group: "Navigate",
        icon: KeyRound,
        run: onOpenSecretsVault,
      },
    ];

    return [...actionItems, ...navItems, ...nodeItems];
  }, [
    onRunWorkflow,
    onSaveWorkflow,
    onOpenAnalytics,
    onOpenVersionHistory,
    onOpenSecretsVault,
    undo,
    redo,
    toggleTerminal,
  ]);

  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    const q = query.toLowerCase();
    return items.filter((item) => item.label.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => setActiveIndex(0), [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = filtered[activeIndex];
      if (item) {
        item.run();
        setIsOpen(false);
      }
    }
  };

  if (!mounted || !isOpen) return null;

  let lastGroup: string | null = null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh]"
      onClick={() => setIsOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-700 bg-[#1E293B] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-slate-700 px-4 py-3">
          <Search className="h-4 w-4 text-slate-500" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search nodes, actions, or pages…"
            className="w-full bg-transparent text-sm text-slate-100 placeholder-slate-500 outline-none"
          />
          <kbd className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-500">
            esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {filtered.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              No matching commands.
            </p>
          )}

          {filtered.map((item, index) => {
            const showGroupHeader = item.group !== lastGroup;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={item.id}>
                {showGroupHeader && (
                  <p className="mt-1 px-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                    {item.group}
                  </p>
                )}
                <button
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => {
                    item.run();
                    setIsOpen(false);
                  }}
                  className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm transition-colors ${
                    index === activeIndex
                      ? "bg-sky-500/15 text-sky-300"
                      : "text-slate-200 hover:bg-slate-800"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </span>
                  {item.hint ? (
                    <span className="text-[11px] text-slate-500">{item.hint}</span>
                  ) : index === activeIndex ? (
                    <CornerDownLeft className="h-3.5 w-3.5 text-slate-500" />
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}
