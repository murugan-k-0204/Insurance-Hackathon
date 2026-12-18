"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  CircleX,
  CloudUpload,
  Code2,
  Cpu,
  Database,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Layers,
  ListChecks,
  Loader2,
  Lock,
  LockOpen,
  Play,
  Rocket,
  ScrollText,
  ShieldCheck,
  Timer,
  TriangleAlert,
  Upload,
  Workflow,
  X,
} from "lucide-react";
import { API_BASE, apiFetch, formatINR } from "@/lib/api";
import { AGENT_FLEET, agentDisplayName, modelLabelFor, sanitize } from "@/lib/branding";
import {
  AgentCrew,
  AnimatedNumber,
  CHART_COLORS,
  CompareBar,
  Donut,
  EmptyState,
  GlassCard,
  HBarList,
  LILAC,
  Legend,
  ModelBadge,
  PipelineFlow,
  RadialGauge,
  SectionHeader,
  Skeleton,
  StatCard,
  StatusPill,
  SubTabs,
  toneHex,
  type AgentState,
  type Tone,
} from "@/components/ui/glass";

interface ProductSummary {
  id: number;
  uin: string;
  name: string;
  insurer_name: string;
  category: string;
  gst_regime: string;
  pdf_filename: string;
  status: string;
  uat_pass_rate: number;
  compile_duration_ms: number;
  compiled_by_model: string;
  rule_count: number;
}

interface ProductDetail extends ProductSummary {
  raw_pdf_text: string;
  extracted_params: Record<string, unknown>;
  brd_document: {
    document_id?: string;
    author_agent?: string;
    executive_intent?: string;
    boundary_specifications?: {
      entry_age_years?: { min: number; max: number };
      sum_assured_inr?: { min: number; max: number };
      policy_term_years?: number[];
      premium_paying_term_years?: number[];
      waiting_period_days?: number;
      survival_period_days?: number;
      ulip_fmc_cap_pct?: number | null;
    };
    functional_requirements?: Array<{
      req_id: string;
      title: string;
      clause_source: string;
      specification: string;
    }>;
    key_extracted_clauses?: string[];
  };
  bancs_workbench_config: {
    workbench_schema_version?: string;
    product_code?: string;
    accounting_lob_code?: string;
    mortality_table_id?: string;
    gst_tax_rule_id?: string;
    channel_hooks_enabled?: string[];
    non_forfeiture_options?: string[];
    java_spring_adapter_hook?: string;
  };
  uat_test_suite: {
    suite_id?: string;
    total_assertions?: number;
    passed_assertions?: number;
    pass_rate_pct?: number;
    uat_rework_cycles_required?: number;
    test_cases?: Array<{
      test_id: string;
      scenario: string;
      expected: string;
      actual: string;
      passed: boolean;
    }>;
  };
  rules: Array<{
    rule_code: string;
    rule_domain: string;
    expression: string;
    action_outcome: string;
    source_clause_ref: string;
    is_immutable: boolean;
  }>;
}

/** Shape of the live compile endpoint response (backend field names kept as-is). */
interface CompileResponse {
  compile_duration_ms: number;
  uat_pass_rate: number;
  harness_run: { model_id: string; prompt_tokens: number; completion_tokens: number; tool_executions: unknown[] };
}

type SubTabId = "brd" | "bancs" | "rules" | "uat" | "pdf";
type StepState = "done" | "active" | "pending" | "error";
type CrewPhase = "idle" | "done" | "error";

interface Banner {
  tone: "success" | "error";
  title: string;
  text: string;
  critical?: boolean;
}

/** Agent that owns product compilation — routed to the critical (Opus 5.5) tier. */
const ARCHITECT_AGENT = "IRDAI_ZeroBRD_Architect";

/** Studio workspace crew (architect → compiler → validator). */
const STUDIO_CREW = AGENT_FLEET.filter((a) => a.workspace === "studio");

const DOMAIN_PALETTE = [
  CHART_COLORS[0],
  CHART_COLORS[1],
  CHART_COLORS[2],
  CHART_COLORS[6],
  CHART_COLORS[5],
  CHART_COLORS[4],
  CHART_COLORS[3],
  "#7592FF",
];

const MINT = "#00B884";
const AMBER = "#D97706";
const CORAL = "#DC2626";
const AQUA_HEX = "#34C6D8";

/* ------------------------------------------------------------------ */
/* Local helpers                                                       */
/* ------------------------------------------------------------------ */

/** Sanitize multi-line backend text while preserving line breaks & indentation. */
function sanitizeBlock(text: unknown): string {
  if (text === null || text === undefined) return "";
  return String(text)
    .split("\n")
    .map((line) => {
      const lead = /^\s*/.exec(line)?.[0] ?? "";
      return lead + sanitize(line.slice(lead.length));
    })
    .join("\n");
}

function humanize(text: unknown): string {
  return sanitize(text).replace(/_/g, " ");
}

function fmtSec(ms: number | undefined | null): string {
  return `${((Number(ms) || 0) / 1000).toFixed(2)}s`;
}

function statusMeta(status: string | undefined): { tone: Tone; label: string } {
  switch (status) {
    case "LIVE_IN_BANCS":
      return { tone: "emerald", label: "Live in BaNCS" };
    case "COMPILED":
      return { tone: "indigo", label: "Compiled" };
    case "STAGED":
      return { tone: "amber", label: "Staged" };
    default:
      return { tone: "slate", label: humanize(status) || "Unknown" };
  }
}

function buildPipeline(
  d: ProductDetail | null,
  busy: boolean
): Array<{ label: string; sub?: string; icon?: React.ElementType; state: StepState }> {
  const reqs = d?.brd_document?.functional_requirements?.length ?? 0;
  const rules = d?.rules?.length ?? 0;
  const cases = d?.uat_test_suite?.test_cases ?? [];
  const uatRate = d?.uat_test_suite?.pass_rate_pct ?? d?.uat_pass_rate ?? 0;
  const uatFailed = cases.some((c) => !c.passed);
  const meta = statusMeta(d?.status);

  const defs = [
    { label: "IRDAI PDF", sub: d?.pdf_filename ? "Ingested" : "Awaiting", icon: FileUp, done: !!d?.pdf_filename },
    {
      label: "Zero-BRD",
      sub: reqs ? `${reqs} requirements` : "Synthesis",
      icon: FileText,
      done: !!d?.brd_document?.document_id || reqs > 0,
    },
    { label: "BaNCS Rules", sub: rules ? `${rules} AST rules` : "Compile", icon: Code2, done: rules > 0 },
    {
      label: "Pre-UAT",
      sub: cases.length || uatRate ? `${uatRate}% pass` : "Assertions",
      icon: ListChecks,
      done: (cases.length > 0 || uatRate > 0) && !uatFailed,
      failed: uatFailed,
    },
    { label: "Live in BaNCS", sub: meta.label, icon: Rocket, done: d?.status === "LIVE_IN_BANCS" },
  ];

  if (busy) {
    return defs.map((s, i) => ({
      label: s.label,
      sub: i === 0 ? s.sub : i === 1 ? "Compiling…" : "Queued",
      icon: s.icon,
      state: i === 0 ? "done" : i === 1 ? "active" : "pending",
    }));
  }

  let blocked = false;
  return defs.map((s) => {
    let state: StepState;
    if (blocked) state = "pending";
    else if (s.done) state = "done";
    else {
      blocked = true;
      state = "failed" in s && s.failed ? "error" : "active";
    }
    return { label: s.label, sub: s.sub, icon: s.icon, state };
  });
}

