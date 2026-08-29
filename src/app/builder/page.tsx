"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlowProvider,
  type ReactFlowInstance,
  type Viewport,
} from "reactflow";
import "reactflow/dist/style.css";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Play,
  Redo2,
  Save,
  Terminal,
  Undo2,
  Loader2,
  BarChart3,
  History,
  KeyRound,
  Command,
} from "lucide-react";

import { Sidebar } from "../../components/canvas/Sidebar";
import { ConfigDrawer } from "../../components/canvas/ConfigDrawer";
import { TerminalPanel } from "../../components/canvas/TerminalPanel";
import { CommandPalette } from "../../components/canvas/CommandPalette";
import { VersionHistoryPanel } from "../../components/canvas/VersionHistoryPanel";
import { SecretsVaultPanel } from "../../components/canvas/SecretsVaultPanel";
import { nodeTypes } from "../../components/canvas/CustomNode";
import {
  useCanRedo,
  useCanUndo,
  useWorkflowStore,
  type FlowNode,
} from "../../store/useWorkflowStore";
import { getSocket, joinWorkflowRoom, leaveWorkflowRoom } from "../../lib/socket";
import type { NodeStatusEvent } from "../../types/execution";
import type { NodeType } from "../../types/execution";

// ----------------------------------------------------------------------------
// Data fetching
// ----------------------------------------------------------------------------

const WORKFLOW_ID =
  typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("workflowId") ?? "demo-workflow"
    : "demo-workflow";

async function fetchWorkflow(workflowId: string) {
  const res = await fetch(`/api/workflows/${workflowId}`);
  if (!res.ok) throw new Error("Failed to load workflow");
  return res.json();
}

