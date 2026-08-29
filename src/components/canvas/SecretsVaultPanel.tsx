"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  KeyRound,
  X,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
} from "lucide-react";

export interface SecretSummary {
  id: string;
  key: string;
  /** Server only ever returns a masked preview, e.g. "sk_live_••••••wX2p" */
  maskedPreview: string;
  updatedAt: string;
}

async function fetchSecrets(organizationId: string): Promise<SecretSummary[]> {
  const res = await fetch(`/api/organizations/${organizationId}/secrets`);
  if (!res.ok) throw new Error("Failed to load secrets");
  return res.json();
}

async function createSecret(
  organizationId: string,
  payload: { key: string; value: string }
) {
  const res = await fetch(`/api/organizations/${organizationId}/secrets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to save secret");
  return res.json();
}

async function deleteSecret(organizationId: string, secretId: string) {
  const res = await fetch(
    `/api/organizations/${organizationId}/secrets/${secretId}`,
    { method: "DELETE" }
  );
  if (!res.ok) throw new Error("Failed to delete secret");
}

interface SecretsVaultPanelProps {
  organizationId: string;
  isOpen: boolean;
  onClose: () => void;
}

export function SecretsVaultPanel({
  organizationId,
  isOpen,
  onClose,
}: SecretsVaultPanelProps) {
  const queryClient = useQueryClient();
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [revealNew, setRevealNew] = useState(false);

  const { data: secrets, isLoading } = useQuery({
    queryKey: ["secrets", organizationId],
    queryFn: () => fetchSecrets(organizationId),
    enabled: isOpen,
  });

  const createMutation = useMutation({
    mutationFn: () => createSecret(organizationId, { key: newKey, value: newValue }),
    onSuccess: () => {
      setNewKey("");
      setNewValue("");
      queryClient.invalidateQueries({ queryKey: ["secrets", organizationId] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (secretId: string) => deleteSecret(organizationId, secretId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["secrets", organizationId] }),
  });

  if (!isOpen) return null;

  const isValid = newKey.trim().length > 0 && newValue.trim().length > 0;

  return (
    <div className="absolute right-0 top-0 z-30 flex h-full w-96 flex-col border-l border-slate-800 bg-[#0F172A] shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <KeyRound className="h-4 w-4 text-sky-400" />
          Secrets Vault
        </div>
        <button
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-slate-800 px-4 py-3">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          Encrypted with AES-256-GCM at rest. Reference as{" "}
          <code className="rounded bg-slate-800 px-1 text-sky-400">
            {"{{secrets.KEY}}"}
          </code>
        </p>

        <div className="flex flex-col gap-2">
          <input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value.toUpperCase().replace(/\s+/g, "_"))}
            placeholder="SECRET_KEY_NAME"
            className="w-full rounded-md border border-slate-700 bg-[#1E293B] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
          />
          <div className="relative">
            <input
              type={revealNew ? "text" : "password"}
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder="Secret value"
              className="w-full rounded-md border border-slate-700 bg-[#1E293B] px-3 py-2 pr-9 text-xs text-slate-100 outline-none focus:border-sky-500"
            />
            <button
              type="button"
              onClick={() => setRevealNew((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              {revealNew ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <button
            onClick={() => createMutation.mutate()}
            disabled={!isValid || createMutation.isPending}
            className="flex items-center justify-center gap-1.5 rounded-md bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {createMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Add Secret
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {isLoading && (
          <div className="flex items-center justify-center py-10 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        )}

        {!isLoading && (secrets?.length ?? 0) === 0 && (
          <p className="px-2 py-6 text-center text-xs text-slate-500">
            No secrets yet. Add API keys, tokens, or credentials above.
          </p>
        )}

        <div className="flex flex-col gap-2">
          {secrets?.map((secret) => (
            <div
              key={secret.id}
              className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#1E293B] px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate font-mono text-xs font-medium text-slate-100">
                  {secret.key}
                </p>
                <p className="truncate font-mono text-[11px] text-slate-500">
                  {secret.maskedPreview}
                </p>
              </div>
              <button
                onClick={() => deleteMutation.mutate(secret.id)}
                disabled={deleteMutation.isPending}
                className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
