"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ChevronDown,
  CircleCheck,
  Coins,
  Cog,
  Cpu,
  Crown,
  Network,
  RefreshCw,
  Sparkles,
  Timer,
  Workflow,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  AGENT_FLEET,
  MODEL_TIERS,
  agentDisplayName,
  agentTier,
  sanitize,
  type FleetAgent,
  type ModelTier,
} from "@/lib/branding";
import {
  AgentCrew,
  AreaChart,
  BarChart,
  Donut,
  EmptyState,
  GlassCard,
  HBarList,
  Legend,
  ModelBadge,
  SectionHeader,
  Skeleton,
  StatCard,
  StatusPill,
  CHART_COLORS,
  type AgentState,
  type Tone,
} from "@/components/ui/glass";

/* ------------------------------------------------------------------ */
/* Data contracts                                                      */
/* ------------------------------------------------------------------ */

interface ToolExecution {
  step: number;
  tool_name: string;
  guard_verdict: string;
  result_preview: string;
}

interface HarnessLog {
  run_id: string;
  agent_name: string;
  workflow_stage: string;
  model_id: string;
  harness_engine: string;
  input_summary: string;
  tool_executions: ToolExecution[];
  reasoning_steps: string[];
  output_summary: string;
  prompt_tokens: number;
  completion_tokens: number;
  latency_ms: number;
  status: string;
  created_at: string;
}

interface SystemStatus {
  kpis?: {
    harness_agent_runs?: number;
    products_live_in_bancs?: number;
    channels_integrated?: number;
    policies_in_force?: number;
  };
}

/* ------------------------------------------------------------------ */
/* Local helpers                                                       */
/* ------------------------------------------------------------------ */

const TIERS: ModelTier[] = ["critical", "standard", "fast", "open"];
const REFRESH_MS = 15_000;

/** Agents that are no longer part of the product surface. */
const HIDDEN_AGENT = /sentinel|perimeter/i;