async function persistWorkflow(workflowId: string, payload: unknown) {
  const res = await fetch(`/api/workflows/${workflowId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to save workflow");
  return res.json();
}

async function triggerExecution(workflowId: string) {
  const res = await fetch(`/api/workflows/${workflowId}/run`, { method: "POST" });
  if (!res.ok) throw new Error("Failed to start execution");
  return res.json() as Promise<{ executionId: string }>;
}

// ----------------------------------------------------------------------------
// Toolbar
// ----------------------------------------------------------------------------

function Toolbar({
  onSave,
  onRun,
  isSaving,
  isRunning,
  onOpenAnalytics,
  onOpenVersionHistory,
  onOpenSecretsVault,
}: {
  onSave: () => void;
  onRun: () => void;
  isSaving: boolean;
  isRunning: boolean;
  onOpenAnalytics: () => void;
  onOpenVersionHistory: () => void;
  onOpenSecretsVault: () => void;
}) {
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const toggleTerminal = useWorkflowStore((s) => s.toggleTerminal);

  return (
    <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F172A] px-4 py-2.5">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-slate-100">FlowState</span>
        <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
          {WORKFLOW_ID}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }))}
          className="mr-1 flex items-center gap-1.5 rounded-md border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-500 hover:border-slate-700 hover:text-slate-300"
          title="Command palette"
        >
          <Command className="h-3.5 w-3.5" />
          <span>⌘K</span>
        </button>

        <button
          onClick={onOpenVersionHistory}
          className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          title="Version history"
        >
          <History className="h-4 w-4" />
        </button>
        <button
          onClick={onOpenSecretsVault}
          className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          title="Secrets vault"
        >
          <KeyRound className="h-4 w-4" />
        </button>
        <button
          onClick={onOpenAnalytics}
          className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          title="Execution analytics"
        >
          <BarChart3 className="h-4 w-4" />
        </button>

        <div className="mx-1 h-5 w-px bg-slate-800" />

        <button
          onClick={undo}
          disabled={!canUndo}
          className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
          title="Undo (Cmd+Z)"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          onClick={redo}
          disabled={!canRedo}
          className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
          title="Redo (Cmd+Shift+Z)"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        <div className="mx-1 h-5 w-px bg-slate-800" />

        <button
          onClick={() => toggleTerminal()}
          className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          title="Toggle terminal (Cmd+J)"
        >
          <Terminal className="h-4 w-4" />
        </button>

        <button
          onClick={onSave}
          disabled={isSaving}
          className="flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          Save
        </button>

        <button
          onClick={onRun}
          disabled={isRunning}
          className="flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
        >
          {isRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          Run Workflow
        </button>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Canvas
// ----------------------------------------------------------------------------

function Canvas() {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const onNodesChange = useWorkflowStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkflowStore((s) => s.onEdgesChange);
  const onConnect = useWorkflowStore((s) => s.onConnect);
  const addNode = useWorkflowStore((s) => s.addNode);
  const selectNode = useWorkflowStore((s) => s.selectNode);
  const setViewport = useWorkflowStore((s) => s.setViewport);

  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const nodeType = event.dataTransfer.getData(
        "application/flowstate-node"
      ) as NodeType;
      if (!nodeType || !rfInstance || !reactFlowWrapper.current) return;

      const bounds = reactFlowWrapper.current.getBoundingClientRect();
      const position = rfInstance.screenToFlowPosition({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });

      const newNode: FlowNode = {
        id: crypto.randomUUID(),
        type: "flowstateNode",
        position,
        data: {
          label: nodeType.replace(/_/g, " "),
          nodeType,
          config: defaultConfigFor(nodeType),
          status: "IDLE",
        },
      };

      addNode(newNode);
    },
    [rfInstance, addNode]
  );

  return (
    <div ref={reactFlowWrapper} className="relative h-full flex-1 bg-[#0F172A]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onInit={setRfInstance}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeClick={(_, node) => selectNode(node.id)}
        onPaneClick={() => selectNode(null)}
        onMoveEnd={(_, viewport: Viewport) => setViewport(viewport)}
        snapToGrid
        snapGrid={[16, 16]}
        fitView
        minZoom={0.2}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        defaultEdgeOptions={{
          animated: true,
          style: { stroke: "#38BDF8", strokeWidth: 2 },
        }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={16}
          size={1}
          color="#1E293B"
        />
        <Controls className="!border !border-slate-800 !bg-[#1E293B] [&>button]:!border-slate-800 [&>button]:!bg-[#1E293B] [&>button]:!text-slate-300" />
        <MiniMap
          className="!border !border-slate-800 !bg-[#0F172A]"
          maskColor="rgba(15, 23, 42, 0.75)"
          nodeColor="#38BDF8"
        />
      </ReactFlow>
    </div>
  );
}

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

// ----------------------------------------------------------------------------
// Page — data loading, socket wiring, keyboard shortcuts
// ----------------------------------------------------------------------------

function BuilderPageInner() {
  const loadWorkflow = useWorkflowStore((s) => s.loadWorkflow);
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const applyNodeStatusEvent = useWorkflowStore((s) => s.applyNodeStatusEvent);
  const appendStepLog = useWorkflowStore((s) => s.appendStepLog);
  const setActiveExecution = useWorkflowStore((s) => s.setActiveExecution);
  const resetAllNodeStatuses = useWorkflowStore((s) => s.resetAllNodeStatuses);
  const toggleTerminal = useWorkflowStore((s) => s.toggleTerminal);

  const { data, isLoading } = useQuery({
    queryKey: ["workflow", WORKFLOW_ID],
    queryFn: () => fetchWorkflow(WORKFLOW_ID),
  });

  const saveMutation = useMutation({
    mutationFn: (payload: unknown) => persistWorkflow(WORKFLOW_ID, payload),
  });

  const runMutation = useMutation({
    mutationFn: () => triggerExecution(WORKFLOW_ID),
    onSuccess: ({ executionId }) => {
      resetAllNodeStatuses();
      setActiveExecution(executionId);
      toggleTerminal(true);
    },
  });

  const [isVersionHistoryOpen, setIsVersionHistoryOpen] = useState(false);
  const [isSecretsVaultOpen, setIsSecretsVaultOpen] = useState(false);
  const organizationId: string = data?.organizationId ?? "demo-org";

  // ---- hydrate store once workflow data arrives ----
  useEffect(() => {
    if (data) {
      loadWorkflow(WORKFLOW_ID, data.nodes ?? [], data.edges ?? []);
    }
  }, [data, loadWorkflow]);

  // ---- socket.io telemetry subscription ----
  useEffect(() => {
    const socket = getSocket();
    joinWorkflowRoom(WORKFLOW_ID);

    const handleNodeStatus = (event: NodeStatusEvent) => {
      applyNodeStatusEvent({
        nodeId: event.nodeId,
        status: event.status,
        latencyMs: event.latencyMs,
        error: event.error,
      });

      const node = useWorkflowStore
        .getState()
        .nodes.find((n) => n.id === event.nodeId);

      appendStepLog({
        id: `${event.executionId}-${event.nodeId}-${event.timestamp}`,
        nodeId: event.nodeId,
        nodeLabel: node?.data.label ?? event.nodeId,
        status: event.status,
        latencyMs: event.latencyMs,
        error: event.error,
        timestamp: event.timestamp,
      });
    };

    socket.on("node:status", handleNodeStatus);

    return () => {
      socket.off("node:status", handleNodeStatus);
      leaveWorkflowRoom(WORKFLOW_ID);
    };
  }, [applyNodeStatusEvent, appendStepLog]);

  // ---- keyboard shortcuts ----
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (isMeta && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggleTerminal();
      }
      if (isMeta && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        useWorkflowStore.getState().undo();
      }
      if (isMeta && e.key.toLowerCase() === "z" && e.shiftKey) {
        e.preventDefault();
        useWorkflowStore.getState().redo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [toggleTerminal]);

  const handleSave = () => {
    saveMutation.mutate({
      nodes: nodes.map((n) => ({
        clientId: n.id,
        type: n.data.nodeType,
        label: n.data.label,
        position: n.position,
        config: n.data.config,
      })),
      edges: edges.map((e) => ({
        clientId: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        conditionValue: e.data?.conditionValue,
      })),
    });
  };

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0F172A] text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading workflow…
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0F172A]">
      <Toolbar
        onSave={handleSave}
        onRun={() => runMutation.mutate()}
        isSaving={saveMutation.isPending}
        isRunning={runMutation.isPending}
        onOpenAnalytics={() =>
          window.open(`/analytics?workflowId=${WORKFLOW_ID}`, "_blank")
        }
        onOpenVersionHistory={() => {
          setIsSecretsVaultOpen(false);
          setIsVersionHistoryOpen((v) => !v);
        }}
        onOpenSecretsVault={() => {
          setIsVersionHistoryOpen(false);
          setIsSecretsVaultOpen((v) => !v);
        }}
      />

      <div className="relative flex flex-1 overflow-hidden">
        <Sidebar />
        <Canvas />
        <ConfigDrawer />

        <VersionHistoryPanel
          workflowId={WORKFLOW_ID}
          isOpen={isVersionHistoryOpen}
          onClose={() => setIsVersionHistoryOpen(false)}
        />
        <SecretsVaultPanel
          organizationId={organizationId}
          isOpen={isSecretsVaultOpen}
          onClose={() => setIsSecretsVaultOpen(false)}
        />
      </div>

      <TerminalPanel />

      <CommandPalette
        onRunWorkflow={() => runMutation.mutate()}
        onSaveWorkflow={handleSave}
        onOpenAnalytics={() =>
          window.open(`/analytics?workflowId=${WORKFLOW_ID}`, "_blank")
        }
        onOpenVersionHistory={() => setIsVersionHistoryOpen(true)}
        onOpenSecretsVault={() => setIsSecretsVaultOpen(true)}
      />
    </div>
  );
}

export default function BuilderPage() {
  return (
    <ReactFlowProvider>
      <BuilderPageInner />
    </ReactFlowProvider>
  );
}
