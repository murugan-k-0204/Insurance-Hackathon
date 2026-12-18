"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Bot,
  Building2,
  CalendarClock,
  ChevronRight,
  Cog,
  Cpu,
  Crown,
  Database,
  FileCheck2,
  FileCode2,
  Gauge,
  IndianRupee,
  Layers,
  LayoutGrid,
  Network,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { apiFetch, formatINR } from "@/lib/api";
import { AGENT_FLEET, sanitize, type FleetAgent } from "@/lib/branding";
import {
  AgentCrew,
  AnimatedNumber,
  BarChart,
  BRAND,
  CHART_COLORS,
  CompareBar,
  Donut,
  GlassCard,
  HBarList,
  LILAC,
  Legend,
  ModelBadge,
  RadialGauge,
  SectionHeader,
  Skeleton,
  StatCard,
  StatusPill,
  toneHex,
  type AgentState,
  type Tone,
} from "@/components/ui/glass";

interface MatrixCell {
  uin: string;
  product_name: string;
  category: string;
  channel_code: string;
  partner_name: string;
  channel_status: string;
  cell_ready: boolean;
  policies_bound: number;
}

interface SystemStatus {
  platform: string;
  infrastructure: {
    database: string;
    database_dsn: string;
    /** Backend runtime descriptor — never rendered directly. */
    ai_harness: string;
    /** Provider identifiers — never rendered. */
    vertex_ai_project: string;
    vertex_ai_location: string;
    vertex_ai_model: string;
    cyber_defense_posture: string;
  };
  kpis: {
    products_live_in_bancs: number;
    channels_integrated: number;
    channels_quarantined: number;
    policies_in_force: number;
    total_first_year_gwp_inr: number;
    total_sum_assured_inr: number;
    avg_uat_pass_rate_pct: number;
    uat_rework_cycles: number;
    cyber_intrusions_blocked: number;
    harness_agent_runs: number;
  };
  readiness_matrix: MatrixCell[];
}

interface EconomicsResult {
  matrix_deployments: number;
  legacy_delivery: {
    team_size: number;
    calendar_days: number;
    person_days: number;
    manual_brd_weeks: number;
    uat_rework_cycles: number;
    annual_it_spend_cr: number;
    annual_gwp_growth_pct: number;
  };
  agentic_bancs_velocity: {
    team_size: number;
    calendar_days: number;
    person_days: number;
    manual_brd_weeks: number;
    uat_rework_cycles: number;
    annual_it_spend_cr: number;
    annual_gwp_growth_pct: number;
  };
  executive_impact: {
    effort_automation_pct: number;
    it_cost_reduction_pct: number;
    annual_it_savings_cr: number;
    time_to_market_speedup_x: number;
    headline_pitch: string;
  };
}

/* ------------------------------------------------------------------ */
/* Local helpers                                                       */
/* ------------------------------------------------------------------ */

const fmtInt = (v: number) => Math.round(v).toLocaleString("en-IN");
const fmtCr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")} Cr`;

const LEGACY_HEX = "#C2CCDB";
const AGENTIC_HEX = BRAND;
const LIVE_HEX = "#00B884";
const HOLD_HEX = "#D97706";
const PENDING_HEX = "#DDE3EC";

const ON_HOLD = "QUARANTINED";

const WORKSPACES: Array<{ id: FleetAgent["workspace"]; label: string }> = [
  { id: "studio", label: "Zero-BRD Studio" },
  { id: "sandbox", label: "Policy & BI Lab" },
  { id: "channels", label: "Partner Hub" },
];

function ringTone(pct: number): Tone {
  if (pct >= 0.999) return "emerald";
  if (pct >= 0.6) return "indigo";
  if (pct > 0) return "amber";
  return "slate";
}

/** Compact SVG completion ring used on matrix rows / columns. */
function CompletionRing({
  pct,
  size = 40,
  stroke = 4,
  title,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  title?: string;
}) {
  const p = Math.max(0, Math.min(1, Number.isFinite(pct) ? pct : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = toneHex(ringTone(p));
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }} title={title}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={LILAC} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * p} ${c}`}
          style={{ transition: "stroke-dasharray 0.8s ease" }}
        />
      </svg>
      <span className="absolute text-[9.5px] font-semibold text-ink tabular-nums">{Math.round(p * 100)}%</span>
    </div>
  );
}

/** Slider row for the economics simulator. */
function SliderField({
  label,
  valueLabel,
  min,
  max,
  step = 1,
  value,
  onChange,
  icon: Icon,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
  icon: React.ElementType;
}) {
  const pct = ((value - min) / (max - min || 1)) * 100;
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-600">
          <Icon className="w-3.5 h-3.5 text-brand" />
          {label}
        </span>
        <span className="text-[11px] font-semibold text-brand-700 px-2 py-0.5 rounded-lg bg-brand-50 border border-brand-100 tabular-nums">
          {valueLabel}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="range-glass"
        style={{
          background: `linear-gradient(90deg, #2952FF 0%, #34C6D8 ${pct}%, #EEF1F6 ${pct}%)`,
        }}
      />
      <div className="flex justify-between text-[9.5px] text-ink-400 mt-1 tabular-nums">
        <span>{min}</span>
        <span>{max}</span>
      </div>
    </div>
  );
}

