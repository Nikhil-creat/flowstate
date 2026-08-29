"use client";

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { History, X, RotateCcw, Loader2, GitCommitHorizontal } from "lucide-react";
import { useWorkflowStore, type FlowNode, type FlowEdge } from "../../store/useWorkflowStore";

export interface WorkflowVersionSummary {
  id: string;
  versionNumber: number;
  label: string | null;
  createdAt: string;
  createdByName: string | null;
  nodeCount: number;
  edgeCount: number;
}

async function fetchVersions(workflowId: string): Promise<WorkflowVersionSummary[]> {
  const res = await fetch(`/api/workflows/${workflowId}/versions`);
  if (!res.ok) throw new Error("Failed to load version history");
  return res.json();
}

async function fetchVersionSnapshot(
  workflowId: string,
  versionId: string
): Promise<{ nodes: FlowNode[]; edges: FlowEdge[] }> {
  const res = await fetch(
    `/api/workflows/${workflowId}/versions/${versionId}`
  );
  if (!res.ok) throw new Error("Failed to load version snapshot");
  return res.json();
}

interface VersionHistoryPanelProps {
  workflowId: string;
  isOpen: boolean;
  onClose: () => void;
}

export function VersionHistoryPanel({
  workflowId,
  isOpen,
  onClose,
}: VersionHistoryPanelProps) {
  const loadWorkflow = useWorkflowStore((s) => s.loadWorkflow);
  const queryClient = useQueryClient();
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const { data: versions, isLoading } = useQuery({
    queryKey: ["workflow-versions", workflowId],
    queryFn: () => fetchVersions(workflowId),
    enabled: isOpen,
  });

  const restoreMutation = useMutation({
    mutationFn: async (versionId: string) => {
      const snapshot = await fetchVersionSnapshot(workflowId, versionId);
      return snapshot;
    },
    onMutate: (versionId) => setRestoringId(versionId),
    onSuccess: (snapshot) => {
      loadWorkflow(workflowId, snapshot.nodes, snapshot.edges);
      queryClient.invalidateQueries({ queryKey: ["workflow-versions", workflowId] });
    },
    onSettled: () => setRestoringId(null),
  });

  useEffect(() => {
    if (!isOpen) setRestoringId(null);
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="absolute right-0 top-0 z-30 flex h-full w-96 flex-col border-l border-slate-800 bg-[#0F172A] shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <History className="h-4 w-4 text-sky-400" />
          Version History
        </div>
        <button
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {isLoading && (
          <div className="flex items-center justify-center py-10 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        )}

        {!isLoading && (versions?.length ?? 0) === 0 && (
          <p className="px-2 py-6 text-center text-xs text-slate-500">
            No saved versions yet. Every save creates a restore point here.
          </p>
        )}

        <ol className="relative ml-3 border-l border-slate-800">
          {versions?.map((version, idx) => (
            <li key={version.id} className="mb-4 ml-4">
              <span className="absolute -left-[7px] flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-[#0F172A] bg-sky-500">
                <GitCommitHorizontal className="h-2 w-2 text-slate-950" />
              </span>

              <div className="rounded-lg border border-slate-800 bg-[#1E293B] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-100">
                    v{version.versionNumber}
                    {idx === 0 && (
                      <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
                        current
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {new Date(version.createdAt).toLocaleString()}
                  </span>
                </div>

                {version.label && (
                  <p className="mt-1 text-xs text-slate-400">{version.label}</p>
                )}

                <p className="mt-1.5 text-[11px] text-slate-500">
                  {version.nodeCount} nodes · {version.edgeCount} edges
                  {version.createdByName ? ` · ${version.createdByName}` : ""}
                </p>

                {idx !== 0 && (
                  <button
                    onClick={() => restoreMutation.mutate(version.id)}
                    disabled={restoringId === version.id}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700 py-1.5 text-xs font-medium text-slate-300 hover:border-sky-500 hover:text-sky-400 disabled:opacity-50"
                  >
                    {restoringId === version.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    Restore this version
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