/** sanitize() plus platform-specific wording clean-up for display. */
function clean(text: unknown): string {
  return sanitize(text)
    .replace(/layer[-\s_]*\d+[\s_]*/gi, "")
    .replace(/vault[\s_]*/gi, "")
    .replace(/monotonic[\s_]*/gi, "")
    .replace(/tool[\s_]*guard/gi, "policy check")
    .replace(/guard/gi, "policy")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function prettify(raw: string): string {
  const s = clean(raw).replace(/[_-]+/g, " ").trim().toLowerCase();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "—";
}

function shortName(name: string): string {
  return name.replace(/ Agent$/, "").replace("Regulatory ", "").replace("Validation", "").trim();
}

function fmtCompact(v: number): string {
  const n = Math.max(0, v);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}K`;
  return Math.round(n).toLocaleString("en-IN");
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function isSuccess(status: string) {
  return (status || "").toUpperCase().startsWith("COMPLETED");
}

function statusPill(status: string): { tone: Tone; label: string } {
  const s = (status || "").toUpperCase();
  if (s === "COMPLETED") return { tone: "emerald", label: "Completed" };
  if (s === "COMPLETED_WITH_FALLBACK") return { tone: "amber", label: "Completed · failover" };
  if (s.includes("FAIL") || s.includes("ERROR")) return { tone: "rose", label: prettify(s) };
  if (s.includes("RUN") || s.includes("PENDING")) return { tone: "indigo", label: prettify(s) };
  return { tone: "slate", label: prettify(s) };
}

function verdictPill(verdict: string): { tone: Tone; label: string } {
  const v = (verdict || "").toUpperCase();
  if (v === "ALLOWED" || v === "ALLOW" || v === "PASS") return { tone: "emerald", label: "Allowed" };
  if (v.includes("DENY") || v.includes("DENIED") || v.includes("BLOCK")) return { tone: "rose", label: "Denied" };
  if (v.includes("UNKNOWN")) return { tone: "amber", label: "Unknown tool" };
  return { tone: "slate", label: prettify(v) };
}

/** Which tool agent a tool call belongs to (tool agents execute inside LLM agent tool calls). */
function toolAgentFor(toolName: string): string | null {
  const t = (toolName || "").toLowerCase();
  if (/actuar|premium|quote|pric|benefit|illustrat/.test(t)) return "Actuarial_Pricing_Agent";
  if (/bind|issue|policy_record|proposal/.test(t)) return "Policy_Binding_Agent";
  if (/compil|rule|bancs_config|product_config/.test(t)) return "BaNCS_Rule_Compiler";
  if (/uat|regress|validat|verify|test|statutory|gst/.test(t)) return "PreUAT_Validation_Agent";
  return null;
}

function fleetKeyFor(agentName: string): string | null {
  const display = agentDisplayName(agentName);
  const hit = AGENT_FLEET.find((a) => a.key === agentName || a.name === display);
  return hit ? hit.key : null;
}

function TierIcon({
  tier,
  className,
  style,
}: {
  tier?: ModelTier;
  className?: string;
  style?: React.CSSProperties;
}) {
  if (!tier) return <Cog className={className} style={style} />;
  if (tier === "critical") return <Crown className={className} style={style} />;
  if (tier === "fast") return <Zap className={className} style={style} />;
  return <Sparkles className={className} style={style} />;
}

const LANES: Array<{ id: FleetAgent["workspace"]; label: string }> = [
  { id: "studio", label: "Product Studio" },
  { id: "sandbox", label: "Pricing & Underwriting" },
  { id: "channels", label: "Distribution" },
  { id: "adapter", label: "Channel Adapter" },
  { id: "launcher", label: "Launch" },
];

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function AgentOpsTab({ onNavigate }: { onNavigate: (tab: string, target?: string) => void }) {
  const [logs, setLogs] = useState<HarnessLog[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);

  const load = useCallback(() => {
    return Promise.allSettled([
      apiFetch<HarnessLog[]>("/api/harness/logs"),
      apiFetch<SystemStatus>("/api/system/status"),
    ]).then(([l, s]) => {
      if (l.status === "fulfilled") setLogs(Array.isArray(l.value) ? l.value : []);
      if (s.status === "fulfilled") setStatus(s.value);
      if (l.status === "rejected") {
        const reason = l.reason as Error | undefined;
        setError(clean(reason?.message || "Telemetry unavailable"));
      } else {
        setError(null);
        setSyncedAt(new Date().toISOString());
      }
      setLoaded(true);
      setBusy(false);
    });
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      load();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const refresh = () => {
    setBusy(true);
    load();
  };

  /* --------------------------- Derived data --------------------------- */

  const runs = useMemo(
    () =>
      logs
        .filter((r) => r && !HIDDEN_AGENT.test(r.agent_name || ""))
        .map((r) => ({
          ...r,
          tool_executions: Array.isArray(r.tool_executions) ? r.tool_executions : [],
          reasoning_steps: Array.isArray(r.reasoning_steps) ? r.reasoning_steps : [],
          prompt_tokens: Number(r.prompt_tokens) || 0,
          completion_tokens: Number(r.completion_tokens) || 0,
          latency_ms: Number(r.latency_ms) || 0,
        })),
    [logs]
  );

  const chrono = useMemo(
    () => [...runs].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
    [runs]
  );

  const metrics = useMemo(() => {
    const n = runs.length;
    const tokens = runs.reduce((a, r) => a + r.prompt_tokens + r.completion_tokens, 0);
    const avgLatency = n ? runs.reduce((a, r) => a + r.latency_ms, 0) / n / 1000 : 0;
    const ok = runs.filter((r) => isSuccess(r.status)).length;
    const failover = runs.filter((r) => (r.status || "").toUpperCase() === "COMPLETED_WITH_FALLBACK").length;
    const toolCalls = runs.reduce((a, r) => a + r.tool_executions.length, 0);
    return { n, tokens, avgLatency, success: n ? (ok / n) * 100 : 0, failover, toolCalls };
  }, [runs]);

  const fleetStats = useMemo(() => {
    const m: Record<string, { runs: number; toolCalls: number; lastStatus?: string }> = {};
    for (const a of AGENT_FLEET) m[a.key] = { runs: 0, toolCalls: 0 };
    for (const r of chrono) {
      const key = fleetKeyFor(r.agent_name);
      if (key) {
        m[key].runs += 1;
        m[key].toolCalls += r.tool_executions.length;
        m[key].lastStatus = r.status;
      }
      for (const t of r.tool_executions) {
        const tk = toolAgentFor(t.tool_name);
        if (tk && m[tk]) {
          m[tk].toolCalls += 1;
          m[tk].lastStatus = t.guard_verdict;
        }
      }
    }
    return m;
  }, [chrono]);

  const tierStats = useMemo(() => {
    const m: Record<ModelTier, { runs: number; tokens: number }> = {
      critical: { runs: 0, tokens: 0 },
      standard: { runs: 0, tokens: 0 },
      fast: { runs: 0, tokens: 0 },
      open: { runs: 0, tokens: 0 },
    };
    for (const r of runs) {
      const t = agentTier(r.agent_name).tier;
      m[t].runs += 1;
      m[t].tokens += r.prompt_tokens + r.completion_tokens;
    }
    return m;
  }, [runs]);

  const perAgent = useMemo(() => {
    const order: string[] = AGENT_FLEET.filter((a) => a.kind === "llm").map((a) => a.name);
    const counts = new Map<string, { runs: number; agentName: string }>();
    for (const a of AGENT_FLEET.filter((x) => x.kind === "llm")) counts.set(a.name, { runs: 0, agentName: a.key });
    for (const r of runs) {
      const name = agentDisplayName(r.agent_name);
      const cur = counts.get(name) ?? { runs: 0, agentName: r.agent_name };
      if (!counts.has(name)) order.push(name);
      counts.set(name, { runs: cur.runs + 1, agentName: cur.agentName });
    }
    return order.map((name) => {
      const c = counts.get(name)!;
      return { name, runs: c.runs, color: agentTier(c.agentName).color };
    });
  }, [runs]);

  const toolMix = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of runs) for (const t of r.tool_executions) m.set(t.tool_name, (m.get(t.tool_name) ?? 0) + 1);
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, value], i) => ({ label: prettify(name), value, color: CHART_COLORS[i % CHART_COLORS.length] }));
  }, [runs]);

  const latencySeries = useMemo(() => chrono.slice(-24), [chrono]);

  const kpis = status?.kpis ?? {};
  const totalRuns = Math.max(Number(kpis.harness_agent_runs ?? 0), runs.length);

  const crew = AGENT_FLEET.map((a) => {
    const st = fleetStats[a.key];
    let state: AgentState = "idle";
    if (busy) state = "running";
    else if (error && !runs.length) state = "error";
    else if (st && (st.runs > 0 || st.toolCalls > 0)) state = "done";
    return { key: a.key, name: shortName(a.name), role: a.role, tier: a.tier, state };
  });
  const activeAgents = AGENT_FLEET.filter((a) => {
    const st = fleetStats[a.key];
    return st && (st.runs > 0 || st.toolCalls > 0);
  }).length;

  /* ------------------------------ Render ------------------------------ */

  return (
    <div className="space-y-5 animate-fade-up">
      <SectionHeader
        icon={Network}
        eyebrow="Agent Control Tower"
        title="Autonomous agent operations"
        actions={
          <>
            {error ? (
              <StatusPill tone="rose" className="max-w-[260px] truncate">
                <span title={error}>Sync failed</span>
              </StatusPill>
            ) : syncedAt ? (
              <StatusPill tone="emerald" pulse>
                Live · {fmtTime(syncedAt)}
              </StatusPill>
            ) : null}
            <button className="btn-ghost" onClick={refresh} disabled={busy} title="Refresh telemetry">
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </>
        }
      />

      {/* Agent fleet strip */}
      <GlassCard className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="label-caps">Agent fleet</div>
          <div className="flex items-center gap-2">
            <StatusPill tone="indigo">
              {activeAgents}/{AGENT_FLEET.length} active
            </StatusPill>
            <StatusPill tone="slate">{metrics.toolCalls} tool calls</StatusPill>
          </div>
        </div>
        <AgentCrew agents={crew} />
      </GlassCard>

      {/* KPI row */}
      {!loaded ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[118px]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Agent runs"
            value={totalRuns}
            icon={Activity}
            tone="indigo"
            sublabel={`${runs.length} in window`}
          />
          <StatCard
            label="Tokens processed"
            value={metrics.tokens}
            format={fmtCompact}
            icon={Coins}
            tone="violet"
            spark={chrono.map((r) => r.prompt_tokens + r.completion_tokens)}
          />
          <StatCard
            label="Avg latency"
            value={metrics.avgLatency}
            format={(v) => `${v.toFixed(2)}s`}
            icon={Timer}
            tone="cyan"
            spark={chrono.map((r) => r.latency_ms / 1000)}
          />
          <StatCard
            label="Success rate"
            value={metrics.success}
            format={(v) => `${v.toFixed(1)}%`}
            icon={CircleCheck}
            tone="emerald"
            sublabel={metrics.failover ? `${metrics.failover} via failover` : "No failover"}
          />
        </div>
      )}

      {/* Orchestration hero */}
      <div className="surface-brand p-5 md:p-6">
        <svg
          className="pointer-events-none absolute -left-16 -bottom-24 opacity-30"
          width="360"
          height="360"
          viewBox="0 0 360 360"
          aria-hidden
        >
          {[60, 100, 140, 180].map((r) => (
            <circle key={r} cx="180" cy="180" r={r} fill="none" stroke="white" strokeOpacity={0.35} strokeDasharray="3 7" />
          ))}
        </svg>

        <div className="relative z-[1] flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl frost flex items-center justify-center">
              <Workflow className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/70">
                Orchestration graph
              </div>
              <div className="text-lg font-semibold tracking-tight text-white">Filing → bound policy</div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { l: "Products live", v: kpis.products_live_in_bancs },
              { l: "Channels live", v: kpis.channels_integrated },
              { l: "Policies in force", v: kpis.policies_in_force },
              { l: "Agent runs", v: kpis.harness_agent_runs },
            ].map((k) => (
              <div key={k.l} className="frost px-3.5 py-2 min-w-[112px]">
                <div className="text-[10px] font-medium text-white/70">{k.l}</div>
                <div className="text-lg font-semibold tabular-nums text-white">
                  {status ? Number(k.v ?? 0).toLocaleString("en-IN") : "—"}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-[1] overflow-x-auto pb-1">
          <div className="flex items-stretch min-w-[1480px] gap-0">
            {LANES.map((lane, li) => {
              const agents = AGENT_FLEET.filter((a) => a.workspace === lane.id);
              return (
                <React.Fragment key={lane.id}>
                  <div className="flex flex-col" style={{ flex: agents.length }}>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/65 mb-2 pl-1">
                      {lane.label}
                    </div>
                    <div className="flex items-center">
                      {agents.map((a, ai) => (
                        <React.Fragment key={a.key}>
                          <FleetNode
                            agent={a}
                            runs={fleetStats[a.key]?.runs ?? 0}
                            toolCalls={fleetStats[a.key]?.toolCalls ?? 0}
                            busy={busy}
                            onClick={() => onNavigate(a.workspace)}
                          />
                          {ai < agents.length - 1 && <Connector active={!busy} />}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                  {li < LANES.length - 1 && (
                    <div className="flex flex-col">
                      <div className="h-[22px]" />
                      <div className="flex-1 flex items-center">
                        <Connector active={!busy} wide />
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Analytics */}
      {!loaded ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[280px]" />
          ))}
        </div>
      ) : runs.length === 0 ? (
        <GlassCard className="p-2">
          <EmptyState icon={Cpu} title="No agent runs yet" hint="Dispatch an agent from any workspace." />
        </GlassCard>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Tier mix */}
            <GlassCard className="p-5">
              <div className="label-caps mb-4">Runs by model tier</div>
              <div className="flex items-center gap-5">
                <Donut
                  segments={TIERS.map((t) => ({
                    label: MODEL_TIERS[t].label,
                    value: tierStats[t].runs,
                    color: MODEL_TIERS[t].color,
                  }))}
                  size={140}
                  thickness={16}
                  centerValue={runs.length}
                  centerLabel="runs"
                />
                <div className="flex-1 min-w-0">
                  <Legend
                    items={TIERS.map((t) => ({
                      label: MODEL_TIERS[t].label,
                      color: MODEL_TIERS[t].color,
                      value: tierStats[t].runs,
                    }))}
                  />
                </div>
              </div>
            </GlassCard>

            {/* Runs per agent */}
            <GlassCard className="p-5">
              <div className="label-caps mb-3">Runs per agent</div>
              <BarChart
                height={200}
                showLegend={false}
                formatY={(v) => Math.round(v).toString()}
                data={perAgent.map((a) => ({
                  label: shortName(a.name).split(" ").slice(0, 2).join(" "),
                  values: [{ name: "Runs", value: a.runs, color: a.color }],
                }))}
              />
            </GlassCard>

            {/* Model routing */}
            <GlassCard className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="label-caps">Model routing</div>
                <StatusPill tone="indigo">3 tiers</StatusPill>
              </div>
              <div className="space-y-2.5">
                {TIERS.map((t) => {
                  const info = MODEL_TIERS[t];
                  const share = runs.length ? (tierStats[t].runs / runs.length) * 100 : 0;
                  const agents = AGENT_FLEET.filter((a) => a.tier === t);
                  return (
                    <div key={t} className="glass-inset p-3">
                      <div className="flex items-center justify-between gap-2">
                        <ModelBadge tier={t} size="sm" />
                        <div className="text-right">
                          <span className="text-sm font-semibold text-ink tabular-nums">{tierStats[t].runs}</span>
                          <span className="text-[10.5px] text-ink-400 ml-1">runs</span>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 rounded-full bg-white overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-700"
                          style={{ width: `${Math.max(share > 0 ? 3 : 0, share)}%`, background: info.color }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-ink-400">
                        <span className="truncate" title={agents.map((a) => a.name).join(", ")}>
                          {agents.length ? agents.map((a) => shortName(a.name)).join(" · ") : info.description}
                        </span>
                        <span className="tabular-nums shrink-0 ml-2">{fmtCompact(tierStats[t].tokens)} tok</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </GlassCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <GlassCard className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-3">
                <div className="label-caps">Latency · last {latencySeries.length} runs</div>
                <StatusPill tone="cyan">avg {metrics.avgLatency.toFixed(2)}s</StatusPill>
              </div>
              {latencySeries.length > 1 ? (
                <AreaChart
                  height={220}
                  showLegend={false}
                  labels={latencySeries.map((r) => r.created_at)}
                  formatX={fmtTime}
                  formatY={(v) => `${v.toFixed(1)}s`}
                  series={[
                    { name: "Latency", color: CHART_COLORS[0], data: latencySeries.map((r) => r.latency_ms / 1000) },
                  ]}
                />
              ) : (
                <EmptyState icon={Timer} title="Not enough runs" />
              )}
            </GlassCard>

            <GlassCard className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="label-caps">Tool calls</div>
                <StatusPill tone="slate">{metrics.toolCalls}</StatusPill>
              </div>
              {toolMix.length ? (
                <HBarList items={toolMix} />
              ) : (
                <EmptyState icon={Wrench} title="No tool calls" />
              )}
            </GlassCard>
          </div>
        </>
      )}

      {/* Run ledger */}
      <GlassCard className="p-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div className="label-caps">Run ledger</div>
          <StatusPill tone="slate">{runs.length} runs</StatusPill>
        </div>
        {!loaded ? (
          <div className="px-5 pb-5 space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : runs.length === 0 ? (
          <EmptyState icon={Activity} title="No runs recorded" />
        ) : (
          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="table-glass">
              <thead>
                <tr>
                  <th className="w-6" />
                  <th>Time</th>
                  <th>Agent</th>
                  <th>Model</th>
                  <th>Stage</th>
                  <th className="text-right">Tool calls</th>
                  <th className="text-right">Tokens</th>
                  <th className="text-right">Latency</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  const open = openRun === r.run_id;
                  const pill = statusPill(r.status);
                  return (
                    <React.Fragment key={r.run_id}>
                      <tr
                        className={`cursor-pointer ${open ? "!bg-brand-50/70" : ""}`}
                        onClick={() => setOpenRun(open ? null : r.run_id)}
                      >
                        <td>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-ink-400 transition-transform ${open ? "" : "-rotate-90"}`}
                          />
                        </td>
                        <td className="whitespace-nowrap tabular-nums text-ink-500">{fmtDateTime(r.created_at)}</td>
                        <td className="whitespace-nowrap font-semibold text-ink">{agentDisplayName(r.agent_name)}</td>
                        <td>
                          <ModelBadge agentName={r.agent_name} size="xs" />
                        </td>
                        <td className="max-w-[220px] truncate" title={clean(r.workflow_stage)}>
                          {prettify(r.workflow_stage)}
                        </td>
                        <td className="text-right tabular-nums">{r.tool_executions.length}</td>
                        <td className="text-right tabular-nums">
                          {fmtCompact(r.prompt_tokens + r.completion_tokens)}
                        </td>
                        <td className="text-right tabular-nums">{(r.latency_ms / 1000).toFixed(2)}s</td>
                        <td>
                          <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
                        </td>
                      </tr>
                      {open && (
                        <tr className="hover:!bg-transparent">
                          <td colSpan={9} className="!p-0 !bg-lilac-50">
                            <RunDetail run={r} onClose={() => setOpenRun(null)} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sub-components                                                      */
/* ------------------------------------------------------------------ */

function FleetNode({
  agent,
  runs,
  toolCalls,
  busy,
  onClick,
}: {
  agent: FleetAgent;
  runs: number;
  toolCalls: number;
  busy: boolean;
  onClick: () => void;
}) {
  const active = runs > 0 || toolCalls > 0;
  const tierLabel = agent.tier ? MODEL_TIERS[agent.tier].label : "Tool agent";
  return (
    <button
      onClick={onClick}
      title={`${agent.name} · ${agent.role}`}
      className={`frost group flex-1 min-w-[124px] text-left px-3 py-3 transition hover:bg-white/25 hover:-translate-y-0.5 cursor-pointer ${
        active ? "" : "opacity-80"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div
          className={`h-8 w-8 rounded-xl flex items-center justify-center ${
            agent.tier === "critical" ? "bg-ink" : "bg-white/90"
          } ${busy ? "animate-pulse-soft" : ""}`}
        >
          <TierIcon tier={agent.tier} className={`w-4 h-4 ${agent.tier === "critical" ? "text-white" : "text-brand"}`} />
        </div>
        <span
          className={`h-2 w-2 rounded-full ${active ? "bg-[#2EE5AE]" : "bg-white/45"} ${busy ? "animate-pulse" : ""}`}
        />
      </div>
      <div className="mt-2.5 text-[12px] font-semibold leading-tight text-white">{shortName(agent.name)}</div>
      <div className="mt-0.5 text-[10px] text-white/70 truncate">{tierLabel}</div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="text-base font-semibold tabular-nums text-white">
          {agent.kind === "llm" ? runs : toolCalls}
        </span>
        <span className="text-[10px] text-white/70">{agent.kind === "llm" ? "runs" : "tool calls"}</span>
      </div>
    </button>
  );
}

function Connector({ active, wide = false }: { active: boolean; wide?: boolean }) {
  const w = wide ? 40 : 26;
  return (
    <svg width={w} height="12" viewBox={`0 0 ${w} 12`} className="shrink-0" aria-hidden>
      <line
        x1="2"
        y1="6"
        x2={w - 6}
        y2="6"
        stroke="white"
        strokeOpacity={0.75}
        strokeWidth="2"
        strokeDasharray="4 4"
        strokeLinecap="round"
        className={active ? "animate-dash" : ""}
      />
      <path d={`M${w - 7},2 L${w - 2},6 L${w - 7},10`} fill="none" stroke="white" strokeOpacity={0.85} strokeWidth="1.8" />
    </svg>
  );
}

function RunDetail({ run, onClose }: { run: HarnessLog; onClose: () => void }) {
  const tier = agentTier(run.agent_name);
  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: tier.tier === "critical" ? tier.color : `${tier.color}1f` }}
          >
            <TierIcon
              tier={tier.tier}
              className="w-4 h-4"
              style={{ color: tier.tier === "critical" ? "#fff" : tier.color }}
            />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink truncate">{agentDisplayName(run.agent_name)}</div>
            <div className="text-[10.5px] text-ink-400 font-mono truncate">{clean(run.run_id)}</div>
          </div>
          <ModelBadge agentName={run.agent_name} size="xs" />
        </div>
        <div className="flex items-center gap-2">
          <StatusPill tone="slate">{run.prompt_tokens.toLocaleString("en-IN")} in</StatusPill>
          <StatusPill tone="slate">{run.completion_tokens.toLocaleString("en-IN")} out</StatusPill>
          <StatusPill tone="cyan">{(run.latency_ms / 1000).toFixed(2)}s</StatusPill>
          <button
            className="h-7 w-7 rounded-lg flex items-center justify-center text-ink-400 hover:text-ink hover:bg-white cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-ink/[0.06] p-4">
          <div className="label-caps mb-2">Input</div>
          <div className="text-[12px] text-ink-700 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
            {clean(run.input_summary) || "—"}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-ink/[0.06] p-4">
          <div className="label-caps mb-2">Output</div>
          <div className="text-[12px] text-ink-700 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
            {clean(run.output_summary) || "—"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-ink/[0.06] p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="label-caps">Reasoning</div>
            <span className="text-[10.5px] text-ink-400 tabular-nums">{run.reasoning_steps.length} steps</span>
          </div>
          {run.reasoning_steps.length ? (
            <ol className="space-y-2">
              {run.reasoning_steps.map((s, i) => (
                <li key={i} className="flex gap-2.5 text-[11.5px] text-ink-600">
                  <span className="h-5 w-5 shrink-0 rounded-full bg-brand-50 text-brand-700 text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {i + 1}
                  </span>
                  <span className="break-words min-w-0 pt-0.5">{clean(s)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="text-[11.5px] text-ink-400">—</div>
          )}
        </div>

        <div className="rounded-2xl bg-white border border-ink/[0.06] p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="label-caps">Tool executions</div>
            <span className="text-[10.5px] text-ink-400 tabular-nums">{run.tool_executions.length} calls</span>
          </div>
          {run.tool_executions.length ? (
            <div className="space-y-2">
              {run.tool_executions.map((t, i) => {
                const v = verdictPill(t.guard_verdict);
                return (
                  <div key={`${t.step}-${i}`} className="glass-inset p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[10px] font-semibold text-ink-400 tabular-nums">#{t.step}</span>
                        <Wrench className="w-3.5 h-3.5 text-brand shrink-0" />
                        <span className="text-[11.5px] font-mono font-semibold text-ink truncate">
                          {clean(t.tool_name)}
                        </span>
                      </div>
                      <StatusPill tone={v.tone}>{v.label}</StatusPill>
                    </div>
                    {t.result_preview && (
                      <div className="mt-1.5 text-[10.5px] font-mono text-ink-500 break-all line-clamp-3">
                        {clean(t.result_preview)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-[11.5px] text-ink-400">No tool calls</div>
          )}
        </div>
      </div>
    </div>
  );
}