/** Compact UAT ring used in the product selector cards. */
function MiniRing({ value, color, size = 44 }: { value: number; color: string; size?: number }) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, Number(value) || 0)) / 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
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
          strokeDasharray={`${c * pct} ${c}`}
          style={{ transition: "stroke-dasharray 0.8s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-ink tabular-nums">
        {Math.round(Number(value) || 0)}
      </div>
    </div>
  );
}

/** Corridor bar showing a min–max band on a fixed axis. */
function CorridorBar({
  lo,
  hi,
  axisMin,
  axisMax,
  color = AQUA_HEX,
}: {
  lo?: number;
  hi?: number;
  axisMin: number;
  axisMax: number;
  color?: string;
}) {
  if (lo === undefined || hi === undefined) return null;
  const span = axisMax - axisMin || 1;
  const left = Math.max(0, Math.min(100, ((lo - axisMin) / span) * 100));
  const right = Math.max(left, Math.min(100, ((hi - axisMin) / span) * 100));
  return (
    <div className="mt-3">
      <div className="relative h-2 rounded-full bg-lilac-300/60 overflow-hidden">
        <div
          className="absolute top-0 bottom-0 rounded-full"
          style={{
            left: `${left}%`,
            width: `${Math.max(2, right - left)}%`,
            background: `linear-gradient(90deg, ${color}99, ${color})`,
          }}
        />
      </div>
      <div className="flex justify-between text-[9.5px] text-ink-400 mt-1 tabular-nums">
        <span>{axisMin}</span>
        <span>{axisMax}</span>
      </div>
    </div>
  );
}

