"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import { X, Plus, Trash2, PlayCircle, Loader2 } from "lucide-react";
import { useWorkflowStore, useSelectedNode } from "../../store/useWorkflowStore";

interface VariableSuggestion {
  token: string;
  preview: string;
}

/** Builds `{{nodes.<id>.data}}` suggestions from every node upstream of the selected one. */
function useVariableSuggestions(): VariableSuggestion[] {
  const nodes = useWorkflowStore((s) => s.nodes);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);

  return useMemo(() => {
    return nodes
      .filter((n) => n.id !== selectedNodeId)
      .map((n) => ({
        token: `{{nodes.${n.id}.data}}`,
        preview: n.data.label,
      }));
  }, [nodes, selectedNodeId]);
}

function LabeledField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-4">
      <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-slate-400">
        {label}
      </label>
      {children}
    </div>
  );
}

const inputClass =
  "w-full rounded-md border border-slate-700 bg-[#0F172A] px-3 py-2 text-sm text-slate-100 outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/50";

function VariableAwareInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}) {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const suggestions = useVariableSuggestions();

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    onChange(val);
    setShowSuggestions(val.endsWith("@"));
  };

  const applySuggestion = (token: string) => {
    onChange(value.replace(/@$/, token));
    setShowSuggestions(false);
  };

  return (
    <div className="relative">
      <input
        className={inputClass}
        value={value}
        placeholder={placeholder}
        onChange={handleChange}
        onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
      />
      {showSuggestions && suggestions.length > 0 && (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-md border border-slate-700 bg-[#1E293B] shadow-xl">
          {suggestions.map((s) => (
            <button
              key={s.token}
              type="button"
              onMouseDown={() => applySuggestion(s.token)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-700"
            >
              <span className="font-mono text-sky-400">{s.token}</span>
              <span className="text-slate-500">{s.preview}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ConfigDrawer() {
  const node = useSelectedNode();
  const isOpen = useWorkflowStore((s) => s.isConfigDrawerOpen);
  const toggleConfigDrawer = useWorkflowStore((s) => s.toggleConfigDrawer);
  const updateNodeConfig = useWorkflowStore((s) => s.updateNodeConfig);
  const updateNodeLabel = useWorkflowStore((s) => s.updateNodeLabel);

  const [isDryRunning, setIsDryRunning] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<string | null>(null);

  if (!isOpen || !node) return null;

  const config = node.data.config ?? {};
  const headers: Array<[string, string]> = Object.entries(
    config.headers ?? {}
  );

  const setConfigField = (key: string, value: unknown) =>
    updateNodeConfig(node.id, { [key]: value });

  const setHeader = (index: number, key: string, value: string) => {
    const next = [...headers];
    next[index] = [key, value];
    setConfigField("headers", Object.fromEntries(next));
  };

  const addHeader = () =>
    setConfigField("headers", Object.fromEntries([...headers, ["", ""]]));

  const removeHeader = (index: number) => {
    const next = headers.filter((_, i) => i !== index);
    setConfigField("headers", Object.fromEntries(next));
  };

  const runDryRun = async () => {
    setIsDryRunning(true);
    setDryRunResult(null);
    try {
      const res = await fetch(`/api/nodes/${node.id}/dry-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config }),
      });
      const json = await res.json();
      setDryRunResult(JSON.stringify(json, null, 2));
    } catch (err) {
      setDryRunResult(
        `Dry-run failed: ${err instanceof Error ? err.message : "Unknown error"}`
      );
    } finally {
      setIsDryRunning(false);
    }
  };

  return (
    <aside className="flex h-full w-96 flex-col border-l border-slate-800 bg-[#0F172A]">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <input
          className="bg-transparent text-sm font-semibold text-slate-100 outline-none"
          value={node.data.label}
          onChange={(e) => updateNodeLabel(node.id, e.target.value)}
        />
        <button
          onClick={() => toggleConfigDrawer(false)}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {node.data.nodeType === "HTTP_REQUEST" && (
          <>
            <LabeledField label="Method">
              <select
                className={inputClass}
                value={config.method ?? "GET"}
                onChange={(e) => setConfigField("method", e.target.value)}
              >
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </LabeledField>

            <LabeledField label="URL — type @ to insert a variable">
              <VariableAwareInput
                value={config.url ?? ""}
                onChange={(val) => setConfigField("url", val)}
                placeholder="https://api.example.com/v1/resource"
              />
            </LabeledField>

            <LabeledField label="Headers">
              <div className="flex flex-col gap-2">
                {headers.map(([key, value], i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      className={inputClass}
                      placeholder="Header name"
                      value={key}
                      onChange={(e) => setHeader(i, e.target.value, value)}
                    />
                    <input
                      className={inputClass}
                      placeholder="Value"
                      value={value}
                      onChange={(e) => setHeader(i, key, e.target.value)}
                    />
                    <button
                      onClick={() => removeHeader(i)}
                      className="shrink-0 rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <button
                  onClick={addHeader}
                  className="flex items-center gap-1.5 self-start rounded-md border border-dashed border-slate-700 px-3 py-1.5 text-xs text-slate-400 hover:border-sky-500 hover:text-sky-400"
                >
                  <Plus className="h-3.5 w-3.5" /> Add header
                </button>
              </div>
            </LabeledField>

            <LabeledField label="Body (JSON) — type @ to insert a variable">
              <textarea
                className={`${inputClass} h-28 font-mono text-xs`}
                value={
                  typeof config.body === "string"
                    ? config.body
                    : JSON.stringify(config.body ?? {}, null, 2)
                }
                onChange={(e) => setConfigField("body", e.target.value)}
              />
            </LabeledField>
          </>
        )}

        {node.data.nodeType === "CODE" && (
          <LabeledField label="Script — must export function run(input)">
            <textarea
              className={`${inputClass} h-56 font-mono text-xs`}
              value={
                config.source ??
                "function run(input) {\n  return input;\n}"
              }
              onChange={(e) => setConfigField("source", e.target.value)}
            />
          </LabeledField>
        )}

        {node.data.nodeType === "LOGIC_CONDITION" && (
          <LabeledField label="Expression — type @ to insert a variable">
            <VariableAwareInput
              value={config.expression ?? ""}
              onChange={(val) => setConfigField("expression", val)}
              placeholder='{{nodes.http1.data.status}} == 200'
            />
          </LabeledField>
        )}

        {node.data.nodeType === "DELAY" && (
          <LabeledField label="Duration (ms)">
            <input
              type="number"
              className={inputClass}
              value={config.durationMs ?? 1000}
              onChange={(e) =>
                setConfigField("durationMs", Number(e.target.value))
              }
            />
          </LabeledField>
        )}

        {node.data.nodeType === "SUB_WORKFLOW" && (
          <>
            <LabeledField label="Target Workflow ID">
              <input
                className={inputClass}
                value={config.targetWorkflowId ?? ""}
                onChange={(e) => setConfigField("targetWorkflowId", e.target.value)}
                placeholder="wf_a1b2c3…"
              />
            </LabeledField>
            <LabeledField label="Execution mode">
              <select
                className={inputClass}
                value={config.waitForCompletion === false ? "async" : "sync"}
                onChange={(e) =>
                  setConfigField("waitForCompletion", e.target.value === "sync")
                }
              >
                <option value="sync">Wait for completion</option>
                <option value="async">Fire and forget</option>
              </select>
            </LabeledField>
          </>
        )}

        {node.data.nodeType === "JSON_TRANSFORMER" && (
          <LabeledField label="Output mapping (JSON) — type @ to insert a variable">
            <textarea
              className={`${inputClass} h-40 font-mono text-xs`}
              value={
                typeof config.mapping === "string"
                  ? config.mapping
                  : JSON.stringify(config.mapping ?? {}, null, 2)
              }
              onChange={(e) => setConfigField("mapping", e.target.value)}
            />
          </LabeledField>
        )}

        <button
          onClick={runDryRun}
          disabled={isDryRunning}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-sky-500 px-4 py-2.5 text-sm font-medium text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-60"
        >
          {isDryRunning ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <PlayCircle className="h-4 w-4" />
          )}
          Dry Run This Node
        </button>

        {dryRunResult && (
          <pre className="mt-3 max-h-48 overflow-auto rounded-md border border-slate-800 bg-black/40 p-3 text-[11px] text-emerald-300">
            {dryRunResult}
          </pre>
        )}
      </div>
    </aside>
  );
}