/** Agent tile rendered on the brand hero card. */
function FleetTile({
  agent,
  state,
  onClick,
}: {
  agent: FleetAgent;
  state: AgentState;
  onClick: () => void;
}) {
  const AvatarIcon = agent.kind === "tool" ? Cog : agent.tier === "critical" ? Crown : agent.tier === "fast" ? Zap : Sparkles;
  const dot = state === "done" ? LIVE_HEX : state === "error" ? "#DC2626" : state === "running" ? "#FFFFFF" : "rgba(255,255,255,0.45)";
  return (
    <button
      onClick={onClick}
      title={`${agent.name} · ${agent.role}`}
      className="group w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/15 cursor-pointer"
    >
      <span className="relative h-8 w-8 shrink-0 rounded-lg bg-white/20 border border-white/25 flex items-center justify-center">
        <AvatarIcon className="w-4 h-4 text-white" />
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#2952FF] ${state === "running" ? "animate-pulse" : ""}`}
          style={{ background: dot }}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold text-white truncate">{agent.name}</span>
        <span className="block text-[10.5px] text-white/70 truncate">{agent.role}</span>
      </span>
      {agent.kind === "llm" && agent.tier ? (
        <ModelBadge tier={agent.tier} size="xs" className="shrink-0" />
      ) : (
        <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-white/30 bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white">
          <Cog className="w-3 h-3" /> Tool agent
        </span>
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function OverviewMatrixTab({
  status,
  onNavigate,
}: {
  status: SystemStatus | null;
  onNavigate: (tab: string, uinOrChannel?: string) => void;
}) {
  const [numProducts, setNumProducts] = useState(5);
  const [numChannels, setNumChannels] = useState(5);
  const [legacyTeam, setLegacyTeam] = useState(50);
  const [legacyDays, setLegacyDays] = useState(120);
  const [itBudgetCr, setItBudgetCr] = useState(100);
  const [econ, setEcon] = useState<EconomicsResult | null>(null);
  const [econRun, setEconRun] = useState<{ key: string; ok: boolean } | null>(null);

  const econKey = `${numProducts}|${numChannels}|${legacyTeam}|${legacyDays}|${itBudgetCr}`;

  useEffect(() => {
    let active = true;
    const key = `${numProducts}|${numChannels}|${legacyTeam}|${legacyDays}|${itBudgetCr}`;
    apiFetch<EconomicsResult>("/api/economics/simulate", {
      method: "POST",
      body: JSON.stringify({
        num_products: numProducts,
        num_channels: numChannels,
        legacy_team_size: legacyTeam,
        legacy_days_per_launch: legacyDays,
        baseline_it_budget_cr: itBudgetCr,
        baseline_annual_gwp_growth_pct: 20,
      }),
    })
      .then((res) => {
        if (!active) return;
        setEcon(res);
        setEconRun({ key, ok: true });
      })
      .catch(() => {
        if (active) setEconRun({ key, ok: false });
      });
    return () => {
      active = false;
    };
  }, [numProducts, numChannels, legacyTeam, legacyDays, itBudgetCr]);

  const simState: AgentState = !econRun || econRun.key !== econKey ? "running" : econRun.ok ? "done" : "error";

  if (!status) {
    return (
      <div className="space-y-5">
        <SectionHeader icon={LayoutGrid} eyebrow="Executive Command" title="Launch Command Center" />
        <Skeleton className="h-64 rounded-3xl" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-3xl" />
      </div>
    );
  }

  /* ----------------------------- Derived data ----------------------------- */
  const matrix = status.readiness_matrix ?? [];
  const kpis = status.kpis;
  const uniqueProducts = Array.from(new Map(matrix.map((c) => [c.uin, c])).values());
  const uniqueChannels = Array.from(new Map(matrix.map((c) => [c.channel_code, c])).values());
  const cellMap = new Map(matrix.map((c) => [`${c.uin}|${c.channel_code}`, c]));
  const totalChannels = uniqueChannels.length || 5;

  const readyCells = matrix.filter((c) => c.cell_ready).length;
  const holdCells = matrix.filter((c) => c.channel_status === ON_HOLD).length;
  const pendingCells = Math.max(0, matrix.length - readyCells - holdCells);
  const matrixReadyPct = matrix.length ? (readyCells / matrix.length) * 100 : 0;
  const maxBound = Math.max(1, ...matrix.map((c) => c.policies_bound || 0));
  const totalBound = matrix.reduce((a, c) => a + (c.policies_bound || 0), 0);

  const rowStats = uniqueProducts.map((p) => {
    const cells = matrix.filter((c) => c.uin === p.uin);
    return {
      uin: p.uin,
      ready: cells.filter((c) => c.cell_ready).length,
      bound: cells.reduce((a, c) => a + (c.policies_bound || 0), 0),
      total: cells.length,
    };
  });
  const rowByUin = new Map(rowStats.map((r) => [r.uin, r]));

  const colStats = uniqueChannels.map((ch) => {
    const cells = matrix.filter((c) => c.channel_code === ch.channel_code);
    return {
      code: ch.channel_code,
      partner: sanitize(ch.partner_name.split("/")[0]),
      status: ch.channel_status,
      ready: cells.filter((c) => c.cell_ready).length,
      bound: cells.reduce((a, c) => a + (c.policies_bound || 0), 0),
      total: cells.length,
    };
  });

  const onHold = kpis.channels_quarantined > 0;
  const channelBoundSpark = colStats.map((c) => c.bound);
  const dbLabel = sanitize((status.infrastructure.database ?? "").split(",")[0]) || "PostgreSQL";

  // Agent states derived from live platform data.
  const agentDone: Record<string, boolean> = {
    IRDAI_ZeroBRD_Architect: uniqueProducts.length > 0,
    BaNCS_Rule_Compiler: kpis.products_live_in_bancs > 0,
    PreUAT_Validation_Agent: kpis.avg_uat_pass_rate_pct > 0,
    Actuarial_Pricing_Agent: kpis.total_first_year_gwp_inr > 0,
    BaNCS_Chief_Underwriter: kpis.policies_in_force > 0,
    Partner_Channel_Integrator: kpis.channels_integrated > 0,
    Policy_Binding_Agent: kpis.policies_in_force > 0 || totalBound > 0,
  };
  const stateOf = (key: string): AgentState => (agentDone[key] ? "done" : "idle");
  const activeAgents = AGENT_FLEET.filter((a) => agentDone[a.key]).length;
  const llmAgents = AGENT_FLEET.filter((a) => a.kind === "llm").length;
  const toolAgents = AGENT_FLEET.length - llmAgents;

  const crew = AGENT_FLEET.map((a) => ({
    key: a.key,
    name: a.name,
    role: a.role,
    tier: a.kind === "llm" ? a.tier : undefined,
    state: stateOf(a.key),
  }));

  const legendBox = (hex: string) => (
    <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: hex }} />
  );

  return (
    <div className="space-y-5 animate-fade-up">
      {/* ------------------------------ Header ------------------------------ */}
      <SectionHeader
        icon={LayoutGrid}
        eyebrow="Executive Command"
        title="Launch Command Center"
        actions={
          <>
            <button onClick={() => onNavigate("channels")} className="btn-ghost">
              <Network className="w-4 h-4" /> Partner Hub
            </button>
            <button onClick={() => onNavigate("studio")} className="btn-dark" title="Upload a new IRDAI filing">
              <Crown className="w-4 h-4" /> Dispatch Zero-BRD Architect <ArrowUpRight className="w-4 h-4" />
            </button>
          </>
        }
      />

      {/* ------------------------- Agent fleet hero ------------------------- */}
      <section className="surface-brand p-5 md:p-6">
        <div className="relative z-[1] grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Summary */}
          <div className="xl:col-span-3 flex flex-col gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-8 w-8 rounded-xl bg-white/20 border border-white/25 flex items-center justify-center">
                  <Bot className="w-4 h-4 text-white" />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/80">Agent fleet</span>
              </div>
              <div className="mt-4 text-[11px] text-white/70">Agent runs</div>
              <div className="text-[40px] leading-none font-semibold tracking-tight text-white">
                <AnimatedNumber value={kpis.harness_agent_runs} format={fmtInt} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { l: "Agents", v: AGENT_FLEET.length },
                { l: "LLM", v: llmAgents },
                { l: "Tool", v: toolAgents },
              ].map((x) => (
                <div key={x.l} className="frost px-2 py-2 text-center">
                  <div className="text-base font-semibold text-white tabular-nums">{x.v}</div>
                  <div className="text-[9.5px] uppercase tracking-widest text-white/70">{x.l}</div>
                </div>
              ))}
            </div>
            <div className="frost px-3 py-2 flex items-center justify-between">
              <span className="text-[11px] text-white/80">Active</span>
              <span className="text-[12px] font-semibold text-white tabular-nums">
                {activeAgents} / {AGENT_FLEET.length}
              </span>
            </div>
          </div>

          {/* Agents grouped by workspace */}
          <div className="xl:col-span-6 grid grid-cols-1 md:grid-cols-3 xl:grid-cols-1 gap-3">
            {WORKSPACES.map((ws) => {
              const agents = AGENT_FLEET.filter((a) => a.workspace === ws.id);
              if (agents.length === 0) return null;
              return (
                <div key={ws.id} className="frost p-2">
                  <button
                    onClick={() => onNavigate(ws.id)}
                    className="w-full flex items-center justify-between px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/75 hover:text-white transition cursor-pointer"
                  >
                    <span>{ws.label}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <div className="space-y-0.5">
                    {agents.map((a) => (
                      <FleetTile key={a.key} agent={a} state={stateOf(a.key)} onClick={() => onNavigate(a.workspace)} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Readiness gauge */}
          <div className="xl:col-span-3 flex flex-col items-center justify-center gap-4">
            <RadialGauge
              dark
              value={matrixReadyPct}
              size={176}
              stroke={14}
              label="Matrix live"
              sublabel={`${readyCells} / ${matrix.length} pipes`}
              from="#FFFFFF"
              to="#B8F0F7"
              track="rgba(255,255,255,0.2)"
            />
            <div className="grid grid-cols-3 gap-2 w-full max-w-[260px]">
              {[
                { l: "Live", v: readyCells },
                { l: "Pending", v: pendingCells },
                { l: "On hold", v: holdCells },
              ].map((x) => (
                <div key={x.l} className="frost px-2 py-2 text-center">
                  <div className="text-base font-semibold text-white tabular-nums">{x.v}</div>
                  <div className="text-[9.5px] uppercase tracking-widest text-white/70 whitespace-nowrap">{x.l}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------- Launch crew strip -------------------------- */}
      <GlassCard className="p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-brand" />
            <span className="label-caps">Launch pipeline</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lilac-50 border border-ink/[0.06] px-2.5 py-0.5 text-[10.5px] font-medium text-ink-500">
              <Database className="w-3 h-3 text-brand" /> {dbLabel}
            </span>
            <StatusPill tone="emerald" pulse>
              Core DB online
            </StatusPill>
            <StatusPill tone="indigo">
              <Cpu className="w-3 h-3" /> Agentic Runtime
            </StatusPill>
          </div>
        </div>
        <AgentCrew agents={crew} />
      </GlassCard>

      {/* ------------------------------ KPI grid ------------------------------ */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <GlassCard
          hover
          className="col-span-2 md:col-span-1 md:row-span-2 p-5 flex flex-col items-center justify-center gap-3 text-center"
        >
          <div className="label-caps">Pre-UAT pass rate</div>
          <RadialGauge value={kpis.avg_uat_pass_rate_pct} size={140} stroke={12} from="#34C6D8" to="#00B884" label="pass" />
          <div className="grid grid-cols-2 gap-2 w-full">
            <div className="glass-inset px-2 py-2">
              <div className="text-base font-semibold text-ink tabular-nums">{kpis.uat_rework_cycles}</div>
              <div className="text-[9.5px] uppercase tracking-widest text-ink-400">Rework</div>
            </div>
            <div className="glass-inset px-2 py-2">
              <div className="text-base font-semibold text-ink-400 tabular-nums">3</div>
              <div className="text-[9.5px] uppercase tracking-widest text-ink-400">Legacy</div>
            </div>
          </div>
        </GlassCard>
        <StatCard
          label="BaNCS live products"
          value={kpis.products_live_in_bancs}
          icon={FileCheck2}
          tone="indigo"
          sublabel="0 manual BRDs"
          onClick={() => onNavigate("studio")}
        />
        <StatCard
          label="Partner channels"
          value={kpis.channels_integrated}
          format={(v) => `${Math.round(v)} / ${totalChannels}`}
          icon={Layers}
          tone={onHold ? "amber" : "violet"}
          sublabel={
            onHold ? (
              <span className="text-[#B45309] font-semibold">{kpis.channels_quarantined} on hold</span>
            ) : (
              "All adapters active"
            )
          }
          onClick={() => onNavigate("channels")}
        />
        <StatCard
          label="Policies in force"
          value={kpis.policies_in_force}
          format={fmtInt}
          icon={Building2}
          tone="cyan"
          sublabel="By channel"
          spark={channelBoundSpark}
        />
        <StatCard
          label="First-year GWP"
          value={kpis.total_first_year_gwp_inr}
          format={(v) => formatINR(v, true)}
          icon={IndianRupee}
          tone="emerald"
          sublabel="GST 16/2025-CTR"
        />
        <StatCard
          label="Total sum assured"
          value={kpis.total_sum_assured_inr}
          format={(v) => formatINR(v, true)}
          icon={ShieldCheck}
          tone="sky"
          sublabel="Risk cover"
        />
        <StatCard
          label="Agent runs"
          value={kpis.harness_agent_runs}
          format={fmtInt}
          icon={Bot}
          tone="violet"
          sublabel="Audited ledger"
        />
      </div>

      {/* ------------------------- Readiness heatmap ------------------------- */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <GlassCard className="xl:col-span-8 p-5 overflow-hidden">
          <SectionHeader
            icon={Activity}
            eyebrow="Readiness matrix"
            title={`${uniqueProducts.length} × ${uniqueChannels.length} production heatmap`}
            actions={
              <StatusPill tone={matrixReadyPct >= 99.9 ? "emerald" : "indigo"}>{Math.round(matrixReadyPct)}% live</StatusPill>
            }
            className="mb-5"
          />
          {matrix.length === 0 ? (
            <div className="glass-inset p-8 text-center text-xs text-ink-400">No matrix cells yet</div>
          ) : (
            <div className="overflow-x-auto -mx-1 px-1 pb-1">
              <div
                className="min-w-[760px] grid gap-2"
                style={{
                  gridTemplateColumns: `minmax(230px, 1.7fr) repeat(${uniqueChannels.length}, minmax(96px, 1fr)) 56px`,
                }}
              >
                {/* Header row */}
                <div className="label-caps self-end pb-1">Product · UIN</div>
                {colStats.map((ch) => (
                  <button
                    key={ch.code}
                    onClick={() => onNavigate("channels", ch.code)}
                    className="text-center self-end pb-1 group cursor-pointer"
                    title={`Open ${ch.code} in Partner Hub`}
                  >
                    <div className="text-[11.5px] font-semibold text-ink capitalize group-hover:text-brand transition">
                      {ch.code}
                    </div>
                    <div className="text-[10px] text-ink-400 truncate">{ch.partner}</div>
                  </button>
                ))}
                <div className="label-caps text-center self-end pb-1">Row</div>

                {/* Product rows */}
                {uniqueProducts.map((prod) => {
                  const isGroup = prod.category === "CREDIT_LIFE";
                  const row = rowByUin.get(prod.uin);
                  const rowPct = row && row.total ? row.ready / row.total : 0;
                  return (
                    <React.Fragment key={prod.uin}>
                      <button
                        onClick={() => onNavigate("studio", prod.uin)}
                        className="text-left group cursor-pointer rounded-xl bg-white border border-ink/[0.06] px-3 py-2.5 hover:border-brand-200 hover:bg-brand-50/40 transition"
                        title={`Open ${prod.uin} in Zero-BRD Studio`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded-md bg-brand-50 text-brand-700 border border-brand-100 shrink-0">
                            {prod.uin}
                          </span>
                          <span className="text-[12px] font-medium text-ink truncate group-hover:text-brand-700">
                            {sanitize(prod.product_name)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1.5">
                          <span className="text-[10px] text-ink-400 truncate capitalize">
                            {sanitize(prod.category.replace(/_/g, " ").toLowerCase())}
                          </span>
                          <StatusPill tone={isGroup ? "amber" : "emerald"} className="!text-[9.5px] !px-1.5">
                            {isGroup ? "18% GST" : "0% GST"}
                          </StatusPill>
                        </div>
                      </button>
                      {uniqueChannels.map((ch) => {
                        const cell = cellMap.get(`${prod.uin}|${ch.channel_code}`);
                        const isHold = cell?.channel_status === ON_HOLD;
                        const ready = !!cell?.cell_ready;
                        const bound = cell?.policies_bound || 0;
                        const intensity = bound / maxBound;
                        const bg = isHold
                          ? "rgba(242,169,59,0.12)"
                          : ready
                            ? `rgba(31,181,122,${(0.07 + intensity * 0.26).toFixed(3)})`
                            : "#F7F8FA";
                        const border = isHold
                          ? "rgba(242,169,59,0.35)"
                          : ready
                            ? `rgba(31,181,122,${(0.18 + intensity * 0.32).toFixed(3)})`
                            : "rgba(12,20,33,0.05)";
                        return (
                          <button
                            key={ch.channel_code}
                            onClick={() => onNavigate("channels", ch.channel_code)}
                            title={`${prod.uin} × ${ch.channel_code}: ${bound} policies bound`}
                            className="rounded-xl border px-2 py-2 text-center transition hover:-translate-y-0.5 hover:shadow-[0_8px_18px_-10px_rgba(12,20,33,0.25)] cursor-pointer flex flex-col items-center justify-center"
                            style={{ background: bg, borderColor: border }}
                          >
                            <span
                              className={`text-[9.5px] font-semibold uppercase tracking-wider ${
                                isHold ? "text-[#B45309]" : ready ? "text-[#008A63]" : "text-ink-400"
                              }`}
                            >
                              {isHold ? "On hold" : ready ? "Live" : "Pending"}
                            </span>
                            <span className="text-base font-semibold text-ink tabular-nums leading-tight mt-0.5">{bound}</span>
                            <span className="text-[9.5px] text-ink-400">bound</span>
                          </button>
                        );
                      })}
                      <div className="flex items-center justify-center">
                        <CompletionRing pct={rowPct} size={40} title={`${row?.ready ?? 0} of ${row?.total ?? 0} channels live`} />
                      </div>
                    </React.Fragment>
                  );
                })}

                {/* Column completion footer */}
                <div className="label-caps self-center">Channel readiness</div>
                {colStats.map((c) => (
                  <div key={c.code} className="flex items-center justify-center pt-1">
                    <CompletionRing
                      pct={c.total ? c.ready / c.total : 0}
                      size={40}
                      title={`${c.ready} of ${c.total} products live on ${c.code}`}
                    />
                  </div>
                ))}
                <div className="flex items-center justify-center pt-1">
                  <CompletionRing pct={matrixReadyPct / 100} size={44} stroke={5} title="Overall matrix readiness" />
                </div>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-4 mt-4 text-[10.5px] text-ink-500">
            <span className="flex items-center gap-1.5">{legendBox(LIVE_HEX)} Live</span>
            <span className="flex items-center gap-1.5">{legendBox(HOLD_HEX)} On hold</span>
            <span className="flex items-center gap-1.5">{legendBox(PENDING_HEX)} Pending</span>
          </div>
        </GlassCard>

        <div className="xl:col-span-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-5">
          <GlassCard className="p-5">
            <div className="label-caps mb-4">Pipe status mix</div>
            <div className="flex items-center gap-5">
              <Donut
                size={128}
                thickness={14}
                centerValue={matrix.length}
                centerLabel="pipes"
                segments={[
                  { label: "Live", value: readyCells, color: LIVE_HEX },
                  { label: "Pending", value: pendingCells, color: PENDING_HEX },
                  { label: "On hold", value: holdCells, color: HOLD_HEX },
                ]}
              />
              <div className="flex-1">
                <Legend
                  items={[
                    { label: "Live", color: LIVE_HEX, value: readyCells },
                    { label: "Pending", color: PENDING_HEX, value: pendingCells },
                    { label: "On hold", color: HOLD_HEX, value: holdCells },
                  ]}
                />
              </div>
            </div>
          </GlassCard>
          <GlassCard className="p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="label-caps">Policies bound by channel</div>
              <button
                onClick={() => onNavigate("channels")}
                className="text-[11px] font-medium text-brand hover:text-brand-700 flex items-center gap-1 cursor-pointer"
              >
                Partner Hub <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
            {colStats.length === 0 ? (
              <div className="text-xs text-ink-400">No channels yet</div>
            ) : (
              <HBarList
                items={colStats.map((c, i) => ({
                  label: (
                    <span className="flex items-center gap-1.5">
                      <span className="capitalize text-ink-600">{c.code}</span>
                      {c.status === ON_HOLD && (
                        <StatusPill tone="amber" className="!text-[9px] !px-1.5">
                          On hold
                        </StatusPill>
                      )}
                    </span>
                  ),
                  value: c.bound,
                  color: c.status === ON_HOLD ? HOLD_HEX : CHART_COLORS[i % 3],
                  sublabel: `${c.partner} · ${c.ready}/${c.total} live`,
                }))}
              />
            )}
          </GlassCard>
        </div>
      </div>

      {/* --------------------------- Product ledger --------------------------- */}
      <GlassCard className="p-5">
        <SectionHeader
          icon={FileCheck2}
          eyebrow="Product portfolio"
          title="Distribution ledger"
          actions={<StatusPill tone="indigo">{uniqueProducts.length} products</StatusPill>}
          className="mb-5"
        />
        <div className="overflow-x-auto rounded-2xl border border-ink/[0.06]">
          <table className="table-glass">
            <thead>
              <tr>
                <th>UIN</th>
                <th>Product</th>
                <th>Category</th>
                <th>GST regime</th>
                <th className="min-w-[180px]">Channel coverage</th>
                <th className="text-right">Policies bound</th>
                <th className="text-right">Rules</th>
              </tr>
            </thead>
            <tbody>
              {uniqueProducts.map((p) => {
                const row = rowByUin.get(p.uin);
                const pct = row && row.total ? row.ready / row.total : 0;
                const color = toneHex(ringTone(pct));
                const isGroup = p.category === "CREDIT_LIFE";
                return (
                  <tr key={p.uin}>
                    <td className="font-mono text-brand-700">{p.uin}</td>
                    <td className="!text-ink font-medium">{sanitize(p.product_name)}</td>
                    <td className="!text-ink-500 capitalize">{sanitize(p.category.replace(/_/g, " ").toLowerCase())}</td>
                    <td>
                      <StatusPill tone={isGroup ? "amber" : "emerald"}>{isGroup ? "18% Group GST" : "0% Exempt"}</StatusPill>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 rounded-full bg-lilac overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${Math.max(2, pct * 100)}%`, background: color }}
                          />
                        </div>
                        <span className="text-[11px] text-ink-500 tabular-nums w-10 text-right">
                          {row?.ready ?? 0}/{row?.total ?? 0}
                        </span>
                      </div>
                    </td>
                    <td className="text-right !text-ink font-semibold tabular-nums">{fmtInt(row?.bound ?? 0)}</td>
                    <td className="text-right">
                      <button
                        onClick={() => onNavigate("studio", p.uin)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:text-brand-700 cursor-pointer"
                      >
                        Zero-BRD Studio <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* ------------------------- Economics simulator ------------------------- */}
      <GlassCard className="p-5 md:p-6">
        <SectionHeader
          icon={TrendingUp}
          eyebrow="Unit economics"
          title="Legacy delivery vs agentic velocity"
          actions={
            <>
              <StatusPill
                tone={simState === "running" ? "indigo" : simState === "error" ? "rose" : "emerald"}
                pulse={simState === "running"}
              >
                {simState === "running" ? "Simulating" : simState === "error" ? "Simulation failed" : "Simulated"}
              </StatusPill>
              {econ && <StatusPill tone="slate">{fmtInt(econ.matrix_deployments)} pipes modelled</StatusPill>}
            </>
          }
          className="mb-5"
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Sliders */}
          <div className="lg:col-span-4 glass-inset p-5 space-y-5">
            <div className="flex items-center gap-2 label-caps">
              <SlidersHorizontal className="w-3.5 h-3.5 text-brand" /> Scenario
            </div>
            <SliderField
              label="Products"
              valueLabel={`${numProducts}`}
              min={1}
              max={15}
              value={numProducts}
              onChange={setNumProducts}
              icon={FileCode2}
            />
            <SliderField
              label="Partner channels"
              valueLabel={`${numChannels}`}
              min={1}
              max={10}
              value={numChannels}
              onChange={setNumChannels}
              icon={Network}
            />
            <SliderField
              label="Legacy headcount"
              valueLabel={`${legacyTeam}`}
              min={15}
              max={150}
              step={5}
              value={legacyTeam}
              onChange={setLegacyTeam}
              icon={Users}
            />
            <SliderField
              label="Legacy time-to-market"
              valueLabel={`${legacyDays} days`}
              min={45}
              max={240}
              step={15}
              value={legacyDays}
              onChange={setLegacyDays}
              icon={CalendarClock}
            />
            <SliderField
              label="Annual IT spend"
              valueLabel={`₹${itBudgetCr} Cr`}
              min={20}
              max={400}
              step={10}
              value={itBudgetCr}
              onChange={setItBudgetCr}
              icon={Wallet}
            />
          </div>

          {/* Results */}
          <div className="lg:col-span-8 space-y-5">
            {!econ ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Skeleton className="h-40" />
                  <Skeleton className="h-40" />
                  <Skeleton className="h-40" />
                </div>
                <Skeleton className="h-56" />
              </div>
            ) : (
              <>
                {/* Gauges */}
                <div className={`grid grid-cols-1 sm:grid-cols-3 gap-4 transition-opacity ${simState === "running" ? "opacity-70" : ""}`}>
                  <div className="rounded-2xl bg-white border border-ink/[0.06] p-4 flex flex-col items-center">
                    <RadialGauge
                      value={econ.executive_impact.time_to_market_speedup_x}
                      max={Math.max(48, econ.executive_impact.time_to_market_speedup_x)}
                      size={128}
                      stroke={11}
                      format={(v) => `${v.toFixed(1)}×`}
                      label="Faster"
                      from="#7592FF"
                      to={BRAND}
                    />
                    <div className="text-[11px] text-ink-400 mt-2 text-center tabular-nums">
                      {econ.legacy_delivery.calendar_days}d →{" "}
                      <span className="text-brand-700 font-semibold">{econ.agentic_bancs_velocity.calendar_days}d</span>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white border border-ink/[0.06] p-4 flex flex-col items-center">
                    <RadialGauge
                      value={econ.executive_impact.effort_automation_pct}
                      size={128}
                      stroke={11}
                      format={(v) => `${v.toFixed(1)}%`}
                      label="Automated"
                      from="#7592FF"
                      to="#2952FF"
                    />
                    <div className="text-[11px] text-ink-400 mt-2 text-center tabular-nums">
                      {fmtInt(econ.legacy_delivery.person_days)} →{" "}
                      <span className="text-brand-700 font-semibold">{fmtInt(econ.agentic_bancs_velocity.person_days)}</span> p-days
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white border border-ink/[0.06] p-4 flex flex-col items-center">
                    <RadialGauge
                      value={econ.executive_impact.it_cost_reduction_pct}
                      size={128}
                      stroke={11}
                      format={(v) => `-${Math.round(v)}%`}
                      label="IT cost"
                      from="#34C6D8"
                      to="#00B884"
                    />
                    <div className="text-[11px] text-ink-400 mt-2 text-center tabular-nums">
                      {fmtCr(econ.legacy_delivery.annual_it_spend_cr)} →{" "}
                      <span className="text-[#008A63] font-semibold">{fmtCr(econ.agentic_bancs_velocity.annual_it_spend_cr)}</span>
                    </div>
                  </div>
                </div>

                {/* Savings highlights */}
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                  {[
                    {
                      l: "Annual IT savings",
                      v: `₹${econ.executive_impact.annual_it_savings_cr} Cr`,
                      s: "Recurring",
                      icon: IndianRupee,
                      tone: "emerald" as Tone,
                    },
                    {
                      l: "GWP growth",
                      v: `${econ.agentic_bancs_velocity.annual_gwp_growth_pct}%`,
                      s: `vs ${econ.legacy_delivery.annual_gwp_growth_pct}% legacy`,
                      icon: TrendingUp,
                      tone: "cyan" as Tone,
                    },
                    {
                      l: "Delivery squad",
                      v: `${econ.agentic_bancs_velocity.team_size}`,
                      s: `vs ${econ.legacy_delivery.team_size} legacy`,
                      icon: Users,
                      tone: "violet" as Tone,
                    },
                    {
                      l: "Manual BRD",
                      v: `${econ.agentic_bancs_velocity.manual_brd_weeks} wks`,
                      s: `vs ${econ.legacy_delivery.manual_brd_weeks} wks legacy`,
                      icon: FileCheck2,
                      tone: "amber" as Tone,
                    },
                  ].map((c) => {
                    const hex = toneHex(c.tone);
                    const Icon = c.icon;
                    return (
                      <div key={c.l} className="glass-inset p-4">
                        <div className="flex items-center justify-between">
                          <span className="label-caps">{c.l}</span>
                          <span className="h-7 w-7 rounded-lg flex items-center justify-center" style={{ background: `${hex}1a` }}>
                            <Icon className="w-3.5 h-3.5" style={{ color: hex }} />
                          </span>
                        </div>
                        <div className="text-xl font-semibold text-ink tabular-nums mt-1.5">{c.v}</div>
                        <div className="text-[10.5px] text-ink-400">{c.s}</div>
                      </div>
                    );
                  })}
                </div>

                {/* Compare bars + bar chart */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-white border border-ink/[0.06] p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="label-caps">Legacy vs agentic</div>
                      <div className="flex items-center gap-3 text-[10.5px] text-ink-500">
                        <span className="flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full" style={{ background: LEGACY_HEX }} /> Legacy
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full" style={{ background: AGENTIC_HEX }} /> Agentic
                        </span>
                      </div>
                    </div>
                    {[
                      {
                        t: "Launch calendar",
                        a: econ.legacy_delivery.calendar_days,
                        b: econ.agentic_bancs_velocity.calendar_days,
                        f: (v: number) => `${fmtInt(v)} days`,
                      },
                      {
                        t: "Total effort",
                        a: econ.legacy_delivery.person_days,
                        b: econ.agentic_bancs_velocity.person_days,
                        f: (v: number) => `${fmtInt(v)} p-days`,
                      },
                      {
                        t: "UAT rework cycles",
                        a: econ.legacy_delivery.uat_rework_cycles,
                        b: econ.agentic_bancs_velocity.uat_rework_cycles,
                        f: (v: number) => `${fmtInt(v)} rounds`,
                      },
                      {
                        t: "Annual IT spend",
                        a: econ.legacy_delivery.annual_it_spend_cr,
                        b: econ.agentic_bancs_velocity.annual_it_spend_cr,
                        f: fmtCr,
                      },
                    ].map((r) => (
                      <div key={r.t}>
                        <div className="text-[11px] font-medium text-ink-600 mb-1.5">{r.t}</div>
                        <CompareBar a={r.a} b={r.b} aLabel="Legacy" bLabel="Agentic" aColor={LEGACY_HEX} bColor={AGENTIC_HEX} format={r.f} />
                      </div>
                    ))}
                    <div>
                      <div className="text-[11px] font-medium text-ink-600 mb-1.5">Annual GWP growth</div>
                      <CompareBar
                        a={econ.legacy_delivery.annual_gwp_growth_pct}
                        b={econ.agentic_bancs_velocity.annual_gwp_growth_pct}
                        aLabel="Legacy"
                        bLabel="Agentic"
                        aColor={LEGACY_HEX}
                        bColor="#34C6D8"
                        format={(v) => `${v.toFixed(1)}% p.a.`}
                      />
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white border border-ink/[0.06] p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="label-caps">Delivery profile</div>
                      <Gauge className="w-3.5 h-3.5 text-ink-400" />
                    </div>
                    <BarChart
                      height={250}
                      formatY={(v) => fmtInt(v)}
                      data={[
                        {
                          label: "Team size",
                          values: [
                            { name: "Legacy", value: econ.legacy_delivery.team_size, color: LEGACY_HEX },
                            { name: "Agentic", value: econ.agentic_bancs_velocity.team_size, color: AGENTIC_HEX },
                          ],
                        },
                        {
                          label: "Calendar days",
                          values: [
                            { name: "Legacy", value: econ.legacy_delivery.calendar_days, color: LEGACY_HEX },
                            { name: "Agentic", value: econ.agentic_bancs_velocity.calendar_days, color: AGENTIC_HEX },
                          ],
                        },
                        {
                          label: "IT spend ₹Cr",
                          values: [
                            { name: "Legacy", value: econ.legacy_delivery.annual_it_spend_cr, color: LEGACY_HEX },
                            { name: "Agentic", value: econ.agentic_bancs_velocity.annual_it_spend_cr, color: AGENTIC_HEX },
                          ],
                        },
                        {
                          label: "GWP growth %",
                          values: [
                            { name: "Legacy", value: econ.legacy_delivery.annual_gwp_growth_pct, color: LEGACY_HEX },
                            { name: "Agentic", value: econ.agentic_bancs_velocity.annual_gwp_growth_pct, color: AGENTIC_HEX },
                          ],
                        },
                      ]}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