/** Hub-and-spoke topology: BaNCS product core → enabled channel hooks. */
function HookTopology({ core, hooks }: { core: string; hooks: string[] }) {
  const W = 360;
  const H = 220;
  const cx = W / 2;
  const cy = H / 2;
  const n = hooks.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 220 }}>
      <ellipse cx={cx} cy={cy} rx={140} ry={82} fill="none" stroke="rgba(12,20,33,0.08)" strokeDasharray="2 6" />
      {hooks.map((h, i) => {
        const a = ((-90 + (i * 360) / Math.max(1, n)) * Math.PI) / 180;
        const x = cx + Math.cos(a) * 140;
        const y = cy + Math.sin(a) * 82;
        const color = DOMAIN_PALETTE[i % DOMAIN_PALETTE.length];
        const label = humanize(h);
        return (
          <g key={`${h}-${i}`}>
            <line
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke={color}
              strokeOpacity={0.55}
              strokeWidth={1.4}
              strokeDasharray="5 5"
              className="animate-dash"
            />
            <circle cx={x} cy={y} r={9} fill="#FFFFFF" stroke={color} strokeWidth={2} />
            <circle cx={x} cy={y} r={3.5} fill={color} />
            <text x={x} y={y + (Math.sin(a) >= 0 ? 22 : -14)} textAnchor="middle" fontSize={9.5} fill="#526075">
              {label.length > 18 ? `${label.slice(0, 17)}…` : label}
            </text>
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r={32} fill="#2952FF" stroke="#E8EEFF" strokeWidth={5} />
      <text x={cx} y={cy - 2} textAnchor="middle" fontSize={9.5} fill="#FFFFFF" fontWeight={600}>
        BaNCS
      </text>
      <text x={cx} y={cy + 10} textAnchor="middle" fontSize={8} fill="#E8EEFF" fontFamily="monospace">
        {core.length > 12 ? `${core.slice(0, 11)}…` : core}
      </text>
    </svg>
  );
}

function ConfigTile({
  label,
  value,
  icon: Icon,
  tone = "indigo",
}: {
  label: string;
  value?: string;
  icon: React.ElementType;
  tone?: Tone;
}) {
  const hex = toneHex(tone);
  return (
    <div className="rounded-2xl bg-white border border-ink/[0.06] p-4 shadow-[0_1px_2px_rgba(12,20,33,0.04)]">
      <div className="flex items-center gap-2">
        <div className="h-7 w-7 rounded-lg flex items-center justify-center" style={{ background: `${hex}1a` }}>
          <Icon className="w-3.5 h-3.5" style={{ color: hex }} />
        </div>
        <span className="label-caps">{label}</span>
      </div>
      <div className="mt-2.5 font-mono text-[12.5px] font-semibold text-ink break-all">
        {value ? sanitize(value) : "—"}
      </div>
    </div>
  );
}

function Chip({ children, color = CHART_COLORS[0] }: { children: React.ReactNode; color?: string }) {
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-mono font-medium text-ink-700"
      style={{ background: `${color}14`, borderColor: `${color}40` }}
    >
      {children}
    </span>
  );
}

function FrostStat({ label, value, icon: Icon }: { label: string; value: React.ReactNode; icon: React.ElementType }) {
  return (
    <div className="frost px-3.5 py-3 min-w-0">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-white/70">
        <Icon className="w-3 h-3" />
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold text-white tabular-nums tracking-tight truncate">{value}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ZeroBrdBancsTab({
  initialUin,
  onDataMutated,
}: {
  initialUin?: string;
  onDataMutated: () => void;
}) {
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [selectedUin, setSelectedUin] = useState<string>(initialUin || "122N153V02");
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [subTab, setSubTab] = useState<SubTabId>("brd");
  const [compiling, setCompiling] = useState(false);
  const [compileBanner, setCompileBanner] = useState<Banner | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Agent crew state
  const [crewPhase, setCrewPhase] = useState<CrewPhase>("idle");
  const [crewStage, setCrewStage] = useState(0);

  // Upload custom IRDAI PDF state
  const [showUpload, setShowUpload] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadUin, setUploadUin] = useState("");
  const [uploadName, setUploadName] = useState("");
  const [uploadCategory, setUploadCategory] = useState("TERM");
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const busy = compiling || uploading;

  const loadProducts = async (targetUin?: string) => {
    const list = await apiFetch<ProductSummary[]>("/api/products");
    setProducts(list);
    setLoadError(null);
    const active = targetUin || selectedUin || list[0]?.uin;
    if (active) {
      setSelectedUin(active);
      const d = await apiFetch<ProductDetail>(`/api/products/${active}`);
      setDetail(d);
    }
  };

  useEffect(() => {
    Promise.resolve()
      .then(() => loadProducts(initialUin))
      .catch((err: unknown) => setLoadError(sanitize((err as Error)?.message) || "Unable to reach the product catalog"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUin]);

  // Hand-off cascade while agents are in flight (architect → compiler → validator).
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => setCrewStage((s) => Math.min(2, s + 1)), 1600);
    return () => window.clearInterval(t);
  }, [busy]);

  const handleSelectProduct = async (uin: string) => {
    setSelectedUin(uin);
    setCompileBanner(null);
    setCrewPhase("idle");
    try {
      const d = await apiFetch<ProductDetail>(`/api/products/${uin}`);
      setDetail(d);
    } catch (err) {
      setCompileBanner({ tone: "error", title: "Unable to load filing", text: sanitize((err as Error).message) });
    }
  };

  const handleLiveCompile = async () => {
    if (!selectedUin) return;
    setCrewStage(0);
    setCrewPhase("idle");
    setCompiling(true);
    setCompileBanner(null);
    try {
      const res = await apiFetch<CompileResponse>(`/api/products/${selectedUin}/compile`, { method: "POST" });
      await loadProducts(selectedUin);
      onDataMutated();
      const toolCalls = res.harness_run?.tool_executions?.length ?? 0;
      setCrewPhase("done");
      setCompileBanner({
        tone: "success",
        critical: true,
        title: `Compiled by ${agentDisplayName(ARCHITECT_AGENT)} · ${modelLabelFor(ARCHITECT_AGENT)}`,
        text: `${fmtSec(res.compile_duration_ms)} · ${toolCalls} tool calls · Pre-UAT ${res.uat_pass_rate}% pass`,
      });
    } catch (err) {
      setCrewPhase("error");
      setCompileBanner({ tone: "error", title: "Compilation error", text: sanitize((err as Error).message) });
    } finally {
      setCompiling(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;
    setCrewStage(0);
    setCrewPhase("idle");
    setUploading(true);
    setCompileBanner(null);
    try {
      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("uin", uploadUin);
      fd.append("product_name", uploadName);
      fd.append("category", uploadCategory);
      const res = await apiFetch<{ uin: string; compile_duration_ms: number }>("/api/products/upload-pdf", {
        method: "POST",
        body: fd,
      });
      setShowUpload(false);
      setUploadFile(null);
      setUploadUin("");
      setUploadName("");
      await loadProducts(res.uin);
      onDataMutated();
      setCrewPhase("done");
      setCompileBanner({
        tone: "success",
        critical: true,
        title: `Filing ingested by ${agentDisplayName(ARCHITECT_AGENT)} · ${modelLabelFor(ARCHITECT_AGENT)}`,
        text: `UIN ${sanitize(res.uin)} · ${fmtSec(res.compile_duration_ms)}`,
      });
    } catch (err) {
      setCrewPhase("error");
      setCompileBanner({ tone: "error", title: "Upload blocked or failed", text: sanitize((err as Error).message) });
    } finally {
      setUploading(false);
    }
  };

  /* ---------------------------- Derived data ---------------------------- */

  const portfolio = useMemo(() => {
    const n = products.length;
    const live = products.filter((p) => p.status === "LIVE_IN_BANCS").length;
    const totalRules = products.reduce((a, p) => a + (p.rule_count || 0), 0);
    const avgUat = n ? products.reduce((a, p) => a + (Number(p.uat_pass_rate) || 0), 0) / n : 0;
    const avgCompileMs = n ? products.reduce((a, p) => a + (Number(p.compile_duration_ms) || 0), 0) / n : 0;
    return {
      n,
      live,
      totalRules,
      avgUat,
      avgCompileMs,
      uatSpark: products.map((p) => Number(p.uat_pass_rate) || 0),
      ruleSpark: products.map((p) => p.rule_count || 0),
      compileSpark: products.map((p) => (Number(p.compile_duration_ms) || 0) / 1000),
    };
  }, [products]);

  const ruleStats = useMemo(() => {
    const rules = detail?.rules ?? [];
    const map = new Map<string, { count: number; immutable: number }>();
    rules.forEach((r) => {
      const key = r.rule_domain || "UNSPECIFIED";
      const cur = map.get(key) ?? { count: 0, immutable: 0 };
      cur.count += 1;
      if (r.is_immutable) cur.immutable += 1;
      map.set(key, cur);
    });
    const domains = Array.from(map.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([domain, v], i) => ({
        domain,
        label: humanize(domain),
        count: v.count,
        immutable: v.immutable,
        color: DOMAIN_PALETTE[i % DOMAIN_PALETTE.length],
      }));
    const colorOf = new Map(domains.map((d) => [d.domain, d.color]));
    return {
      total: rules.length,
      immutable: rules.filter((r) => r.is_immutable).length,
      domains,
      colorOf,
    };
  }, [detail]);

  const uat = useMemo(() => {
    const s = detail?.uat_test_suite;
    const cases = s?.test_cases ?? [];
    const passedCases = cases.filter((c) => c.passed).length;
    const total = s?.total_assertions ?? cases.length;
    const passed = s?.passed_assertions ?? passedCases;
    const rate = s?.pass_rate_pct ?? detail?.uat_pass_rate ?? 0;
    return {
      cases,
      passedCases,
      failedCases: cases.length - passedCases,
      total,
      passed,
      failed: Math.max(0, total - passed),
      rate: Number(rate) || 0,
      rework: s?.uat_rework_cycles_required ?? 0,
    };
  }, [detail]);

  const crew = useMemo(() => {
    let states: AgentState[];
    if (busy) {
      states = ["running", crewStage >= 1 ? "running" : "idle", crewStage >= 2 ? "running" : "idle"];
    } else if (crewPhase === "error") {
      states = ["error", "idle", "idle"];
    } else if (crewPhase === "done" || detail?.status === "LIVE_IN_BANCS") {
      states = ["done", "done", "done"];
    } else {
      const hasBrd = !!detail?.brd_document?.document_id || (detail?.brd_document?.functional_requirements?.length ?? 0) > 0;
      const hasRules = (detail?.rules?.length ?? 0) > 0;
      const cases = detail?.uat_test_suite?.test_cases ?? [];
      states = [
        hasBrd ? "done" : "idle",
        hasRules ? "done" : "idle",
        cases.length ? (cases.some((c) => !c.passed) ? "error" : "done") : "idle",
      ];
    }
    return STUDIO_CREW.map((a, i) => ({
      key: a.key,
      name: a.name,
      role: a.role,
      tier: a.kind === "llm" ? a.tier : undefined,
      state: states[i] ?? "idle",
    }));
  }, [busy, crewStage, crewPhase, detail]);

  const crewSummary: { tone: Tone; label: string; pulse?: boolean } = busy
    ? { tone: "indigo", label: "Running", pulse: true }
    : crew.some((a) => a.state === "error")
      ? { tone: "rose", label: "Attention" }
      : crew.every((a) => a.state === "done")
        ? { tone: "emerald", label: "Complete" }
        : { tone: "slate", label: "Standby" };

  const pipeline = useMemo(() => buildPipeline(detail, compiling), [detail, compiling]);
  const detailLoading = !!selectedUin && detail?.uin !== selectedUin && !loadError;
  const meta = statusMeta(detail?.status);
  const brd = detail?.brd_document;
  const bounds = brd?.boundary_specifications;
  const cfg = detail?.bancs_workbench_config;
  const listLoading = products.length === 0 && !loadError;
  const uatGood = uat.failed === 0;

  const subTabs: ReadonlyArray<{ id: SubTabId; label: string; icon?: React.ElementType; badge?: React.ReactNode }> = [
    {
      id: "brd",
      label: "BRD",
      icon: FileText,
      badge: brd?.functional_requirements?.length ? <TabCount n={brd.functional_requirements.length} /> : undefined,
    },
    { id: "bancs", label: "BaNCS config", icon: Code2 },
    { id: "rules", label: "Rules", icon: Layers, badge: ruleStats.total ? <TabCount n={ruleStats.total} /> : undefined },
    { id: "uat", label: "Pre-UAT", icon: FileSpreadsheet, badge: uat.cases.length ? <TabCount n={uat.cases.length} /> : undefined },
    { id: "pdf", label: "Filing text", icon: ScrollText },
  ];

  /* ------------------------------- Render ------------------------------- */

  return (
    <div className="space-y-5">
      <SectionHeader
        icon={FileCode2}
        eyebrow="IRDAI filing → BaNCS core"
        title={
          <>
            Zero-BRD <span className="text-gradient">Studio</span>
          </>
        }
        actions={
          <>
            <button
              onClick={() => setShowUpload(!showUpload)}
              className={`btn-ghost ${showUpload ? "!border-brand/40 !text-brand-600 !bg-brand-50" : ""}`}
            >
              {showUpload ? <X className="w-4 h-4" /> : <Upload className="w-4 h-4 text-brand" />}
              {showUpload ? "Close ingest" : "Ingest PDF"}
            </button>
            {detail && (
              <a
                href={`${API_BASE}/api/products/${detail.uin}/pdf`}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost"
              >
                <ExternalLink className="w-4 h-4" /> Source PDF
              </a>
            )}
            <button
              onClick={handleLiveCompile}
              disabled={compiling || !selectedUin}
              className="btn-dark"
              title={`Dispatch ${agentDisplayName(ARCHITECT_AGENT)}`}
            >
              {compiling ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Agents running…
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" /> Dispatch agents
                </>
              )}
              <ModelBadge tier="critical" size="xs" className="!bg-white/10 !border-white/20" />
            </button>
          </>
        }
      />

      {/* Agent crew */}
      <GlassCard className="p-4">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-brand" />
            <span className="label-caps">Agent crew</span>
          </div>
          <StatusPill tone={crewSummary.tone} pulse={crewSummary.pulse}>
            {crewSummary.label}
          </StatusPill>
        </div>
        <AgentCrew agents={crew} />
      </GlassCard>

      {/* Portfolio KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
        {listLoading ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[132px] !rounded-2xl" />)
        ) : (
          <>
            <StatCard
              label="IRDAI filings"
              value={portfolio.n}
              icon={ScrollText}
              tone="indigo"
              sublabel={`${portfolio.n - portfolio.live} awaiting go-live`}
            />
            <StatCard
              label="Live in BaNCS"
              value={portfolio.live}
              icon={Rocket}
              tone="emerald"
              sublabel={`${portfolio.n ? Math.round((portfolio.live / portfolio.n) * 100) : 0}% of portfolio`}
            />
            <StatCard
              label="Avg Pre-UAT pass"
              value={portfolio.avgUat}
              format={(v) => `${v.toFixed(1)}%`}
              icon={ShieldCheck}
              tone="cyan"
              spark={portfolio.uatSpark}
            />
            <StatCard
              label="Executable rules"
              value={portfolio.totalRules}
              icon={Layers}
              tone="violet"
              spark={portfolio.ruleSpark}
            />
            <StatCard
              label="Avg compile time"
              value={portfolio.avgCompileMs / 1000}
              format={(v) => `${v.toFixed(2)}s`}
              icon={Timer}
              tone="amber"
              spark={portfolio.compileSpark}
            />
          </>
        )}
      </div>

      {/* Banner */}
      {compileBanner && (
        <div className="glass relative overflow-hidden !rounded-2xl px-4 py-3 flex items-start gap-3 animate-fade-up">
          <div
            className={`absolute inset-y-0 left-0 w-1 ${compileBanner.tone === "success" ? "bg-mint" : "bg-coral"}`}
          />
          <div
            className={`h-9 w-9 shrink-0 rounded-xl flex items-center justify-center ${
              compileBanner.tone === "success" ? "bg-mint-50 text-mint" : "bg-coral-50 text-coral"
            }`}
          >
            {compileBanner.tone === "success" ? <Cpu className="w-4 h-4" /> : <TriangleAlert className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-ink">{compileBanner.title}</span>
              {compileBanner.critical && <ModelBadge agentName={ARCHITECT_AGENT} size="xs" />}
            </div>
            <div className="text-[12px] text-ink-500 mt-0.5 tabular-nums">{compileBanner.text}</div>
          </div>
          <button onClick={() => setCompileBanner(null)} className="btn-ghost !p-1.5 shrink-0" title="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left rail: ingest + product filings */}
        <div className="lg:col-span-4 space-y-5">
          {showUpload && (
            <GlassCard strong className="p-5 animate-fade-up">
              <form onSubmit={handleUploadSubmit} className="space-y-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="label-caps">PDF ingest</div>
                  <ModelBadge agentName={ARCHITECT_AGENT} size="xs" />
                </div>

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) setUploadFile(f);
                  }}
                  className={`relative block cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition ${
                    dragOver
                      ? "border-brand bg-brand-50"
                      : uploadFile
                        ? "border-mint/50 bg-mint-50"
                        : "border-ink/[0.12] bg-lilac-50 hover:border-brand/50 hover:bg-brand-50/60"
                  }`}
                >
                  <input
                    type="file"
                    accept=".pdf"
                    required
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                  <div
                    className={`mx-auto h-11 w-11 rounded-2xl flex items-center justify-center ${
                      uploadFile ? "bg-mint text-white" : "bg-white text-brand border border-ink/[0.06] animate-float"
                    }`}
                  >
                    {uploadFile ? <CheckCircle2 className="w-5 h-5" /> : <CloudUpload className="w-5 h-5" />}
                  </div>
                  {uploadFile ? (
                    <>
                      <div className="mt-2.5 text-[12.5px] font-semibold text-ink truncate">{uploadFile.name}</div>
                      <div className="text-[10.5px] text-ink-400 tabular-nums">
                        {(uploadFile.size / 1024).toFixed(1)} KB · replace
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-2.5 text-[12.5px] font-semibold text-ink">Drop PDF or browse</div>
                      <div className="text-[10.5px] text-ink-400">IRDAI filing · .pdf</div>
                    </>
                  )}
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="label-caps mb-1">UIN</div>
                    <input
                      type="text"
                      placeholder="Auto-detect"
                      value={uploadUin}
                      onChange={(e) => setUploadUin(e.target.value)}
                      className="input-glass font-mono !text-xs"
                    />
                  </div>
                  <div>
                    <div className="label-caps mb-1">Category</div>
                    <select
                      value={uploadCategory}
                      onChange={(e) => setUploadCategory(e.target.value)}
                      className="input-glass !text-xs"
                    >
                      <option value="TERM">TERM (Pure Risk)</option>
                      <option value="CRITICAL_ILLNESS">CRITICAL_ILLNESS</option>
                      <option value="ULIP">ULIP (Linked 4%/8%)</option>
                      <option value="SAVINGS">SAVINGS (Year-1 SSV)</option>
                      <option value="CREDIT_LIFE">CREDIT_LIFE (18% GST)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <div className="label-caps mb-1">Display name</div>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    className="input-glass !text-xs"
                  />
                </div>
                <button type="submit" disabled={uploading || !uploadFile} className="btn-dark w-full">
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Agents running…
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" /> Dispatch Zero-BRD Architect
                    </>
                  )}
                  <ModelBadge tier="critical" size="xs" className="!bg-white/10 !border-white/20" />
                </button>
                {uploading && <div className="h-1 rounded-full shimmer-line" />}
              </form>
            </GlassCard>
          )}

          <GlassCard className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-ink">Product filings</h3>
              <StatusPill tone="indigo">{products.length} filings</StatusPill>
            </div>

            {loadError ? (
              <EmptyState icon={TriangleAlert} title="Product catalog unavailable" hint={loadError} />
            ) : listLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-[96px] !rounded-2xl" />
                ))}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[720px] overflow-y-auto pr-1 -mr-1">
                {products.map((p) => {
                  const active = p.uin === selectedUin;
                  const m = statusMeta(p.status);
                  const hex = toneHex(m.tone);
                  return (
                    <button
                      key={p.uin}
                      onClick={() => handleSelectProduct(p.uin)}
                      className={`group relative w-full text-left p-3.5 pl-4 rounded-2xl border overflow-hidden transition cursor-pointer ${
                        active
                          ? "bg-brand-50/70 border-brand/40 shadow-[0_10px_24px_-14px_rgba(41,82,255,0.6)]"
                          : "bg-white border-ink/[0.06] hover:border-brand/30 hover:bg-lilac-50"
                      }`}
                    >
                      <span className="absolute left-0 top-3 bottom-3 w-[3px] rounded-full" style={{ background: hex }} />
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md bg-lilac text-ink-700">
                              {p.uin}
                            </span>
                            <StatusPill tone={m.tone} pulse={p.status === "LIVE_IN_BANCS"}>
                              {m.label}
                            </StatusPill>
                          </div>
                          <div className="mt-1.5 text-[12.5px] font-semibold text-ink truncate">{sanitize(p.name)}</div>
                          <div className="text-[10.5px] text-ink-400 truncate">{sanitize(p.insurer_name)}</div>
                          <div className="mt-2 flex items-center gap-3 text-[10.5px] text-ink-500">
                            <span className="px-1.5 py-0.5 rounded-md bg-lilac-100 border border-ink/[0.05]">
                              {humanize(p.category)}
                            </span>
                            <span className="flex items-center gap-1 tabular-nums">
                              <Layers className="w-3 h-3 text-ink-400" /> {p.rule_count}
                            </span>
                            <span className="flex items-center gap-1 tabular-nums">
                              <Timer className="w-3 h-3 text-ink-400" /> {fmtSec(p.compile_duration_ms)}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col items-center gap-0.5">
                          <MiniRing value={p.uat_pass_rate} color={Number(p.uat_pass_rate) >= 100 ? MINT : AMBER} />
                          <span className="text-[9px] font-semibold uppercase tracking-widest text-ink-400">UAT</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </GlassCard>
        </div>

        {/* Right workbench */}
        <div className="lg:col-span-8 space-y-5">
          {!detail || detailLoading ? (
            loadError && !detail ? (
              <GlassCard className="p-6">
                <EmptyState icon={Database} title="No filing selected" hint="API unreachable" />
              </GlassCard>
            ) : (
              <div className="space-y-5">
                <Skeleton className="h-[240px] !rounded-3xl" />
                <Skeleton className="h-[150px] !rounded-2xl" />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <Skeleton className="h-[220px] !rounded-2xl" />
                  <Skeleton className="h-[220px] !rounded-2xl" />
                  <Skeleton className="h-[220px] !rounded-2xl" />
                </div>
                <Skeleton className="h-[360px] !rounded-2xl" />
              </div>
            )
          ) : (
            <>
              {/* Hero: product identity + UAT gauge */}
              <div className="surface-brand !rounded-3xl p-6">
                {compiling && <div className="absolute inset-x-0 top-0 h-1 bg-white/50 animate-pulse" />}
                <div className="relative z-[1] flex flex-col md:flex-row md:items-center gap-6">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="frost !rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold">{detail.uin}</span>
                      <span className="frost !rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold inline-flex items-center gap-1.5">
                        <span
                          className={`h-1.5 w-1.5 rounded-full bg-white ${detail.status === "LIVE_IN_BANCS" ? "animate-pulse" : ""}`}
                        />
                        {meta.label}
                      </span>
                      <span className="frost !rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold">
                        {humanize(detail.category)}
                      </span>
                      {detail.gst_regime && (
                        <span className="frost !rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold">
                          GST · {humanize(detail.gst_regime)}
                        </span>
                      )}
                    </div>
                    <h3 className="text-2xl font-semibold text-white mt-3 tracking-tight">{sanitize(detail.name)}</h3>
                    <div className="text-xs text-white/70 mt-0.5">{sanitize(detail.insurer_name)}</div>

                    <div className="mt-5 grid grid-cols-2 xl:grid-cols-4 gap-3">
                      <FrostStat label="Rules" value={ruleStats.total} icon={Layers} />
                      <FrostStat label="Requirements" value={brd?.functional_requirements?.length ?? 0} icon={FileText} />
                      <FrostStat label="Compile" value={fmtSec(detail.compile_duration_ms)} icon={Timer} />
                      <FrostStat label="Rework" value={uat.rework} icon={Workflow} />
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-white/75">
                      <span>{agentDisplayName(ARCHITECT_AGENT)}</span>
                      <ModelBadge agentName={ARCHITECT_AGENT} size="xs" className="!border-white/20" />
                    </div>
                  </div>
                  <div className="shrink-0 flex flex-col items-center">
                    <RadialGauge
                      value={uat.rate}
                      size={168}
                      stroke={14}
                      dark
                      label="Pre-UAT pass"
                      sublabel={`${uat.passed}/${uat.total}`}
                      from="#FFFFFF"
                      to={uatGood ? "#B5F2DF" : "#FFD9A0"}
                      track="rgba(255,255,255,0.18)"
                    />
                  </div>
                </div>
              </div>

              {/* Pipeline */}
              <GlassCard className="p-5">
                <div className="flex items-center justify-between mb-4">
                  <span className="label-caps flex items-center gap-1.5">
                    <Workflow className="w-3.5 h-3.5 text-brand" /> Delivery pipeline
                  </span>
                  {compiling ? (
                    <StatusPill tone="indigo" pulse>
                      Compiling
                    </StatusPill>
                  ) : (
                    <StatusPill tone={meta.tone}>
                      {pipeline.filter((s) => s.state === "done").length}/5 stages
                    </StatusPill>
                  )}
                </div>
                <PipelineFlow steps={pipeline} />
              </GlassCard>

              {/* Analytics row */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <GlassCard className="p-5">
                  <div className="label-caps flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#7592FF]" /> Rule domains
                  </div>
                  {ruleStats.total ? (
                    <div className="mt-4 flex flex-col items-center gap-4">
                      <Donut
                        size={128}
                        thickness={14}
                        centerValue={ruleStats.total}
                        centerLabel="rules"
                        segments={ruleStats.domains.map((d) => ({ label: d.label, value: d.count, color: d.color }))}
                      />
                      <div className="w-full max-h-[120px] overflow-y-auto pr-1">
                        <Legend
                          items={ruleStats.domains.map((d) => ({ label: d.label, color: d.color, value: d.count }))}
                        />
                      </div>
                    </div>
                  ) : (
                    <EmptyState icon={Layers} title="No rules compiled" />
                  )}
                </GlassCard>

                <GlassCard className="p-5">
                  <div className="label-caps flex items-center gap-1.5">
                    <ListChecks className="w-3.5 h-3.5 text-mint" /> Assertions
                  </div>
                  {uat.total ? (
                    <div className="mt-4 flex flex-col items-center gap-4">
                      <Donut
                        size={128}
                        thickness={14}
                        centerValue={uat.total}
                        centerLabel="assertions"
                        segments={[
                          { label: "Passed", value: uat.passed, color: MINT },
                          { label: "Failed", value: uat.failed, color: CORAL },
                        ]}
                      />
                      <div className="w-full">
                        <Legend
                          items={[
                            { label: "Passed", color: MINT, value: uat.passed },
                            { label: "Failed", color: CORAL, value: uat.failed },
                          ]}
                        />
                      </div>
                    </div>
                  ) : (
                    <EmptyState icon={ListChecks} title="No assertions yet" />
                  )}
                </GlassCard>

                <GlassCard className="p-5 flex flex-col">
                  <div className="label-caps flex items-center gap-1.5">
                    <Timer className="w-3.5 h-3.5 text-amberx" /> Compile time
                  </div>
                  <div className="mt-3 text-3xl font-semibold text-ink tracking-tight">
                    <AnimatedNumber value={(detail.compile_duration_ms || 0) / 1000} format={(v) => `${v.toFixed(2)}s`} />
                  </div>
                  <div className="mt-4">
                    <CompareBar
                      a={portfolio.avgCompileMs / 1000}
                      b={(detail.compile_duration_ms || 0) / 1000}
                      aLabel="Portfolio avg"
                      bLabel="This filing"
                      format={(v) => `${v.toFixed(2)}s`}
                      aColor="#C9D5FF"
                      bColor={CHART_COLORS[0]}
                    />
                  </div>
                  <div className="mt-auto pt-4 grid grid-cols-2 gap-3 text-[11px]">
                    <div className="glass-inset px-3 py-2">
                      <div className="text-ink-400 flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Immutable
                      </div>
                      <div className="text-ink font-semibold text-sm tabular-nums">{ruleStats.immutable}</div>
                    </div>
                    <div className="glass-inset px-3 py-2">
                      <div className="text-ink-400 flex items-center gap-1">
                        <FileText className="w-3 h-3" /> Requirements
                      </div>
                      <div className="text-ink font-semibold text-sm tabular-nums">
                        {brd?.functional_requirements?.length ?? 0}
                      </div>
                    </div>
                  </div>
                </GlassCard>
              </div>

              {/* Workbench */}
              <GlassCard className="p-5">
                <div className="overflow-x-auto -mx-1 px-1 pb-1">
                  <SubTabs tabs={subTabs} active={subTab} onChange={setSubTab} className="!flex-nowrap" />
                </div>

                <div className="mt-5">
                  {subTab === "brd" && (
                    <div className="space-y-5 text-xs animate-fade-up">
                      <div className="glass-inset !rounded-2xl p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="label-caps">BRD</span>
                          <span className="font-mono text-[11px] text-brand-700">{sanitize(brd?.document_id) || "—"}</span>
                          <span className="text-ink-300">·</span>
                          <span className="text-[11px] font-medium text-ink-700">
                            {brd?.author_agent ? sanitize(agentDisplayName(brd.author_agent)) : agentDisplayName(ARCHITECT_AGENT)}
                          </span>
                          <ModelBadge agentName={brd?.author_agent || ARCHITECT_AGENT} size="xs" />
                        </div>
                        <p className="mt-2.5 text-[13px] text-ink-700 leading-relaxed">
                          {sanitize(brd?.executive_intent) || "—"}
                        </p>
                      </div>

                      {bounds && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                          <div className="glass-inset !rounded-2xl p-4">
                            <div className="label-caps">Entry age</div>
                            <div className="mt-1.5 text-base font-semibold text-ink tabular-nums">
                              {bounds.entry_age_years?.min ?? "—"} – {bounds.entry_age_years?.max ?? "—"}{" "}
                              <span className="text-[11px] text-ink-400 font-normal">yrs</span>
                            </div>
                            <CorridorBar
                              lo={bounds.entry_age_years?.min}
                              hi={bounds.entry_age_years?.max}
                              axisMin={0}
                              axisMax={100}
                              color={AQUA_HEX}
                            />
                          </div>
                          <div className="glass-inset !rounded-2xl p-4">
                            <div className="label-caps">Sum assured</div>
                            <div className="mt-1.5 text-base font-semibold text-ink tabular-nums">
                              {formatINR(bounds.sum_assured_inr?.min, true)}
                            </div>
                            <div className="text-[11px] text-ink-500 flex items-center gap-1 tabular-nums">
                              <ArrowRight className="w-3 h-3" /> {formatINR(bounds.sum_assured_inr?.max, true)}
                            </div>
                          </div>
                          <div className="glass-inset !rounded-2xl p-4">
                            <div className="label-caps">Policy / premium terms</div>
                            <div className="mt-2 flex flex-wrap gap-1">
                              {(bounds.policy_term_years ?? []).map((t) => (
                                <Chip key={`pt-${t}`} color={CHART_COLORS[0]}>
                                  {t}y
                                </Chip>
                              ))}
                              {!bounds.policy_term_years?.length && <span className="text-ink-400">—</span>}
                            </div>
                            {!!bounds.premium_paying_term_years?.length && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {bounds.premium_paying_term_years.map((t) => (
                                  <Chip key={`ppt-${t}`} color={CHART_COLORS[2]}>
                                    PPT {t}
                                  </Chip>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="glass-inset !rounded-2xl p-4">
                            <div className="label-caps">Waiting / survival</div>
                            <div className="mt-1.5 text-base font-semibold text-ink tabular-nums">
                              {bounds.waiting_period_days ?? 0}d{" "}
                              <span className="text-ink-300 font-normal">/</span> {bounds.survival_period_days ?? 0}d
                            </div>
                            {bounds.ulip_fmc_cap_pct !== null && bounds.ulip_fmc_cap_pct !== undefined && (
                              <div className="mt-1.5">
                                <StatusPill tone="violet">FMC cap {bounds.ulip_fmc_cap_pct}%</StatusPill>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-[13px] font-semibold text-ink">Functional requirements</h4>
                          <StatusPill tone="slate">{brd?.functional_requirements?.length ?? 0}</StatusPill>
                        </div>
                        <div className="space-y-2.5">
                          {(brd?.functional_requirements ?? []).map((fr) => (
                            <div
                              key={fr.req_id}
                              className="rounded-2xl bg-white border border-ink/[0.06] p-4 transition hover:border-brand/30"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-md bg-aqua-50 border border-aqua/30 text-aqua-600">
                                  {sanitize(fr.clause_source)}
                                </span>
                                <ArrowRight className="w-3.5 h-3.5 text-ink-300" />
                                <span className="font-mono font-semibold text-brand-600">{sanitize(fr.req_id)}</span>
                                <span className="text-ink font-medium">{sanitize(fr.title)}</span>
                              </div>
                              <p className="mt-2 text-ink-500 leading-relaxed">{sanitize(fr.specification)}</p>
                            </div>
                          ))}
                          {!brd?.functional_requirements?.length && (
                            <EmptyState icon={FileText} title="No functional requirements" />
                          )}
                        </div>
                      </div>

                      {!!brd?.key_extracted_clauses?.length && (
                        <div>
                          <h4 className="text-[13px] font-semibold text-ink mb-3">Key clauses</h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {brd.key_extracted_clauses.map((c, i) => (
                              <div
                                key={i}
                                className="glass-inset p-3.5 border-l-[3px] !border-l-[#7592FF] text-ink-600 leading-relaxed"
                              >
                                {sanitize(c)}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {subTab === "bancs" && (
                    <div className="space-y-5 text-xs animate-fade-up">
                      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                        <ConfigTile label="Product code" value={cfg?.product_code} icon={Code2} tone="indigo" />
                        <ConfigTile label="Accounting LOB" value={cfg?.accounting_lob_code} icon={Database} tone="cyan" />
                        <ConfigTile label="Mortality table" value={cfg?.mortality_table_id} icon={FileSpreadsheet} tone="violet" />
                        <ConfigTile label="GST tax rule" value={cfg?.gst_tax_rule_id} icon={ShieldCheck} tone="emerald" />
                      </div>

                      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
                        <div className="xl:col-span-3 glass-inset !rounded-2xl p-4">
                          <div className="flex items-center justify-between">
                            <span className="label-caps">Channel hooks</span>
                            {cfg?.workbench_schema_version && (
                              <span className="text-[10.5px] font-mono text-ink-400">
                                schema {sanitize(cfg.workbench_schema_version)}
                              </span>
                            )}
                          </div>
                          {cfg?.channel_hooks_enabled?.length ? (
                            <HookTopology core={sanitize(cfg.product_code) || detail.uin} hooks={cfg.channel_hooks_enabled} />
                          ) : (
                            <EmptyState icon={Workflow} title="No channel hooks enabled" />
                          )}
                        </div>
                        <div className="xl:col-span-2 space-y-4">
                          <div className="glass-inset !rounded-2xl p-4">
                            <div className="label-caps mb-2.5">Enabled hooks</div>
                            <div className="flex flex-wrap gap-1.5">
                              {(cfg?.channel_hooks_enabled ?? []).map((h, i) => (
                                <Chip key={`${h}-${i}`} color={DOMAIN_PALETTE[i % DOMAIN_PALETTE.length]}>
                                  {humanize(h)}
                                </Chip>
                              ))}
                              {!cfg?.channel_hooks_enabled?.length && <span className="text-ink-400">—</span>}
                            </div>
                          </div>
                          <div className="glass-inset !rounded-2xl p-4">
                            <div className="label-caps mb-2.5">Non-forfeiture</div>
                            <div className="flex flex-wrap gap-1.5">
                              {(cfg?.non_forfeiture_options ?? []).map((o, i) => (
                                <Chip key={`${o}-${i}`} color={MINT}>
                                  {humanize(o)}
                                </Chip>
                              ))}
                              {!cfg?.non_forfeiture_options?.length && <span className="text-ink-400">—</span>}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div>
                        <h4 className="text-[13px] font-semibold text-ink mb-3">Java Spring adapter hook</h4>
                        <div className="rounded-2xl border border-ink/[0.06] bg-white overflow-hidden">
                          <div className="flex items-center gap-1.5 px-4 py-2.5 border-b border-ink/[0.06] bg-lilac-50">
                            <span className="h-2.5 w-2.5 rounded-full bg-coral/70" />
                            <span className="h-2.5 w-2.5 rounded-full bg-amberx/70" />
                            <span className="h-2.5 w-2.5 rounded-full bg-mint/70" />
                            <span className="ml-2 text-[10.5px] font-mono text-ink-400">
                              {sanitize(cfg?.product_code) || detail.uin}Adapter.java
                            </span>
                          </div>
                          <pre className="p-4 font-mono text-[11px] text-ink-700 overflow-x-auto leading-relaxed max-h-[420px] bg-lilac-50/40">
                            {sanitizeBlock(cfg?.java_spring_adapter_hook) || "// No adapter hook generated"}
                          </pre>
                        </div>
                      </div>
                    </div>
                  )}

                  {subTab === "rules" && (
                    <div className="space-y-5 text-xs animate-fade-up">
                      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                        <div className="md:col-span-2 glass-inset !rounded-2xl p-4 flex items-center gap-4">
                          <Donut
                            size={128}
                            thickness={14}
                            centerValue={`${ruleStats.total ? Math.round((ruleStats.immutable / ruleStats.total) * 100) : 0}%`}
                            centerLabel="immutable"
                            segments={[
                              { label: "Immutable", value: ruleStats.immutable, color: MINT },
                              { label: "Configurable", value: ruleStats.total - ruleStats.immutable, color: AMBER },
                            ]}
                          />
                          <div className="flex-1">
                            <Legend
                              items={[
                                { label: "Immutable", color: MINT, value: ruleStats.immutable },
                                { label: "Configurable", color: AMBER, value: ruleStats.total - ruleStats.immutable },
                              ]}
                            />
                          </div>
                        </div>
                        <div className="md:col-span-3 glass-inset !rounded-2xl p-4">
                          <div className="label-caps mb-3">Rules by domain</div>
                          {ruleStats.domains.length ? (
                            <HBarList
                              items={ruleStats.domains.map((d) => ({
                                label: d.label,
                                value: d.count,
                                color: d.color,
                                sublabel: `${d.immutable} immutable`,
                              }))}
                            />
                          ) : (
                            <EmptyState icon={Layers} title="No rules compiled" />
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-[13px] font-semibold text-ink">
                            <span className="font-mono text-brand-700">bancs_rule_tables</span>
                          </h4>
                          <StatusPill tone="slate">{detail.rules.length} rules</StatusPill>
                        </div>
                        <div className="rounded-2xl border border-ink/[0.06] bg-white overflow-auto max-h-[520px]">
                          <table className="table-glass">
                            <thead>
                              <tr>
                                <th>Rule code</th>
                                <th>Domain</th>
                                <th>AST expression</th>
                                <th>Outcome</th>
                                <th>Source clause</th>
                                <th className="text-center">Lock</th>
                              </tr>
                            </thead>
                            <tbody className="font-mono text-[11px]">
                              {detail.rules.map((r) => {
                                const color = ruleStats.colorOf.get(r.rule_domain || "UNSPECIFIED") ?? CHART_COLORS[0];
                                return (
                                  <tr key={r.rule_code}>
                                    <td className="font-semibold !text-ink whitespace-nowrap">{sanitize(r.rule_code)}</td>
                                    <td>
                                      <span
                                        className="inline-flex px-1.5 py-0.5 rounded-md border text-[10px] font-semibold whitespace-nowrap"
                                        style={{ background: `${color}14`, borderColor: `${color}40`, color }}
                                      >
                                        {humanize(r.rule_domain)}
                                      </span>
                                    </td>
                                    <td className="!text-brand-700 min-w-[220px]">{sanitize(r.expression)}</td>
                                    <td className="!text-ink-600 min-w-[140px]">{sanitize(r.action_outcome)}</td>
                                    <td className="font-sans !text-ink-400 min-w-[120px]">{sanitize(r.source_clause_ref)}</td>
                                    <td className="text-center">
                                      {r.is_immutable ? (
                                        <Lock className="w-3.5 h-3.5 inline" style={{ color: MINT }} />
                                      ) : (
                                        <LockOpen className="w-3.5 h-3.5 inline" style={{ color: AMBER }} />
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          {!detail.rules.length && <EmptyState icon={Code2} title="No executable rules" />}
                        </div>
                      </div>
                    </div>
                  )}

                  {subTab === "uat" && (
                    <div className="space-y-5 text-xs animate-fade-up">
                      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                        <div className="md:col-span-3 glass-inset !rounded-2xl p-4 flex items-center gap-5">
                          <RadialGauge
                            value={uat.rate}
                            size={120}
                            stroke={10}
                            label="Pass"
                            from={uatGood ? MINT : AMBER}
                            to={uatGood ? AQUA_HEX : CORAL}
                          />
                          <div className="min-w-0">
                            <div className="label-caps">Assertions passed</div>
                            <div className="mt-1 text-2xl font-semibold text-ink tabular-nums tracking-tight">
                              {uat.passed}
                              <span className="text-ink-300 font-normal"> / {uat.total}</span>
                            </div>
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              <StatusPill tone={uat.rework === 0 ? "emerald" : "amber"}>
                                {uat.rework} rework {uat.rework === 1 ? "cycle" : "cycles"}
                              </StatusPill>
                              {detail.uat_test_suite?.suite_id && (
                                <StatusPill tone="slate">{sanitize(detail.uat_test_suite.suite_id)}</StatusPill>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="md:col-span-2 glass-inset !rounded-2xl p-4">
                          <div className="flex items-center justify-between mb-3">
                            <span className="label-caps">Heatmap</span>
                            <span className="text-[10.5px] text-ink-400 tabular-nums">
                              {uat.passedCases} pass · {uat.failedCases} fail
                            </span>
                          </div>
                          {uat.cases.length ? (
                            <div className="grid grid-cols-8 gap-1.5">
                              {uat.cases.map((tc) => (
                                <div
                                  key={tc.test_id}
                                  title={`${sanitize(tc.test_id)} · ${sanitize(tc.scenario)} · ${tc.passed ? "PASS" : "FAIL"}`}
                                  className="aspect-square rounded-md"
                                  style={{ background: tc.passed ? `${MINT}cc` : `${CORAL}d9` }}
                                />
                              ))}
                            </div>
                          ) : (
                            <EmptyState icon={ListChecks} title="No test cases" />
                          )}
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {uat.cases.map((tc) => (
                          <div
                            key={tc.test_id}
                            className={`rounded-2xl bg-white border p-4 flex items-start justify-between gap-4 ${
                              tc.passed ? "border-ink/[0.06]" : "border-coral/40"
                            }`}
                          >
                            <div className="space-y-2 min-w-0 flex-1">
                              <div className="font-semibold text-ink">
                                <span className="font-mono text-brand-600 mr-2">{sanitize(tc.test_id)}</span>
                                {sanitize(tc.scenario)}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div className="glass-inset px-3 py-2">
                                  <div className="label-caps">Expected</div>
                                  <div className="font-mono text-ink-700 mt-0.5 break-words">{sanitize(tc.expected)}</div>
                                </div>
                                <div className="glass-inset px-3 py-2">
                                  <div className="label-caps">Actual</div>
                                  <div
                                    className={`font-mono mt-0.5 break-words ${tc.passed ? "text-[#008A63]" : "text-[#B91C1C]"}`}
                                  >
                                    {sanitize(tc.actual)}
                                  </div>
                                </div>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10.5px] font-bold ${
                                tc.passed
                                  ? "bg-mint-50 border-mint/30 text-[#008A63]"
                                  : "bg-coral-50 border-coral/30 text-[#B91C1C]"
                              }`}
                            >
                              {tc.passed ? <CheckCircle2 className="w-3 h-3" /> : <CircleX className="w-3 h-3" />}
                              {tc.passed ? "PASS" : "FAIL"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {subTab === "pdf" && (
                    <div className="animate-fade-up">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2 py-1 rounded-lg bg-lilac text-ink-700">
                          <FileText className="w-3.5 h-3.5 text-brand" />
                          {sanitize(detail.pdf_filename) || "—"}
                        </span>
                        <StatusPill tone="slate">
                          {(detail.raw_pdf_text?.length ?? 0).toLocaleString("en-IN")} chars
                        </StatusPill>
                      </div>
                      <pre className="glass-inset !rounded-2xl p-4 font-mono text-[11px] text-ink-600 whitespace-pre-wrap max-h-[460px] overflow-y-auto leading-relaxed">
                        {sanitizeBlock(detail.raw_pdf_text)}
                      </pre>
                    </div>
                  )}
                </div>
              </GlassCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TabCount({ n }: { n: number }) {
  return (
    <span className="ml-0.5 px-1.5 rounded-md bg-brand-50 text-[10px] font-semibold tabular-nums text-brand-700">{n}</span>
  );
}
