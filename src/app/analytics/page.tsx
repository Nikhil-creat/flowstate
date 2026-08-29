"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Activity, Clock, TrendingUp, AlertTriangle, Loader2 } from "lucide-react";

interface DailyExecutionStat {
  date: string; // "2026-08-24"
  success: number;
  failed: number;
  partialSuccess: number;
}

interface NodeLatencyStat {
  nodeLabel: string;
  avgLatencyMs: number;
  p95LatencyMs: number;
  failureRate: number; // 0-1
}

interface AnalyticsSummary {
  totalExecutions: number;
  successRate: number; // 0-1
  avgDurationMs: number;
  dailyStats: DailyExecutionStat[];
  nodeLatency: NodeLatencyStat[];
}

async function fetchAnalytics(workflowId: string): Promise<AnalyticsSummary> {
  const res = await fetch(`/api/workflows/${workflowId}/analytics`);
  if (!res.ok) throw new Error("Failed to load analytics");
  return res.json();
}

function StatCard({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#1E293B] p-4">
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: `${accent}22` }}
      >
        <Icon className="h-5 w-5" style={{ color: accent }} />
      </div>
      <div>
        <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
        <p className="text-lg font-semibold text-slate-100">{value}</p>
      </div>
    </div>
  );
}

export default function AnalyticsPage() {
  const workflowId =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("workflowId") ??
        "demo-workflow"
      : "demo-workflow";

  const { data, isLoading, isError } = useQuery({
    queryKey: ["analytics", workflowId],
    queryFn: () => fetchAnalytics(workflowId),
  });

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0F172A] text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading analytics…
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0F172A] text-red-400">
        Couldn&apos;t load analytics for this workflow.
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0F172A] px-8 py-8 text-slate-100">
      <div className="mx-auto max-w-6xl">
        <h1 className="text-xl font-semibold text-slate-100">
          Execution Analytics
        </h1>
        <p className="mb-6 text-sm text-slate-500">
          Workflow <span className="font-mono text-sky-400">{workflowId}</span>
        </p>

        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-4">
          <StatCard
            icon={Activity}
            label="Total Executions"
            value={data.totalExecutions.toLocaleString()}
            accent="#38BDF8"
          />
          <StatCard
            icon={TrendingUp}
            label="Success Rate"
            value={`${(data.successRate * 100).toFixed(1)}%`}
            accent="#10B981"
          />
          <StatCard
            icon={Clock}
            label="Avg Duration"
            value={`${(data.avgDurationMs / 1000).toFixed(2)}s`}
            accent="#38BDF8"
          />
          <StatCard
            icon={AlertTriangle}
            label="Riskiest Node"
            value={
              [...data.nodeLatency].sort(
                (a, b) => b.failureRate - a.failureRate
              )[0]?.nodeLabel ?? "—"
            }
            accent="#EF4444"
          />
        </div>

        <div className="mb-8 rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h2 className="mb-4 text-sm font-semibold text-slate-200">
            Executions Over Time
          </h2>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data.dailyStats}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0F172A",
                  border: "1px solid #334155",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone"
                dataKey="success"
                name="Success"
                stroke="#10B981"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="failed"
                name="Failed"
                stroke="#EF4444"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="partialSuccess"
                name="Partial"
                stroke="#F59E0B"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-5">
          <h2 className="mb-4 text-sm font-semibold text-slate-200">
            Per-Node Latency (p95)
          </h2>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={data.nodeLatency} layout="vertical">
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis type="number" stroke="#64748B" fontSize={11} />
              <YAxis
                type="category"
                dataKey="nodeLabel"
                stroke="#64748B"
                fontSize={11}
                width={140}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0F172A",
                  border: "1px solid #334155",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Bar dataKey="avgLatencyMs" name="Avg (ms)" fill="#38BDF8" radius={[0, 4, 4, 0]} />
              <Bar dataKey="p95LatencyMs" name="p95 (ms)" fill="#0EA5E9" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
