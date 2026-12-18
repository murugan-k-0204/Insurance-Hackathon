"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Code2,
  Copy,
  Cpu,
  Crown,
  ExternalLink,
  FileJson,
  FileText,
  FlaskConical,
  GitBranch,
  Globe,
  History,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Network,
  Play,
  RefreshCw,
  Rocket,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
  Workflow,
  XCircle,
  Zap,
} from "lucide-react";
import { sanitize } from "@/lib/branding";
import {
  AQUA,
  BRAND,
  EmptyState,
  GlassCard,
  HBarList,
  INK,
  MUTED,
  RadialGauge,
  Skeleton,
  StatCard,
  StatusPill,
  SubTabs,
  type AgentState,
  type Tone,
} from "@/components/ui/glass";
import {
  CHANNEL_CODES,
  OPERATION_LABEL,
  createMapping,
  deployAdapter,
  extractSpec,
  fetchChannelSpec,
  generateAdapter,
  getAdapterConfig,
  getAdapterSamples,
  getBuild,
  getBuildExample,
  getSpec,
  grantConsent,
  listBuilds,
  listChannels,
  runPipeline,
  simulateAdapter,
  testAdapter,
  type AdapterAgentDef,
  type AdapterChannelOption,
  type AdapterConfig,
  type AdapterFile,
  type AdapterSample,
  type AgentRun,
  type ApiField,
  type BuildSummary,
  type ChannelCode,
  type ChannelInfo,
  type ChannelSpecResponse,
  type DeployResponse,
  type EmbeddingPoint,
  type EvidenceSource,
  type GenerateResponse,
  type MapMethod,
  type MappingResponse,
  type MapRow,
  type MapStatus,
  type Operation,
  type PipelineResponse,
  type ProductType,
  type RuleBinding,
  type SimulateResponse,
  type SpecExtractResponse,
  type TestCategory,
  type TestResponse,
} from "@/lib/adapterApi";

/* ------------------------------------------------------------------ */
/* Constants & helpers                                                 */
/* ------------------------------------------------------------------ */

const EMERALD = "#00B884";
const AMBER = "#D97706";
const CORAL = "#DC2626";
const VIOLET = "#7592FF";

const FALLBACK_APP = "BaNCS Distribution Channel Adapter - Workbench";
const FALLBACK_TAGLINE = "Launch your product through channels";

const FALLBACK_PRODUCTS: { code: ProductType; label: string }[] = [
  { code: "TERM", label: "Term" },
  { code: "ULIP", label: "ULIP" },
  { code: "RETIREMENT", label: "Retirement" },
];

const FALLBACK_CHANNELS: AdapterChannelOption[] = [
  { code: "policybazaar", name: "PolicyBazaar", kind: "Aggregator" },
  { code: "bancassurance", name: "Bancassurance", kind: "Bank partner" },
  { code: "d2c", name: "D2C", kind: "Direct" },
  { code: "acko", name: "Acko", kind: "Digital insurer" },
];

const FALLBACK_AGENTS: AdapterAgentDef[] = [
  { key: "specs", name: "Specs Creator", agent: "Specs_Creator_Agent", model_label: "Gemini 4 Carbon", tier: "standard" },
  { key: "mapper", name: "Mapper", agent: "Mapping_Agent", model_label: "Open-source LLM", tier: "open" },
  { key: "coder", name: "Adapter Coder", agent: "Adapter_Coding_Agent", model_label: "Claude Opus 5.5", tier: "critical" },
  { key: "tester", name: "Tester", agent: "Tester_Agent", model_label: "Gemini 4 Carbon", tier: "standard" },
  { key: "deployer", name: "Deployer", agent: "Deployment_Agent", model_label: "Claude Opus 5.5", tier: "critical" },
];

const AGENT_ROLE: Record<string, string> = {
  specs: "PDF → canonical spec",
  mapper: "Graph embedding",
  coder: "Adapter synthesis",
  tester: "Contract tests",
  deployer: "Gateway rollout",
};

const CATEGORY_LABEL: Record<TestCategory, string> = {
  happy_path: "Happy path",
  boundary: "Boundary",
  negative: "Negative",
  contract: "Contract",
  integrity: "Integrity",
};

const STATUS_TONE: Record<string, Tone> = {
  LIVE: "emerald",
  TESTED: "indigo",
  GENERATED: "violet",
  MAPPED: "sky",
  BLOCKED: "rose",
  NOT_STARTED: "slate",
};

const METHOD_TONE: Record<MapMethod, Tone> = {
  exact: "indigo",
  embedding: "cyan",
  llm: "violet",
  passthrough: "slate",
};

const MAP_STATUS_TONE: Record<MapStatus, Tone> = {
  mapped: "emerald",
  passthrough: "slate",
  unmapped: "rose",
  low_confidence: "amber",
};

const GROUP_COLOR: Record<string, string> = { channel: BRAND, canonical: AQUA, rule: INK };
const GROUP_LABEL: Record<string, string> = { channel: "Channel fields", canonical: "Canonical PAS", rule: "Product rules" };

/** Light scrub that keeps whitespace/indentation intact (for code & JSON). */
const CODE_SCRUB: Array<[RegExp, string]> = [
  [/deepseek[\s_-]*harness/gi, "Agentic Runtime"],
  [/deepseek/gi, "Agentic"],
  [/\bjury\b/gi, "panel"],
  [/\bjuries\b/gi, "panels"],
  [/\bharness\b/gi, "runtime"],
  [/(google[\s-]*)?(cloud[\s-]*)?vertex[\s-]*ai/gi, "Gemini 4 Family"],
  [/\bvertex\b/gi, "gateway"],
  [/google\/gemini-[\w.-]+/gi, "Gemini 4 Family"],
  [/gemini-[0-3](\.\d+)?[\w.-]*/gi, "Gemini 4 Family"],
  [/\bfriday\b/gi, "weekday"],
  [/\bcyber\b/gi, "security"],
];
function scrubCode(text: string): string {
  let s = text;
  for (const [re, rep] of CODE_SCRUB) s = s.replace(re, rep);
  return s;
}

function pretty(v: unknown): string {
  try {
    return scrubCode(JSON.stringify(v, null, 2) ?? "null");
  } catch {
    return scrubCode(String(v));
  }
}

function shortHash(h?: string | null, n = 8): string {
  if (!h) return "—";
  return h.length > n ? `${h.slice(0, n)}…` : h;
}

function trunc(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function fmtVal(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "object") return sanitize(JSON.stringify(v));
  return sanitize(String(v));
}

function confColor(c: number): string {
  return c >= 0.8 ? EMERALD : c >= 0.6 ? BRAND : AMBER;
}

function unique<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}

function errMsg(err: unknown): string {
  return sanitize((err as Error)?.message) || "Request failed";
}

function humanize(s: string): string {
  return s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */

function ErrorAlert({ message, className = "" }: { message?: string | null; className?: string }) {
  if (!message) return null;
  return (
    <div
      className={`glass relative overflow-hidden !rounded-xl px-3 py-2 flex items-start gap-2 text-[12px] text-[#B91C1C] animate-fade-up ${className}`}
      role="alert"
    >
      <span className="absolute inset-y-0 left-0 w-1 bg-coral" />
      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-coral" />
      <span className="min-w-0 break-words">{message}</span>
    </div>
  );
}

function CopyButton({ text, label, className = "" }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`btn-ghost !px-2 !py-1 !text-[11px] ${className}`}
      title="Copy"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-mint" /> : <Copy className="w-3.5 h-3.5" />}
      {label && <span>{copied ? "Copied" : label}</span>}
    </button>
  );
}

function TierIcon({ tier, className = "w-3.5 h-3.5" }: { tier: string; className?: string }) {
  if (tier === "critical") return <Crown className={className} />;
  if (tier === "fast") return <Zap className={className} />;
  if (tier === "open") return <GitBranch className={className} />;
  return <Sparkles className={className} />;
}

function ModelChip({ label, tier, size = "sm" }: { label: string; tier: string; size?: "xs" | "sm" }) {
  const cls =
    tier === "critical"
      ? "bg-ink text-white border-ink"
      : tier === "open"
        ? "bg-[#E8EEFF] text-[#6b4fe0] border-[#7592FF]/35"
        : tier === "fast"
          ? "bg-aqua-50 text-aqua-600 border-aqua/30"
          : "bg-brand-50 text-brand-700 border-brand-200";
  const sz = size === "xs" ? "text-[10px] px-2 py-0.5 gap-1" : "text-[11px] px-2.5 py-0.5 gap-1.5";
  return (
    <span className={`inline-flex items-center rounded-full border font-semibold whitespace-nowrap ${cls} ${sz}`}>
      <TierIcon tier={tier} className="w-3 h-3" />
      {sanitize(label)}
    </span>
  );
}

function AgentStrip({
  agents,
}: {
  agents: Array<{ key: string; name: string; model_label: string; tier: string; state: AgentState; run?: AgentRun | null }>;
}) {
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {agents.map((a, i) => {
        const dot =
          a.state === "done" ? EMERALD : a.state === "running" ? BRAND : a.state === "error" ? CORAL : "#C2CCDB";
        const avatarBg = a.tier === "critical" ? INK : a.tier === "open" ? "#7592FF1f" : "#2952FF1a";
        const avatarFg = a.tier === "critical" ? "#fff" : a.tier === "open" ? "#6b4fe0" : BRAND;
        return (
          <React.Fragment key={a.key}>
            <div className="relative min-w-0 rounded-2xl bg-white border border-ink/[0.06] px-1.5 py-2.5 flex flex-col items-center text-center gap-1.5 shadow-[0_1px_2px_rgba(12,20,33,0.04)]">
              <div
                className={`relative h-9 w-9 shrink-0 rounded-xl flex items-center justify-center ${
                  a.state === "running" ? "animate-pulse-soft" : ""
                }`}
                style={{ background: avatarBg, color: avatarFg }}
              >
                <TierIcon tier={a.tier} className="w-4 h-4" />
                <span
                  className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-2 border-white flex items-center justify-center"
                  style={{ background: dot }}
                >
                  {a.state === "done" && <Check className="w-2.5 h-2.5 text-white" />}
                  {a.state === "running" && <Loader2 className="w-2.5 h-2.5 text-white animate-spin" />}
                  {a.state === "error" && <XCircle className="w-2.5 h-2.5 text-white" />}
                </span>
              </div>
              <div className="min-w-0 w-full">
                <div className="text-[11.5px] font-semibold text-ink truncate" title={sanitize(a.name)}>
                  <span className="text-ink-300 tabular-nums mr-1">{i + 1}</span>
                  {sanitize(a.name)}
                </div>
                <div className="text-[10.5px] text-ink-400 truncate">{sanitize(a.model_label)}</div>
                <div className="text-[10px] text-ink-300 truncate tabular-nums">
                  {a.run ? `${Math.round(a.run.latency_ms)} ms · ${sanitize(a.run.status)}` : AGENT_ROLE[a.key] ?? ""}
                </div>
              </div>
              {i < agents.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-[30px] -right-[7px] h-[2px] w-[8px] rounded-full z-[1]"
                  style={{ background: agents[i + 1].state === "idle" ? "#DDE3EC" : BRAND }}
                />
              )}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function StepCard({
  n,
  title,
  icon: Icon,
  enabled,
  done,
  lockedHint,
  actions,
  badge,
  children,
}: {
  n: number;
  title: string;
  icon: React.ElementType;
  enabled: boolean;
  done: boolean;
  lockedHint?: string;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <GlassCard strong={enabled} className={`p-5 animate-fade-up transition ${enabled ? "" : "opacity-60"}`}>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`h-10 w-10 shrink-0 rounded-2xl flex items-center justify-center ${
              done
                ? "bg-mint text-white"
                : enabled
                  ? "bg-brand text-white shadow-[0_10px_24px_-10px_rgba(41,82,255,0.9)]"
                  : "bg-lilac text-ink-400"
            }`}
          >
            {done ? <CheckCircle2 className="w-5 h-5" /> : enabled ? <Icon className="w-5 h-5" /> : <Lock className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="label-caps !text-brand-600">Step {n}</div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[16px] font-semibold text-ink tracking-tight">{title}</h3>
              {badge}
            </div>
          </div>
        </div>
        {enabled && actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {enabled ? (
        <div className="mt-4">{children}</div>
      ) : (
        <div className="mt-3 flex items-center gap-2 text-[11.5px] text-ink-400">
          <Lock className="w-3.5 h-3.5" /> {lockedHint}
        </div>
      )}
    </GlassCard>
  );
}

function OpToggle({ value, onChange }: { value: Operation; onChange: (o: Operation) => void }) {
  return (
    <SubTabs
      tabs={[
        { id: "quote" as Operation, label: OPERATION_LABEL.quote },
        { id: "new_business" as Operation, label: OPERATION_LABEL.new_business },
      ]}
      active={value}
      onChange={onChange}
    />
  );
}

function MiniStat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="glass-inset rounded-xl px-3 py-2 min-w-0">
      <div className="label-caps truncate">{label}</div>
      <div className="text-[15px] font-semibold tabular-nums truncate" style={{ color: tone ?? INK }}>
        {value}
      </div>
    </div>
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="flex items-center gap-2 min-w-[96px]">
      <div className="flex-1 h-1.5 rounded-full bg-lilac overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: confColor(value) }} />
      </div>
      <span className="text-[10.5px] font-semibold tabular-nums text-ink-600 w-8 text-right">{pct.toFixed(0)}%</span>
    </div>
  );
}

function SourcePill({ source, llmLabel }: { source: EvidenceSource; llmLabel: string }) {
  if (source === "pdf") return <StatusPill tone="indigo">PDF</StatusPill>;
  if (source === "llm") return <StatusPill tone="violet">{sanitize(llmLabel)}</StatusPill>;
  return <StatusPill tone="slate">Guideline</StatusPill>;
}

function MethodPill({ m }: { m: MapMethod }) {
  return <StatusPill tone={METHOD_TONE[m] ?? "slate"}>{m === "llm" ? "LLM review" : humanize(m)}</StatusPill>;
}

function JsonBlock({ value, maxH = "max-h-[320px]" }: { value: unknown; maxH?: string }) {
  const text = pretty(value);
  return (
    <div className="relative group">
      <pre
        className={`glass-inset rounded-xl p-3 text-[11px] leading-relaxed font-mono text-ink-700 overflow-auto ${maxH} whitespace-pre`}
      >
        {text}
      </pre>
      <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition">
        <CopyButton text={text} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* JSON tree                                                           */
/* ------------------------------------------------------------------ */

function JsonLeaf({ v }: { v: unknown }) {
  if (v === null || v === undefined) return <span className="text-ink-300">null</span>;
  if (typeof v === "string") return <span className="text-brand-700">&quot;{scrubCode(v)}&quot;</span>;
  if (typeof v === "number") return <span className="text-[#B45309] tabular-nums">{v}</span>;
  if (typeof v === "boolean") return <span className="text-[#6b4fe0]">{String(v)}</span>;
  return <span>{scrubCode(String(v))}</span>;
}

function JsonNode({ k, v, depth, openDepth }: { k?: string; v: unknown; depth: number; openDepth: number }) {
  const [open, setOpen] = useState(depth < openDepth);
  const isObj = v !== null && typeof v === "object";
  if (!isObj) {
    return (
      <div className="pl-4 py-[1px] break-all">
        {k !== undefined && <span className="text-ink-500">{k}: </span>}
        <JsonLeaf v={v} />
      </div>
    );
  }
  const isArr = Array.isArray(v);
  const entries: Array<[string, unknown]> = isArr
    ? (v as unknown[]).map((x, i) => [String(i), x])
    : Object.entries(v as Record<string, unknown>);
  return (
    <div className={depth === 0 ? "" : "pl-4"}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 py-[1px] text-left hover:text-brand cursor-pointer"
      >
        {open ? <ChevronDown className="w-3 h-3 text-ink-400" /> : <ChevronRight className="w-3 h-3 text-ink-400" />}
        {k !== undefined && <span className="text-ink font-semibold">{k}</span>}
        <span className="text-ink-300">
          {isArr ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </button>
      {open && (
        <div className="border-l border-ink/[0.06] ml-1.5">
          {entries.map(([ck, cv]) => (
            <JsonNode key={ck} k={ck} v={cv} depth={depth + 1} openDepth={openDepth} />
          ))}
        </div>
      )}
    </div>
  );
}

function JsonViewer({ value }: { value: unknown }) {
  const [mode, setMode] = useState<"tree" | "raw">("tree");
  const [openDepth, setOpenDepth] = useState(2);
  const [treeKey, setTreeKey] = useState(0);
  const text = pretty(value);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <SubTabs
          tabs={[
            { id: "tree" as const, label: "Tree", icon: Layers },
            { id: "raw" as const, label: "JSON", icon: FileJson },
          ]}
          active={mode}
          onChange={setMode}
        />
        <div className="flex items-center gap-1.5">
          {mode === "tree" && (
            <>
              <button
                type="button"
                className="btn-ghost !px-2 !py-1 !text-[11px]"
                onClick={() => {
                  setOpenDepth(99);
                  setTreeKey((k) => k + 1);
                }}
              >
                Expand
              </button>
              <button
                type="button"
                className="btn-ghost !px-2 !py-1 !text-[11px]"
                onClick={() => {
                  setOpenDepth(1);
                  setTreeKey((k) => k + 1);
                }}
              >
                Collapse
              </button>
            </>
          )}
          <CopyButton text={text} label="Copy" />
        </div>
      </div>
      {mode === "tree" ? (
        <div className="glass-inset rounded-xl p-3 text-[11.5px] font-mono leading-relaxed max-h-[420px] overflow-auto">
          <JsonNode key={treeKey} v={value} depth={0} openDepth={openDepth} />
        </div>
      ) : (
        <pre className="glass-inset rounded-xl p-3 text-[11px] font-mono leading-relaxed max-h-[420px] overflow-auto whitespace-pre text-ink-700">
          {text}
        </pre>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Code viewer                                                         */
/* ------------------------------------------------------------------ */

function CodeViewer({ files }: { files: AdapterFile[] }) {
  const [active, setActive] = useState(files[0]?.name ?? "");
  const file = files.find((f) => f.name === active) ?? files[0];
  const content = useMemo(() => scrubCode(file?.content ?? ""), [file]);
  const lines = useMemo(() => content.split("\n"), [content]);
  if (!file) return <EmptyState icon={Code2} title="No files" />;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <SubTabs
          tabs={files.map((f) => ({
            id: f.name,
            label: f.name,
            icon: f.language === "json" ? FileJson : Code2,
            badge: <span className="text-[10px] text-ink-300 tabular-nums">{f.lines ?? f.content.split("\n").length}</span>,
          }))}
          active={file.name}
          onChange={setActive}
        />
        <div className="flex items-center gap-2">
          <StatusPill tone="slate">{file.language}</StatusPill>
          <CopyButton text={content} label="Copy" />
        </div>
      </div>
      <div className="rounded-xl border border-ink/[0.08] bg-[#FBFCFE] max-h-[520px] overflow-auto">
        <div className="flex min-w-max text-[11.5px] leading-[1.6] font-mono">
          <pre className="sticky left-0 select-none text-right text-ink-300 bg-lilac-50 border-r border-ink/[0.06] px-3 py-3">
            {lines.map((_, i) => `${i + 1}`).join("\n")}
          </pre>
          <pre className="px-4 py-3 text-ink-700 whitespace-pre">{content}</pre>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mapping flow (SVG bezier, 3 columns)                                */
/* ------------------------------------------------------------------ */

type FlowHover = { kind: "ch" | "can" | "rule"; key: string } | null;

function MappingFlow({ rows, bindings, leftTitle }: { rows: MapRow[]; bindings: RuleBinding[]; leftTitle: string }) {
  const [hover, setHover] = useState<FlowHover>(null);
  const left = unique(rows.map((r) => r.channel_field));
  const mid = unique(rows.map((r) => r.canonical_field).filter((x): x is string => !!x));
  const right = unique(rows.map((r) => r.rule_binding).filter((x): x is string => !!x));
  const constraintFor = (rule: string) =>
    bindings
      .filter((b) => b.rule_path === rule)
      .map((b) => b.constraint)
      .filter(Boolean)[0] ?? "";

  const ROW = 26;
  const TOP = 34;
  const BOT = 12;
  const maxN = Math.max(left.length, mid.length, right.length, 1);
  const H = TOP + maxN * ROW + BOT;
  const W = 980;
  const NW = 240;
  const cols = { l: 0, m: (W - NW) / 2, r: W - NW };
  const yOf = (n: number, i: number) => TOP + ((maxN - n) * ROW) / 2 + i * ROW + ROW / 2;
  const yL = (k: string) => yOf(left.length, left.indexOf(k));
  const yM = (k: string) => yOf(mid.length, mid.indexOf(k));
  const yR = (k: string) => yOf(right.length, right.indexOf(k));

  const isActive = (r: MapRow) => {
    if (!hover) return true;
    if (hover.kind === "ch") return r.channel_field === hover.key;
    if (hover.kind === "can") return r.canonical_field === hover.key;
    return r.rule_binding === hover.key;
  };
  const activeRows = rows.filter(isActive);
  const activeCh = new Set(activeRows.map((r) => r.channel_field));
  const activeCan = new Set(activeRows.map((r) => r.canonical_field ?? ""));
  const activeRule = new Set(activeRows.map((r) => r.rule_binding ?? ""));

  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = (x2 - x1) * 0.5;
    return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
  };

  const midRule = unique(
    rows.filter((r) => r.canonical_field && r.rule_binding).map((r) => `${r.canonical_field}|${r.rule_binding}`)
  ).map((k) => {
    const [c, rb] = k.split("|");
    const conf = Math.max(...rows.filter((r) => r.canonical_field === c && r.rule_binding === rb).map((r) => r.confidence));
    return { c, rb, conf };
  });

  if (!rows.length) return <EmptyState icon={Workflow} title="No fields for this operation" />;

  const node = (
    x: number,
    y: number,
    label: string,
    kind: "ch" | "can" | "rule",
    key: string,
    active: boolean,
    extra?: React.ReactNode,
    dashed?: boolean
  ) => (
    <g
      key={`${kind}-${key}`}
      onMouseEnter={() => setHover({ kind, key })}
      onMouseLeave={() => setHover(null)}
      style={{ cursor: "pointer", opacity: active ? 1 : 0.35, transition: "opacity 150ms" }}
    >
      <rect
        x={x}
        y={y - 10}
        width={NW}
        height={20}
        rx={7}
        fill={hover && active ? "#F3F6FF" : "#FFFFFF"}
        stroke={dashed ? AMBER : hover && active ? BRAND : "#DDE3EC"}
        strokeDasharray={dashed ? "3 3" : undefined}
      />
      <text x={x + 8} y={y + 3.5} fontSize={10.5} fill={INK} className="font-mono">
        {trunc(label, extra ? 24 : 36)}
      </text>
      {extra}
      <title>{label}</title>
    </g>
  );

  return (
    <div className="rounded-xl border border-ink/[0.06] bg-white/70 max-h-[600px] overflow-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto min-w-[760px]">
        {[
          { x: cols.l, t: leftTitle, n: left.length },
          { x: cols.m, t: "Canonical PAS fields", n: mid.length },
          { x: cols.r, t: "Product rules", n: right.length },
        ].map((h) => (
          <text key={h.t} x={h.x + 4} y={18} fontSize={10} fontWeight={700} fill={MUTED} letterSpacing="0.06em">
            {h.t.toUpperCase()} · {h.n}
          </text>
        ))}

        {/* channel → canonical */}
        {rows.map((r, i) => {
          if (!r.canonical_field) return null;
          const on = isActive(r);
          return (
            <path
              key={`lm-${i}`}
              d={curve(cols.l + NW, yL(r.channel_field), cols.m, yM(r.canonical_field))}
              fill="none"
              stroke={confColor(r.confidence)}
              strokeWidth={hover && on ? 2.6 : 1.6}
              strokeOpacity={on ? 0.85 : 0.1}
              style={{ transition: "stroke-opacity 150ms" }}
            />
          );
        })}
        {/* canonical → rule */}
        {midRule.map((e) => {
          const on = activeCan.has(e.c) && activeRule.has(e.rb);
          return (
            <path
              key={`mr-${e.c}-${e.rb}`}
              d={curve(cols.m + NW, yM(e.c), cols.r, yR(e.rb))}
              fill="none"
              stroke={confColor(e.conf)}
              strokeWidth={hover && on ? 2.6 : 1.6}
              strokeOpacity={on ? 0.75 : 0.1}
              strokeDasharray="5 3"
            />
          );
        })}

        {left.map((k) => {
          const row = rows.find((r) => r.channel_field === k);
          const unmapped = !row?.canonical_field;
          return node(
            cols.l,
            yL(k),
            k,
            "ch",
            k,
            activeCh.has(k),
            <circle cx={cols.l + NW - 9} cy={yL(k)} r={3.5} fill={unmapped ? AMBER : confColor(row?.confidence ?? 0)} />,
            unmapped
          );
        })}
        {mid.map((k) => node(cols.m, yM(k), k, "can", k, activeCan.has(k)))}
        {right.map((k) => {
          const c = constraintFor(k);
          return node(
            cols.r,
            yR(k),
            k,
            "rule",
            k,
            activeRule.has(k),
            c ? (
              <text x={cols.r + NW - 8} y={yR(k) + 3.5} fontSize={9.5} fill={MUTED} textAnchor="end">
                {trunc(sanitize(c), 14)}
              </text>
            ) : undefined
          );
        })}
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Embedding scatter                                                   */
/* ------------------------------------------------------------------ */

function EmbeddingScatter({ points, rows }: { points: EmbeddingPoint[]; rows: MapRow[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const W = 460;
  const H = 300;
  const P = 18;
  if (!points.length) return <EmptyState icon={Network} title="No embedding points" />;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const sx = (x: number) => P + ((x - minX) / (maxX - minX || 1)) * (W - 2 * P);
  const sy = (y: number) => H - P - ((y - minY) / (maxY - minY || 1)) * (H - 2 * P);
  const lastSeg = (s: string) => s.split(".").pop() ?? s;
  const findCh = (field: string) =>
    points.find((p) => p.group === "channel" && (p.id === `ch:${field}` || p.id.endsWith(field))) ??
    points.find((p) => p.group === "channel" && p.label === lastSeg(field));
  const findCan = (field: string) =>
    points.find((p) => p.group === "canonical" && (p.label === field || p.id.endsWith(`:${field}`)));
  const links = rows
    .filter((r) => r.canonical_field)
    .map((r) => ({ a: findCh(r.channel_field), b: findCan(r.canonical_field as string), c: r.confidence }))
    .filter((l): l is { a: EmbeddingPoint; b: EmbeddingPoint; c: number } => !!l.a && !!l.b);
  const hp = points.find((p) => p.id === hover);
  const groups = unique(points.map((p) => p.group));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto rounded-xl border border-ink/[0.06] bg-white/70">
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f}>
            <line x1={P} x2={W - P} y1={H * f} y2={H * f} stroke="rgba(12,20,33,0.05)" />
            <line y1={P} y2={H - P} x1={W * f} x2={W * f} stroke="rgba(12,20,33,0.05)" />
          </g>
        ))}
        {links.map((l, i) => (
          <line
            key={i}
            x1={sx(l.a.x)}
            y1={sy(l.a.y)}
            x2={sx(l.b.x)}
            y2={sy(l.b.y)}
            stroke={confColor(l.c)}
            strokeOpacity={hover && (hover === l.a.id || hover === l.b.id) ? 0.9 : 0.25}
            strokeWidth={1}
          />
        ))}
        {points.map((p) => (
          <circle
            key={p.id}
            cx={sx(p.x)}
            cy={sy(p.y)}
            r={hover === p.id ? 6 : p.group === "rule" ? 4.5 : 4}
            fill={GROUP_COLOR[p.group] ?? MUTED}
            fillOpacity={hover && hover !== p.id ? 0.45 : 0.9}
            stroke="#fff"
            strokeWidth={1.2}
            onMouseEnter={() => setHover(p.id)}
            onMouseLeave={() => setHover(null)}
            style={{ cursor: "pointer" }}
          >
            <title>{`${GROUP_LABEL[p.group] ?? p.group}: ${p.label}`}</title>
          </circle>
        ))}
        {hp && (
          <g pointerEvents="none">
            <rect
              x={Math.min(sx(hp.x) + 8, W - 150)}
              y={Math.max(sy(hp.y) - 22, 2)}
              width={142}
              height={18}
              rx={6}
              fill="#0C1421"
              fillOpacity={0.9}
            />
            <text
              x={Math.min(sx(hp.x) + 14, W - 144)}
              y={Math.max(sy(hp.y) - 22, 2) + 12.5}
              fontSize={10}
              fill="#fff"
              className="font-mono"
            >
              {trunc(hp.label, 22)}
            </text>
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4">
        {groups.map((g) => (
          <span key={g} className="flex items-center gap-1.5 text-[11px] text-ink-500">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: GROUP_COLOR[g] ?? MUTED }} />
            {GROUP_LABEL[g] ?? g}
            <span className="text-ink-300 tabular-nums">{points.filter((p) => p.group === g).length}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Field list                                                          */
/* ------------------------------------------------------------------ */

function FieldList({ title, fields }: { title: string; fields: ApiField[] }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between mb-1.5">
        <div className="label-caps">{title}</div>
        <span className="text-[10.5px] text-ink-400 tabular-nums">{fields.length}</span>
      </div>
      <div className="glass-inset rounded-xl max-h-[260px] overflow-auto divide-y divide-ink/[0.05]">
        {fields.map((f) => (
          <div key={f.path} className="px-3 py-1.5 flex items-center gap-2 text-[11px]" title={sanitize(f.description)}>
            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${f.required ? "bg-brand" : "bg-ink-200"}`} />
            <span className="font-mono text-ink truncate flex-1 min-w-0">{f.path}</span>
            {f.enum && f.enum.length > 0 && (
              <span className="text-[10px] text-ink-400 shrink-0">enum·{f.enum.length}</span>
            )}
            <span className="text-[10px] font-semibold text-ink-500 shrink-0">
              {f.type}
              {f.format ? `:${f.format}` : ""}
            </span>
          </div>
        ))}
        {!fields.length && <div className="px-3 py-3 text-[11px] text-ink-400">—</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main tab                                                            */
/* ------------------------------------------------------------------ */

type BusyKey = "extract" | "consent" | "fetch" | "map" | "gen" | "test" | "example" | "sim" | "deploy" | "auto" | "build";
type ErrKey = BusyKey | "builds";

export function AdapterWorkbenchTab({ onOpenLauncher }: { onOpenLauncher?: () => void }) {
  /* bootstrap data */
  const [config, setConfig] = useState<AdapterConfig | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootErr, setBootErr] = useState<string | null>(null);
  const [samples, setSamples] = useState<AdapterSample[]>([]);
  const [channels, setChannels] = useState<ChannelInfo[]>([]);
  const [builds, setBuilds] = useState<BuildSummary[] | null>(null);

  /* step 1 */
  const [product, setProduct] = useState<ProductType>("TERM");
  const [file, setFile] = useState<File | null>(null);
  const [sampleFile, setSampleFile] = useState("");
  const [useLlm, setUseLlm] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [spec, setSpec] = useState<SpecExtractResponse | null>(null);

  /* step 2 */
  const [channel, setChannel] = useState<ChannelCode>("policybazaar");
  const [consents, setConsents] = useState<Partial<Record<ChannelCode, ChannelInfo["consent"]>>>({});
  const [channelSpecs, setChannelSpecs] = useState<Partial<Record<ChannelCode, ChannelSpecResponse>>>({});
  const [op, setOp] = useState<Operation>("quote");
  const [dir, setDir] = useState<"request" | "response">("request");
  const [mapping, setMapping] = useState<MappingResponse | null>(null);

  /* step 3-5 */
  const [gen, setGen] = useState<GenerateResponse | null>(null);
  const [test, setTest] = useState<TestResponse | null>(null);
  const [catFilter, setCatFilter] = useState<"all" | TestCategory>("all");
  const [failedOnly, setFailedOnly] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [simOp, setSimOp] = useState<Operation>("quote");
  const [simText, setSimText] = useState("");
  const [simResp, setSimResp] = useState<SimulateResponse | null>(null);
  const [deploy, setDeploy] = useState<DeployResponse | null>(null);
  const [pipeline, setPipeline] = useState<PipelineResponse | null>(null);

  const [busy, setBusy] = useState<Partial<Record<BusyKey, boolean>>>({});
  const [errs, setErrs] = useState<Partial<Record<ErrKey, string | null>>>({});

  useEffect(() => {
    let alive = true;
    Promise.allSettled([getAdapterConfig(), getAdapterSamples(), listChannels(), listBuilds()]).then(([c, s, ch, b]) => {
      if (!alive) return;
      if (c.status === "fulfilled") setConfig(c.value);
      else setBootErr(errMsg(c.reason));
      if (s.status === "fulfilled") setSamples(s.value);
      if (ch.status === "fulfilled") setChannels(ch.value);
      setBuilds(b.status === "fulfilled" ? b.value : []);
      setBooting(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  /* ---------------- helpers ---------------- */

  const setErr = (key: ErrKey, msg: string | null) => setErrs((e) => ({ ...e, [key]: msg }));

  async function act<T>(key: BusyKey, fn: () => Promise<T>): Promise<T | null> {
    setBusy((b) => ({ ...b, [key]: true }));
    setErr(key, null);
    try {
      return await fn();
    } catch (err) {
      setErr(key, errMsg(err));
      return null;
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  }

  const refreshBuilds = () =>
    listBuilds()
      .then((b) => {
        setBuilds(b);
        setErr("builds", null);
      })
      .catch((err) => setErr("builds", errMsg(err)));

  const refreshChannels = () =>
    listChannels()
      .then(setChannels)
      .catch(() => undefined);

  function resetDownstream(from: 1 | 2 | 3 | 4) {
    if (from <= 1) setMapping(null);
    if (from <= 2) {
      setGen(null);
      setSimResp(null);
      setSimText("");
    }
    if (from <= 3) {
      setTest(null);
      setExpanded({});
    }
    if (from <= 4) setDeploy(null);
  }

  /* ---------------- derived ---------------- */

  const products = config?.products?.length ? config.products : FALLBACK_PRODUCTS;
  const channelDefs = config?.channels?.length ? config.channels : FALLBACK_CHANNELS;
  const agentDefs = config?.agents?.length ? config.agents : FALLBACK_AGENTS;
  const specsLabel = agentDefs.find((a) => a.key === "specs")?.model_label ?? "Gemini 4 Carbon";
  const productSamples = samples.filter((s) => s.product_type === product);
  const channelName = (code: string) => channelDefs.find((c) => c.code === code)?.name ?? code;
  const consentOf = (code: ChannelCode) =>
    channelSpecs[code]?.consent ?? consents[code] ?? channels.find((c) => c.code === code)?.consent ?? null;
  const chSpec = channelSpecs[channel];
  const chOp = chSpec?.operations?.[op];
  const curConsent = consentOf(channel);
  const adapterId = gen?.adapter_id ?? mapping?.adapter_id ?? null;
  const threshold = deploy?.gate.threshold ?? config?.deploy_threshold ?? 70;
  const score = test?.confidence.score ?? null;
  const mapRows = mapping?.operations?.[op]?.[dir] ?? [];
  const allMapRows = mapping
    ? Object.values(mapping.operations).flatMap((o) => (o ? [...o.request, ...o.response] : []))
    : [];

  const autoRunning = !!busy.auto;
  const autoPhase = autoRunning && !busy.extract;
  const pipeDone = !!pipeline?.results.some((r) => r.deployed || r.adapter_id);
  const runsByAgent = new Map((pipeline?.agent_runs ?? []).map((r) => [r.agent, r]));
  const st = (running: boolean, error: boolean, done: boolean): AgentState =>
    running ? "running" : error ? "error" : done ? "done" : "idle";
  const agentMeta: Record<string, { state: AgentState; run?: AgentRun | null }> = {
    specs: { state: st(!!busy.extract, !!errs.extract, !!spec), run: spec?.agent_run },
    mapper: {
      state: st(!!busy.map || !!busy.fetch || autoPhase, !!errs.map, !!mapping || pipeDone),
      run: mapping?.agent_run,
    },
    coder: { state: st(!!busy.gen || autoPhase, !!errs.gen, !!gen || pipeDone), run: gen?.agent_run },
    tester: { state: st(!!busy.test || autoPhase, !!errs.test, !!test || pipeDone), run: test?.agent_run },
    deployer: {
      state:
        deploy?.status === "BLOCKED"
          ? "error"
          : st(!!busy.deploy || autoPhase, !!errs.deploy, !!deploy || pipeDone),
      run: deploy?.agent_run,
    },
  };
  const crew = agentDefs.map((a) => ({
    key: a.key,
    name: a.name,
    model_label: a.model_label,
    tier: a.tier as string,
    state: agentMeta[a.key]?.state ?? ("idle" as AgentState),
    run: agentMeta[a.key]?.run ?? runsByAgent.get(a.agent) ?? null,
  }));

  const testCategories = test ? unique(test.cases.map((c) => c.category)) : [];
  const visibleCases = test
    ? test.cases.filter((c) => (catFilter === "all" || c.category === catFilter) && (!failedOnly || !c.passed))
    : [];

  /* ---------------- actions ---------------- */

  async function doExtract(): Promise<SpecExtractResponse | null> {
    let sample = sampleFile;
    if (!file && !sample) {
      sample = productSamples[0]?.file ?? "";
      if (!sample) {
        setErr("extract", "Select a PDF or a sample");
        return null;
      }
      setSampleFile(sample);
    }
    const res = await act("extract", () =>
      extractSpec({ product_type: product, file, sample_file: file ? null : sample, use_llm: useLlm })
    );
    if (res) {
      setSpec(res);
      resetDownstream(1);
    }
    return res;
  }

  async function doConsent(code: ChannelCode) {
    const res = await act("consent", () => grantConsent(code));
    if (!res) return;
    setConsents((m) => ({ ...m, [code]: res }));
    setChannels((cs) => cs.map((c) => (c.code === code ? { ...c, consent: { ...c.consent, ...res } } : c)));
  }

  async function doFetchSpec(code: ChannelCode) {
    const res = await act("fetch", () => fetchChannelSpec(code));
    if (!res) return;
    setChannelSpecs((m) => ({ ...m, [code]: res }));
    setChannels((cs) =>
      cs.map((c) =>
        c.code === code ? { ...c, consent: res.consent ?? c.consent, spec_fetched: true, spec_hash: res.spec_hash } : c
      )
    );
  }

  async function loadExample(o: Operation, id: string | null) {
    if (!id) return;
    const r = await act("example", () => getBuildExample(id, o));
    if (r) setSimText(pretty(r.payload));
  }

  async function doMap() {
    if (!spec) return;
    const res = await act("map", () => createMapping(spec.spec_id, channel));
    if (!res) return;
    setMapping(res);
    resetDownstream(2);
    void refreshBuilds();
  }

  async function doGenerate() {
    if (!mapping) return;
    const res = await act("gen", () => generateAdapter(mapping.adapter_id));
    if (!res) return;
    setGen(res);
    resetDownstream(3);
    setSimResp(null);
    void loadExample(simOp, res.adapter_id);
    void refreshBuilds();
  }

  async function doTest() {
    if (!adapterId) return;
    const res = await act("test", () => testAdapter(adapterId));
    if (!res) return;
    setTest(res);
    setExpanded({});
    setDeploy(null);
    void refreshBuilds();
  }

  async function doSimulate() {
    if (!adapterId) return;
    let payload: unknown;
    try {
      payload = simText.trim() ? JSON.parse(simText) : {};
    } catch {
      setErr("sim", "Invalid JSON payload");
      return;
    }
    const res = await act("sim", () => simulateAdapter(adapterId, simOp, payload));
    if (res) setSimResp(res);
  }

  async function doDeploy() {
    if (!adapterId) return;
    const res = await act("deploy", () => deployAdapter(adapterId));
    if (!res) return;
    setDeploy(res);
    void refreshBuilds();
  }

  async function restoreBuild(id: string) {
    const d = await act("build", () => getBuild(id));
    if (!d) return;
    setProduct(d.product_type);
    setChannel(d.channel_code);
    setMapping(d.mapping);
    setGen(
      d.files
        ? {
            adapter_id: d.adapter_id,
            files: d.files,
            entrypoints:
              d.entrypoints ??
              d.deployment?.endpoints.map((e) => ({ operation: e.operation, method: e.method, path: e.path })) ??
              [],
            rules_hash: d.rules_hash,
            agent_run: null,
          }
        : null
    );
    setTest(d.test);
    setDeploy(d.deployment);
    setSimResp(null);
    setSimText("");
    setExpanded({});
    setCatFilter("all");
    if (!spec || spec.spec_id !== d.spec_id) {
      getSpec(d.spec_id)
        .then(setSpec)
        .catch(() => undefined);
    }
    if (d.files) void loadExample(simOp, d.adapter_id);
    const cc = d.channel_code as ChannelCode;
    if (!channelSpecs[cc]) {
      fetchChannelSpec(cc)
        .then((cs) => setChannelSpecs((m) => ({ ...m, [cc]: cs })))
        .catch(() => undefined);
    }
  }

  async function runAuto() {
    setPipeline(null);
    setBusy((b) => ({ ...b, auto: true }));
    setErr("auto", null);
    try {
      const s = spec ?? (await doExtract());
      if (!s) return;
      const codes = channelDefs.map((c) => c.code);
      const res = await runPipeline(s.spec_id, codes.length ? codes : CHANNEL_CODES, true);
      setPipeline(res);
      void refreshBuilds();
      void refreshChannels();
      const first = res.results.find((r) => r.status === "LIVE" && r.adapter_id) ?? res.results.find((r) => r.adapter_id);
      if (first?.adapter_id) await restoreBuild(first.adapter_id);
    } catch (err) {
      setErr("auto", errMsg(err));
    } finally {
      setBusy((b) => ({ ...b, auto: false }));
    }
  }

  function selectChannel(code: ChannelCode) {
    if (code === channel) return;
    setChannel(code);
    if (mapping && mapping.channel_code !== code) resetDownstream(1);
  }

  function selectProduct(p: ProductType) {
    if (p === product) return;
    setProduct(p);
    setSampleFile("");
    if (spec && spec.spec.product?.product_type !== p) {
      setSpec(null);
      resetDownstream(1);
    }
  }

  /* ---------------- render ---------------- */

  const agentChip = (key: string) => {
    const a = agentDefs.find((x) => x.key === key);
    return a ? <ModelChip label={a.model_label} tier={a.tier} size="xs" /> : undefined;
  };

  const appName = sanitize(config?.app_name) || FALLBACK_APP;
  const tagline = sanitize(config?.tagline) || FALLBACK_TAGLINE;

  return (
    <div className="space-y-5">
      {/* ============ Header + builds ============ */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <GlassCard strong className="xl:col-span-8 p-5 animate-fade-up">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-12 w-12 shrink-0 rounded-2xl bg-brand text-white flex items-center justify-center shadow-[0_10px_24px_-10px_rgba(41,82,255,0.9)]">
                <Boxes className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="label-caps !text-brand-600 mb-0.5">{tagline}</div>
                <h2 className="text-xl font-semibold text-ink tracking-tight">{appName}</h2>
              </div>
            </div>
            <button type="button" className="btn-primary shrink-0" onClick={runAuto} disabled={autoRunning || booting}>
              {autoRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {autoRunning ? "Running pipeline…" : "Autonomous run"}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {booting && <Skeleton className="h-5 w-64" />}
            {config?.llm.map((l) => (
              <StatusPill
                key={l.key}
                tone={l.status === "ready" ? "emerald" : l.status === "fallback" ? "amber" : "slate"}
                pulse={l.status === "ready"}
              >
                {sanitize(l.display_name)} · {l.status}
              </StatusPill>
            ))}
            {config && (
              <StatusPill tone={config.pas_mode === "LIVE" ? "emerald" : "amber"}>PAS · {config.pas_mode}</StatusPill>
            )}
            {config && <StatusPill tone="indigo">Deploy gate ≥ {config.deploy_threshold}</StatusPill>}
          </div>

          <div className="mt-4">
            <AgentStrip agents={crew} />
          </div>
          <ErrorAlert message={bootErr} className="mt-3" />
          <ErrorAlert message={errs.auto} className="mt-3" />
        </GlassCard>

        <GlassCard className="xl:col-span-4 p-5 animate-fade-up flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-brand" />
              <span className="text-[13px] font-semibold text-ink">Builds</span>
              {builds && <span className="text-[11px] text-ink-400 tabular-nums">{builds.length}</span>}
            </div>
            <button type="button" className="btn-ghost !px-2 !py-1" onClick={() => void refreshBuilds()} title="Refresh">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
          <ErrorAlert message={errs.builds || errs.build} className="mb-2" />
          <div className="flex-1 min-h-0 max-h-[300px] overflow-auto space-y-1.5 pr-1">
            {builds === null &&
              Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            {builds && builds.length === 0 && <EmptyState icon={History} title="No builds yet" />}
            {builds?.map((b) => {
              const on = mapping?.adapter_id === b.adapter_id;
              return (
                <button
                  key={b.adapter_id}
                  type="button"
                  onClick={() => void restoreBuild(b.adapter_id)}
                  disabled={!!busy.build}
                  className={`w-full text-left rounded-xl border px-3 py-2 transition cursor-pointer ${
                    on ? "border-brand/40 bg-brand-50" : "border-ink/[0.06] bg-white/70 hover:border-brand/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-ink truncate">
                      {sanitize(b.channel_name || channelName(b.channel_code))}
                      <span className="text-ink-400 font-medium"> · {b.product_type}</span>
                    </span>
                    <StatusPill tone={STATUS_TONE[b.status] ?? "slate"}>{b.status}</StatusPill>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] text-ink-400">
                    <span className="font-mono truncate">{b.adapter_id}</span>
                    <span className="tabular-nums shrink-0">
                      {b.confidence !== null && b.confidence !== undefined ? `${b.confidence.toFixed(1)}` : "—"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </GlassCard>
      </div>

      {/* ============ Autonomous run results ============ */}
      {(autoRunning || pipeline) && (
        <GlassCard className="p-5 animate-fade-up">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Workflow className="w-4 h-4 text-brand" />
              <span className="text-[13px] font-semibold text-ink">Autonomous run</span>
              {spec && <span className="text-[11px] font-mono text-ink-400">{spec.spec_id}</span>}
            </div>
            {pipeline && (
              <span className="text-[11px] text-ink-400 tabular-nums flex items-center gap-1">
                <Timer className="w-3.5 h-3.5" /> {(pipeline.elapsed_ms / 1000).toFixed(1)} s
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {channelDefs.map((c) => {
              const r = pipeline?.results.find((x) => x.channel_code === c.code);
              return (
                <button
                  key={c.code}
                  type="button"
                  disabled={!r?.adapter_id}
                  onClick={() => r?.adapter_id && void restoreBuild(r.adapter_id)}
                  className="glass-inset rounded-2xl p-3 text-left disabled:cursor-default cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-ink">{c.name}</span>
                    {!r ? (
                      autoRunning ? (
                        <StatusPill tone="indigo" pulse>
                          <Loader2 className="w-3 h-3 animate-spin" /> Running
                        </StatusPill>
                      ) : (
                        <StatusPill tone="slate">—</StatusPill>
                      )
                    ) : r.error ? (
                      <StatusPill tone="rose">Error</StatusPill>
                    ) : (
                      <StatusPill tone={STATUS_TONE[r.status] ?? "slate"}>{r.status}</StatusPill>
                    )}
                  </div>
                  {r && !r.error && (
                    <div className="mt-2 grid grid-cols-3 gap-2 text-[10.5px]">
                      <div>
                        <div className="text-ink-400">Coverage</div>
                        <div className="font-semibold text-ink tabular-nums">
                          {r.coverage_pct !== null ? `${r.coverage_pct.toFixed(0)}%` : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-ink-400">Pass</div>
                        <div className="font-semibold text-ink tabular-nums">
                          {r.pass_rate !== null ? `${r.pass_rate.toFixed(0)}%` : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-ink-400">Score</div>
                        <div className="font-semibold text-ink tabular-nums">
                          {r.confidence !== null ? r.confidence.toFixed(1) : "—"}
                        </div>
                      </div>
                    </div>
                  )}
                  {r?.error && <div className="mt-1.5 text-[11px] text-[#B91C1C] line-clamp-2">{sanitize(r.error)}</div>}
                  {r && (
                    <div className="mt-2 flex items-center gap-1.5 text-[10.5px]">
                      {r.deployed ? (
                        <span className="flex items-center gap-1 text-[#008A63] font-semibold">
                          <Rocket className="w-3 h-3" /> Deployed
                        </span>
                      ) : (
                        <span className="text-ink-400">Not deployed</span>
                      )}
                      {r.adapter_id && <span className="ml-auto font-mono text-ink-300 truncate">{r.adapter_id}</span>}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          {pipeline && onOpenLauncher && pipeline.results.some((r) => r.deployed) && (
            <div className="mt-3 flex justify-end">
              <button type="button" className="btn-dark" onClick={onOpenLauncher}>
                <Globe className="w-4 h-4" /> Open Channel Distribution Launcher
              </button>
            </div>
          )}
        </GlassCard>
      )}

      {/* ============ 1 · Product specs ============ */}
      <StepCard
        n={1}
        title="Product specs"
        icon={FileText}
        enabled
        done={!!spec}
        badge={
          <>
            {agentChip("specs")}
            {spec && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ink text-white text-[10.5px] font-semibold px-2.5 py-0.5">
                <Lock className="w-3 h-3" /> Rules locked · sha256 {shortHash(spec.rules_hash, 10)}
              </span>
            )}
          </>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 space-y-3 text-xs">
            <div>
              <div className="label-caps mb-1">Product</div>
              <select
                value={product}
                onChange={(e) => selectProduct(e.target.value as ProductType)}
                className="input-glass !text-xs"
              >
                {products.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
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
                if (f) {
                  setFile(f);
                  setSampleFile("");
                }
              }}
              className={`relative block cursor-pointer rounded-2xl border-2 border-dashed p-5 text-center transition ${
                dragOver
                  ? "border-brand bg-brand-50"
                  : file
                    ? "border-mint/50 bg-mint-50"
                    : "border-ink/[0.12] bg-lilac-50 hover:border-brand/50 hover:bg-brand-50/60"
              }`}
            >
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  if (f) setSampleFile("");
                }}
              />
              <div
                className={`mx-auto h-10 w-10 rounded-2xl flex items-center justify-center ${
                  file ? "bg-mint text-white" : "bg-white text-brand border border-ink/[0.06]"
                }`}
              >
                {file ? <CheckCircle2 className="w-5 h-5" /> : <CloudUpload className="w-5 h-5" />}
              </div>
              {file ? (
                <>
                  <div className="mt-2 text-[12.5px] font-semibold text-ink truncate">{file.name}</div>
                  <div className="text-[10.5px] text-ink-400 tabular-nums">{(file.size / 1024).toFixed(1)} KB · replace</div>
                </>
              ) : (
                <>
                  <div className="mt-2 text-[12.5px] font-semibold text-ink">Drop PDF or browse</div>
                  <div className="text-[10.5px] text-ink-400">Product brochure · .pdf</div>
                </>
              )}
            </label>
            {file && (
              <button type="button" className="btn-ghost !px-2 !py-1 !text-[11px]" onClick={() => setFile(null)}>
                <XCircle className="w-3.5 h-3.5" /> Clear file
              </button>
            )}

            <div>
              <div className="label-caps mb-1">Sample</div>
              <select
                value={sampleFile}
                onChange={(e) => {
                  setSampleFile(e.target.value);
                  if (e.target.value) setFile(null);
                }}
                className="input-glass !text-xs"
              >
                <option value="">{productSamples.length ? "— Select sample —" : "No samples"}</option>
                {productSamples.map((s) => (
                  <option key={s.file} value={s.file}>
                    {sanitize(s.label || s.file)}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-[11.5px] text-ink-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useLlm}
                onChange={(e) => setUseLlm(e.target.checked)}
                className="accent-[#2952FF]"
              />
              {sanitize(specsLabel)} enrichment
            </label>

            <button
              type="button"
              className="btn-dark w-full"
              onClick={() => void doExtract()}
              disabled={!!busy.extract || autoRunning}
            >
              {busy.extract ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {busy.extract ? "Extracting…" : "Extract"}
            </button>
            <ErrorAlert message={errs.extract} />
          </div>

          <div className="lg:col-span-8 min-w-0">
            {busy.extract ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-24" />
                  ))}
                </div>
                <Skeleton className="h-48 w-full" />
              </div>
            ) : spec ? (
              <div className="space-y-4">
                <div className="flex flex-col md:flex-row gap-4 items-stretch">
                  <div className="glass-inset rounded-2xl p-3 flex flex-col items-center justify-center shrink-0">
                    <RadialGauge
                      value={spec.stats.completeness_pct}
                      size={128}
                      label="Completeness"
                      format={(v) => `${v.toFixed(0)}%`}
                    />
                  </div>
                  <div className="flex-1 grid grid-cols-2 md:grid-cols-4 gap-3">
                    <StatCard label="Pages" value={spec.stats.pages} icon={FileText} tone="slate" />
                    <StatCard label="From PDF" value={spec.stats.fields_extracted} icon={FileJson} tone="indigo" />
                    <StatCard label={sanitize(specsLabel)} value={spec.stats.fields_llm} icon={Sparkles} tone="violet" />
                    <StatCard label="Guideline defaults" value={spec.stats.fields_default} icon={ShieldCheck} tone="slate" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-semibold text-ink">{sanitize(spec.spec.product?.product_name)}</span>
                  {spec.spec.product?.uin && <StatusPill tone="slate">UIN {spec.spec.product.uin}</StatusPill>}
                  <StatusPill tone="indigo">{spec.spec.product?.product_type ?? product}</StatusPill>
                  <span className="font-mono text-ink-400">{spec.spec_id}</span>
                  {spec.spec.integrity?.guideline_pack && (
                    <StatusPill tone="emerald">{sanitize(spec.spec.integrity.guideline_pack)}</StatusPill>
                  )}
                  <span className="text-ink-400 tabular-nums">
                    {spec.stats.fields_total} fields · {(spec.stats.elapsed_ms / 1000).toFixed(1)} s
                  </span>
                </div>
              </div>
            ) : (
              <EmptyState icon={FileText} title="No spec extracted" hint="Upload a PDF or select a sample" />
            )}
          </div>
        </div>

        {spec && !busy.extract && (
          <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="min-w-0">
              <div className="label-caps mb-2">Canonical spec</div>
              <JsonViewer value={spec.spec} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center justify-between mb-2">
                <div className="label-caps">Evidence</div>
                <span className="text-[11px] text-ink-400 tabular-nums">{spec.evidence.length}</span>
              </div>
              <div className="glass-inset rounded-xl max-h-[460px] overflow-auto">
                <table className="table-glass w-full text-[11px]">
                  <thead>
                    <tr>
                      <th className="text-left">Path</th>
                      <th className="text-left">Value</th>
                      <th className="text-right">Page</th>
                      <th className="text-left">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spec.evidence.map((ev, i) => (
                      <tr key={`${ev.path}-${i}`} title={sanitize(ev.snippet)}>
                        <td className="font-mono text-ink">{ev.path}</td>
                        <td className="font-mono text-ink-600 max-w-[180px] truncate">{fmtVal(ev.value)}</td>
                        <td className="text-right tabular-nums text-ink-500">{ev.page ?? "—"}</td>
                        <td>
                          <SourcePill source={ev.source} llmLabel={specsLabel} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </StepCard>

      {/* ============ 2 · Channel specs & mapping ============ */}
      <StepCard
        n={2}
        title="Channel specs & mapping"
        icon={Network}
        enabled={!!spec}
        done={!!mapping}
        lockedHint="Requires step 1"
        badge={agentChip("mapper")}
        actions={
          <button type="button" className="btn-primary" onClick={() => void doMap()} disabled={!!busy.map || autoRunning}>
            {busy.map ? <Loader2 className="w-4 h-4 animate-spin" /> : <Workflow className="w-4 h-4" />}
            {busy.map ? "Mapping…" : "Generate mapping"}
          </button>
        }
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {channelDefs.map((c) => {
            const cs = consentOf(c.code);
            const fetched = !!channelSpecs[c.code] || !!channels.find((x) => x.code === c.code)?.spec_fetched;
            const on = c.code === channel;
            return (
              <button
                key={c.code}
                type="button"
                onClick={() => selectChannel(c.code)}
                className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                  on
                    ? "border-brand/50 bg-brand-50 shadow-[0_8px_20px_-12px_rgba(41,82,255,0.7)]"
                    : "border-ink/[0.06] bg-white/70 hover:border-brand/30"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ink truncate">{c.name}</span>
                  {cs?.granted ? (
                    <StatusPill tone="emerald">Consented</StatusPill>
                  ) : (
                    <StatusPill tone="amber">Consent</StatusPill>
                  )}
                </div>
                <div className="mt-1 flex items-center justify-between text-[10.5px] text-ink-400">
                  <span>{sanitize(c.kind)}</span>
                  {fetched && (
                    <span className="flex items-center gap-1 text-brand-600 font-semibold">
                      <FileJson className="w-3 h-3" /> Spec
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 glass-inset rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-xl bg-white border border-ink/[0.06] flex items-center justify-center">
                  <KeyRound className="w-4 h-4 text-brand" />
                </div>
                <div>
                  <div className="text-[12.5px] font-semibold text-ink">{channelName(channel)}</div>
                  <div className="text-[10.5px] text-ink-400">Partner consent</div>
                </div>
              </div>
              {curConsent?.granted ? (
                <StatusPill tone="emerald">Granted</StatusPill>
              ) : (
                <StatusPill tone="amber">Pending</StatusPill>
              )}
            </div>
            {curConsent?.granted && (
              <div className="space-y-2 text-[11px]">
                <div className="flex flex-wrap gap-1">
                  {curConsent.scopes.map((s) => (
                    <span key={s} className="rounded-md bg-white border border-ink/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-ink-600">
                      {s}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <MiniStat label="Token" value={<span className="font-mono text-[12px]">{curConsent.token_hint ?? "—"}</span>} />
                  <MiniStat
                    label="Granted"
                    value={
                      <span className="text-[12px]">
                        {curConsent.granted_at ? new Date(curConsent.granted_at).toLocaleTimeString() : "—"}
                      </span>
                    }
                  />
                </div>
                {curConsent.consent_id && <div className="font-mono text-[10px] text-ink-400">{curConsent.consent_id}</div>}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void doConsent(channel)}
                disabled={!!busy.consent}
              >
                {busy.consent ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                {curConsent?.granted ? "Renew consent" : "Grant consent"}
              </button>
              <button
                type="button"
                className="btn-dark"
                onClick={() => void doFetchSpec(channel)}
                disabled={!!busy.fetch}
              >
                {busy.fetch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                Fetch API spec
              </button>
            </div>
            <ErrorAlert message={errs.consent} />
            <ErrorAlert message={errs.fetch} />
          </div>

          <div className="lg:col-span-8 min-w-0">
            {busy.fetch ? (
              <div className="space-y-3">
                <Skeleton className="h-10 w-full" />
                <div className="grid grid-cols-2 gap-3">
                  <Skeleton className="h-48" />
                  <Skeleton className="h-48" />
                </div>
              </div>
            ) : chSpec ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-ink truncate">{sanitize(chSpec.title)}</div>
                    <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-ink-400">
                      <span>v{chSpec.version}</span>
                      <span>OpenAPI {chSpec.openapi_version}</span>
                      <span className="font-mono">#{shortHash(chSpec.spec_hash, 10)}</span>
                    </div>
                  </div>
                  <OpToggle value={op} onChange={setOp} />
                </div>
                {chOp ? (
                  <>
                    <div className="flex items-center gap-2 text-[11.5px]">
                      <StatusPill tone="indigo">{chOp.method}</StatusPill>
                      <span className="font-mono text-ink">{chOp.path}</span>
                      <span className="text-ink-400 truncate">{sanitize(chOp.summary)}</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <FieldList title="Request fields" fields={chOp.request_fields} />
                      <FieldList title="Response fields" fields={chOp.response_fields} />
                    </div>
                  </>
                ) : (
                  <EmptyState icon={FileJson} title="Operation not in spec" />
                )}
              </div>
            ) : (
              <EmptyState icon={Globe} title="Channel API spec not fetched" />
            )}
          </div>
        </div>

        <ErrorAlert message={errs.map} className="mt-4" />

        {busy.map && (
          <div className="mt-5 space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        )}

        {mapping && !busy.map && (
          <div className="mt-5 space-y-4 animate-fade-up">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold text-ink">Mapping</span>
              <span className="font-mono text-[11px] text-ink-400">{mapping.adapter_id}</span>
              <StatusPill tone={STATUS_TONE[mapping.status] ?? "slate"}>{mapping.status}</StatusPill>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
              <MiniStat label="Coverage" value={`${mapping.stats.coverage_pct.toFixed(1)}%`} tone={BRAND} />
              <MiniStat
                label="Mean confidence"
                value={`${(mapping.stats.mean_confidence * 100).toFixed(0)}%`}
                tone={confColor(mapping.stats.mean_confidence)}
              />
              <MiniStat label="Mapped" value={mapping.stats.mapped} />
              <MiniStat label="Passthrough" value={mapping.stats.passthrough} tone={MUTED} />
              <MiniStat label="Unmapped" value={mapping.stats.unmapped} tone={mapping.stats.unmapped ? CORAL : INK} />
              <MiniStat label="Rule bindings" value={mapping.rule_bindings.length} />
              <MiniStat
                label="LLM review"
                value={
                  <StatusPill
                    tone={
                      mapping.stats.llm_status === "reviewed"
                        ? "emerald"
                        : mapping.stats.llm_status === "unavailable"
                          ? "amber"
                          : "cyan"
                    }
                  >
                    {mapping.stats.llm_status === "reviewed"
                      ? `Reviewed · ${mapping.stats.llm_reviewed}`
                      : humanize(mapping.stats.llm_status)}
                  </StatusPill>
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <OpToggle value={op} onChange={setOp} />
                <SubTabs
                  tabs={[
                    { id: "request" as const, label: "Request" },
                    { id: "response" as const, label: "Response" },
                  ]}
                  active={dir}
                  onChange={setDir}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-ink-500">
                {[
                  { c: EMERALD, l: "≥ 0.8" },
                  { c: BRAND, l: "≥ 0.6" },
                  { c: AMBER, l: "< 0.6" },
                ].map((x) => (
                  <span key={x.l} className="flex items-center gap-1.5">
                    <span className="h-1 w-4 rounded-full" style={{ background: x.c }} />
                    {x.l}
                  </span>
                ))}
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-4 rounded border border-dashed" style={{ borderColor: AMBER }} />
                  Unmapped
                </span>
              </div>
            </div>

            <MappingFlow
              rows={mapRows}
              bindings={mapping.rule_bindings}
              leftTitle={dir === "request" ? "Channel request fields" : "Channel response fields"}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 min-w-0">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <div className="label-caps">Embedding space</div>
                  <span className="text-[10.5px] text-ink-400 truncate">
                    {sanitize(mapping.embedding.method)} · {mapping.embedding.dimensions}d · {mapping.embedding.graph.nodes}
                    n / {mapping.embedding.graph.edges}e
                  </span>
                </div>
                <EmbeddingScatter points={mapping.embedding.points} rows={allMapRows} />
              </div>
              <div className="lg:col-span-7 min-w-0">
                <div className="flex items-center justify-between mb-2">
                  <div className="label-caps">Rule bindings</div>
                  <span className="text-[10.5px] text-ink-400 tabular-nums">{mapping.rule_bindings.length}</span>
                </div>
                <div className="glass-inset rounded-xl max-h-[340px] overflow-auto divide-y divide-ink/[0.05]">
                  {mapping.rule_bindings.map((b, i) => (
                    <div key={`${b.canonical}-${b.rule_path}-${i}`} className="px-3 py-2 flex items-center gap-2 text-[11px]">
                      <span className="font-mono text-ink truncate">{b.canonical}</span>
                      <ArrowRight className="w-3 h-3 text-ink-300 shrink-0" />
                      <span className="font-mono text-brand-700 truncate">{b.rule_path}</span>
                      <span className="ml-auto shrink-0 text-ink-500">{sanitize(b.constraint)}</span>
                      <StatusPill tone="slate">{OPERATION_LABEL[b.operation] ?? b.operation}</StatusPill>
                    </div>
                  ))}
                  {!mapping.rule_bindings.length && <div className="px-3 py-3 text-[11px] text-ink-400">—</div>}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="label-caps">
                  Field mapping · {OPERATION_LABEL[op]} · {dir === "request" ? "Request" : "Response"}
                </div>
                <span className="text-[10.5px] text-ink-400 tabular-nums">{mapRows.length}</span>
              </div>
              <div className="glass-inset rounded-xl max-h-[420px] overflow-auto">
                <table className="table-glass w-full text-[11px]">
                  <thead>
                    <tr>
                      <th className="text-left">Channel field</th>
                      <th className="text-left">Canonical field</th>
                      <th className="text-left">Transform</th>
                      <th className="text-left">Confidence</th>
                      <th className="text-left">Method</th>
                      <th className="text-left">Rule binding</th>
                      <th className="text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mapRows.map((r, i) => (
                      <tr key={`${r.channel_field}-${i}`}>
                        <td>
                          <div className="font-mono text-ink">
                            {r.channel_field}
                            {r.required && <span className="text-brand ml-0.5">*</span>}
                          </div>
                          <div className="text-[10px] text-ink-400">{r.channel_type}</div>
                        </td>
                        <td className="font-mono text-ink-700">{r.canonical_field ?? <span className="text-ink-300">—</span>}</td>
                        <td title={r.transform_detail ? sanitize(r.transform_detail) : undefined}>
                          <span className="font-mono text-[10.5px] rounded-md bg-white border border-ink/[0.06] px-1.5 py-0.5 text-ink-600">
                            {r.transform}
                          </span>
                        </td>
                        <td>
                          <ConfidenceBar value={r.confidence} />
                        </td>
                        <td>
                          <MethodPill m={r.method} />
                        </td>
                        <td className="font-mono text-[10.5px] text-brand-700">{r.rule_binding ?? <span className="text-ink-300">—</span>}</td>
                        <td>
                          <StatusPill tone={MAP_STATUS_TONE[r.status] ?? "slate"}>{humanize(r.status)}</StatusPill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </StepCard>

      {/* ============ 3 · Adapter code ============ */}
      <StepCard
        n={3}
        title="Adapter code"
        icon={Code2}
        enabled={!!mapping}
        done={!!gen}
        lockedHint="Requires step 2"
        badge={agentChip("coder")}
        actions={
          <button type="button" className="btn-primary" onClick={() => void doGenerate()} disabled={!!busy.gen || autoRunning}>
            {busy.gen ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cpu className="w-4 h-4" />}
            {busy.gen ? "Generating…" : "Generate adapter"}
          </button>
        }
      >
        <ErrorAlert message={errs.gen} className="mb-3" />
        {busy.gen ? (
          <Skeleton className="h-80 w-full" />
        ) : gen ? (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-9 min-w-0">
              <CodeViewer key={gen.adapter_id + gen.files.length} files={gen.files} />
            </div>
            <div className="xl:col-span-3 space-y-3">
              <div>
                <div className="label-caps mb-1.5">Entrypoints</div>
                <div className="space-y-1.5">
                  {gen.entrypoints.map((e) => (
                    <div key={`${e.method}-${e.path}`} className="glass-inset rounded-xl px-3 py-2">
                      <div className="flex items-center gap-2">
                        <StatusPill tone="indigo">{e.method}</StatusPill>
                        <span className="text-[11px] font-semibold text-ink">{OPERATION_LABEL[e.operation] ?? e.operation}</span>
                        <span className="ml-auto">
                          <CopyButton text={e.path} />
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[10.5px] text-ink-600 break-all">{e.path}</div>
                    </div>
                  ))}
                  {!gen.entrypoints.length && <div className="text-[11px] text-ink-400">—</div>}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <MiniStat label="Files" value={gen.files.length} />
                <MiniStat label="Lines" value={gen.files.reduce((a, f) => a + (f.lines ?? 0), 0)} />
              </div>
              <div className="glass-inset rounded-xl px-3 py-2 text-[11px]">
                <div className="label-caps">Rules hash</div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <Lock className="w-3 h-3 text-ink-500" />
                  <span className="font-mono text-ink">{shortHash(gen.rules_hash, 16)}</span>
                  {spec && gen.rules_hash === spec.rules_hash && (
                    <StatusPill tone="emerald" className="ml-auto">
                      Match
                    </StatusPill>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <EmptyState icon={Code2} title="No adapter generated" />
        )}
      </StepCard>

      {/* ============ 4 · Test & simulate ============ */}
      <StepCard
        n={4}
        title="Test & simulate"
        icon={FlaskConical}
        enabled={!!gen}
        done={!!test}
        lockedHint="Requires step 3"
        badge={agentChip("tester")}
        actions={
          <button type="button" className="btn-primary" onClick={() => void doTest()} disabled={!!busy.test || autoRunning}>
            {busy.test ? <Loader2 className="w-4 h-4 animate-spin" /> : <FlaskConical className="w-4 h-4" />}
            {busy.test ? "Testing…" : "Run tests"}
          </button>
        }
      >
        <ErrorAlert message={errs.test} className="mb-3" />
        {busy.test ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Skeleton className="lg:col-span-4 h-72" />
            <Skeleton className="lg:col-span-8 h-72" />
          </div>
        ) : test ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 space-y-4">
              <div className="glass-inset rounded-2xl p-4 flex items-center gap-4">
                <RadialGauge
                  value={test.confidence.score}
                  size={132}
                  label="Confidence"
                  sublabel={`Grade ${test.confidence.grade}`}
                  format={(v) => v.toFixed(1)}
                  from={test.confidence.score >= threshold ? "#34D399" : "#FBBF24"}
                  to={test.confidence.score >= threshold ? EMERALD : AMBER}
                />
                <div className="grid grid-cols-2 gap-2 flex-1">
                  <MiniStat label="Total" value={test.summary.total} />
                  <MiniStat label="Pass rate" value={`${test.summary.pass_rate.toFixed(1)}%`} tone={BRAND} />
                  <MiniStat label="Passed" value={test.summary.passed} tone={EMERALD} />
                  <MiniStat label="Failed" value={test.summary.failed} tone={test.summary.failed ? CORAL : INK} />
                </div>
              </div>
              <div>
                <div className="label-caps mb-2">Score components</div>
                <HBarList
                  max={100}
                  format={(v) => v.toFixed(1)}
                  items={test.confidence.components.map((c, i) => ({
                    label: `${sanitize(c.label)} · ${(c.weight * 100).toFixed(0)}%`,
                    value: c.value,
                    color: [BRAND, AQUA, VIOLET, INK, EMERALD][i % 5],
                  }))}
                />
              </div>
            </div>

            <div className="lg:col-span-8 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap gap-1.5">
                  {(["all", ...testCategories] as Array<"all" | TestCategory>).map((c) => {
                    const on = catFilter === c;
                    const bc = c === "all" ? null : test.summary.by_category[c];
                    const tot = c === "all" ? test.summary.total : bc?.total ?? test.cases.filter((x) => x.category === c).length;
                    const pas =
                      c === "all" ? test.summary.passed : bc?.passed ?? test.cases.filter((x) => x.category === c && x.passed).length;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCatFilter(c)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          on ? "bg-ink text-white border-ink" : "bg-white/70 text-ink-600 border-ink/[0.08] hover:border-brand/40"
                        }`}
                      >
                        {c === "all" ? "All" : CATEGORY_LABEL[c] ?? humanize(c)}
                        <span className={`ml-1.5 tabular-nums ${on ? "text-white/70" : "text-ink-400"}`}>
                          {pas}/{tot}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-ink-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={failedOnly}
                    onChange={(e) => setFailedOnly(e.target.checked)}
                    className="accent-[#DC2626]"
                  />
                  Failed only
                </label>
              </div>
              <div className="glass-inset rounded-xl max-h-[460px] overflow-auto">
                <table className="table-glass w-full text-[11px]">
                  <thead>
                    <tr>
                      <th className="w-6" />
                      <th className="text-left">Case</th>
                      <th className="text-left">Category</th>
                      <th className="text-left">Op</th>
                      <th className="text-right">Expected</th>
                      <th className="text-right">Actual</th>
                      <th className="text-right">ms</th>
                      <th className="text-left">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleCases.map((c) => {
                      const open = !!expanded[c.id];
                      return (
                        <React.Fragment key={c.id}>
                          <tr
                            className="cursor-pointer"
                            onClick={() => setExpanded((m) => ({ ...m, [c.id]: !m[c.id] }))}
                          >
                            <td>
                              {open ? (
                                <ChevronDown className="w-3.5 h-3.5 text-ink-400" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-ink-400" />
                              )}
                            </td>
                            <td>
                              <div className="font-semibold text-ink">{sanitize(c.name)}</div>
                              <div className="font-mono text-[10px] text-ink-400">{c.id}</div>
                            </td>
                            <td>
                              <StatusPill tone="slate">{CATEGORY_LABEL[c.category] ?? humanize(c.category)}</StatusPill>
                            </td>
                            <td className="text-ink-500">{OPERATION_LABEL[c.operation] ?? c.operation}</td>
                            <td className="text-right font-mono tabular-nums">{c.expected}</td>
                            <td className="text-right font-mono tabular-nums">{c.actual}</td>
                            <td className="text-right tabular-nums text-ink-500">{Math.round(c.latency_ms)}</td>
                            <td>
                              {c.passed ? (
                                <StatusPill tone="emerald">Pass</StatusPill>
                              ) : (
                                <StatusPill tone="rose">Fail</StatusPill>
                              )}
                            </td>
                          </tr>
                          {open && (
                            <tr>
                              <td colSpan={8} className="!bg-lilac-50/60">
                                {c.detail && <div className="text-[11px] text-ink-600 mb-2">{sanitize(c.detail)}</div>}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  <div>
                                    <div className="label-caps mb-1">Request</div>
                                    <JsonBlock value={c.request} maxH="max-h-[240px]" />
                                  </div>
                                  <div>
                                    <div className="label-caps mb-1">Response</div>
                                    <JsonBlock value={c.response} maxH="max-h-[240px]" />
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                    {!visibleCases.length && (
                      <tr>
                        <td colSpan={8} className="text-center text-ink-400 py-4">
                          —
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <EmptyState icon={FlaskConical} title="Tests not run" />
        )}

        {/* Simulator */}
        <div className="mt-5 glass-inset rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-brand" />
              <span className="text-[13px] font-semibold text-ink">Simulator</span>
              {adapterId && <span className="font-mono text-[10.5px] text-ink-400">{adapterId}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <OpToggle
                value={simOp}
                onChange={(o) => {
                  setSimOp(o);
                  setSimResp(null);
                  void loadExample(o, adapterId);
                }}
              />
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void loadExample(simOp, adapterId)}
                disabled={!!busy.example}
              >
                {busy.example ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Example
              </button>
              <button type="button" className="btn-dark" onClick={() => void doSimulate()} disabled={!!busy.sim}>
                {busy.sim ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send
              </button>
            </div>
          </div>
          <ErrorAlert message={errs.sim || errs.example} className="mb-3" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="min-w-0">
              <div className="label-caps mb-1">Channel payload · {OPERATION_LABEL[simOp]}</div>
              <textarea
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                spellCheck={false}
                className="w-full h-[320px] rounded-xl border border-ink/[0.08] bg-white p-3 font-mono text-[11px] leading-relaxed text-ink-700 outline-none focus:border-brand/50 resize-y"
                placeholder="{ }"
              />
            </div>
            <div className="min-w-0">
              {busy.sim ? (
                <Skeleton className="h-[320px] w-full" />
              ) : simResp ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone={simResp.status_code < 300 ? "emerald" : simResp.status_code < 500 ? "amber" : "rose"}>
                      HTTP {simResp.status_code}
                    </StatusPill>
                    <StatusPill tone={(simResp.headers["X-PAS-Mode"] ?? simResp.pas_mode) === "LIVE" ? "emerald" : "amber"}>
                      X-PAS-Mode · {simResp.headers["X-PAS-Mode"] ?? simResp.pas_mode}
                    </StatusPill>
                    <span className="text-[11px] text-ink-400 tabular-nums flex items-center gap-1">
                      <Timer className="w-3 h-3" /> {Math.round(simResp.latency_ms)} ms
                    </span>
                  </div>
                  <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1">
                    {simResp.trace.map((t, i) => (
                      <React.Fragment key={`${t.step}-${i}`}>
                        <div
                          className={`min-w-[118px] flex-1 rounded-xl border px-2.5 py-1.5 bg-white ${
                            t.ok ? "border-ink/[0.06]" : "border-coral/40"
                          }`}
                          title={sanitize(t.detail)}
                        >
                          <div className="flex items-center gap-1 text-[10.5px] font-semibold text-ink">
                            {t.ok ? (
                              <CheckCircle2 className="w-3 h-3 text-mint" />
                            ) : (
                              <XCircle className="w-3 h-3 text-coral" />
                            )}
                            {humanize(t.step)}
                          </div>
                          <div className="text-[10px] text-ink-400 tabular-nums">{t.ms.toFixed(1)} ms</div>
                          <div className="text-[10px] text-ink-500 truncate">{sanitize(t.detail)}</div>
                        </div>
                        {i < simResp.trace.length - 1 && (
                          <div className="flex items-center">
                            <ArrowRight className="w-3 h-3 text-ink-300" />
                          </div>
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 gap-1 text-[10.5px]">
                    {Object.entries(simResp.headers).map(([k, v]) => (
                      <div key={k} className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-ink-500 shrink-0">{k}</span>
                        <span className="font-mono text-ink truncate">{sanitize(v)}</span>
                      </div>
                    ))}
                  </div>
                  <JsonBlock value={simResp.body} maxH="max-h-[220px]" />
                </div>
              ) : (
                <EmptyState icon={Send} title="No response" />
              )}
            </div>
          </div>
        </div>
      </StepCard>

      {/* ============ 5 · Deploy ============ */}
      <StepCard
        n={5}
        title="Deploy"
        icon={Rocket}
        enabled={!!test}
        done={deploy?.status === "LIVE"}
        lockedHint="Requires step 4"
        badge={agentChip("deployer")}
        actions={
          <>
            <button type="button" className="btn-primary" onClick={() => void doDeploy()} disabled={!!busy.deploy || autoRunning}>
              {busy.deploy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
              {busy.deploy ? "Deploying…" : "Deploy"}
            </button>
            {onOpenLauncher && (
              <button type="button" className="btn-dark" onClick={onOpenLauncher}>
                <Globe className="w-4 h-4" /> Open Channel Distribution Launcher
              </button>
            )}
          </>
        }
      >
        <div className="glass-inset rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-brand" />
              <span className="text-[12.5px] font-semibold text-ink">Deploy gate</span>
            </div>
            <div className="flex items-center gap-2 text-[11.5px]">
              <span className="tabular-nums font-semibold text-ink">{score !== null ? score.toFixed(1) : "—"}</span>
              <span className="text-ink-400">/ threshold {threshold}</span>
              {score !== null &&
                (score >= threshold ? <StatusPill tone="emerald">Pass</StatusPill> : <StatusPill tone="rose">Below</StatusPill>)}
            </div>
          </div>
          <div className="relative h-2.5 rounded-full bg-lilac">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${Math.max(0, Math.min(100, score ?? 0))}%`,
                background: score !== null && score >= threshold ? EMERALD : AMBER,
              }}
            />
            <div
              className="absolute -top-1 h-[18px] w-0.5 rounded bg-ink"
              style={{ left: `${Math.max(0, Math.min(100, threshold))}%` }}
              title={`Threshold ${threshold}`}
            />
          </div>
        </div>

        <ErrorAlert message={errs.deploy} className="mt-3" />

        {busy.deploy ? (
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        ) : deploy ? (
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 animate-fade-up">
            <div className="lg:col-span-4 space-y-3">
              <div className="glass-inset rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <StatusPill tone={deploy.status === "LIVE" ? "emerald" : "rose"} pulse={deploy.status === "LIVE"}>
                    {deploy.status}
                  </StatusPill>
                  <span className="font-mono text-[10.5px] text-ink-400">{deploy.deployment_id}</span>
                </div>
                <div className="text-[11px]">
                  <div className="label-caps">Gateway</div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="font-mono text-ink break-all">{deploy.gateway.url}</span>
                    <StatusPill tone={deploy.gateway.healthy ? "emerald" : "amber"}>
                      {deploy.gateway.healthy ? "Healthy" : "Degraded"}
                    </StatusPill>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <a href={deploy.gateway.docs_url} target="_blank" rel="noreferrer" className="btn-ghost">
                    <ExternalLink className="w-3.5 h-3.5" /> API docs
                  </a>
                  <CopyButton text={deploy.gateway.url} label="Copy URL" />
                </div>
                <div className="text-[10.5px] text-ink-400 flex items-center gap-1.5">
                  <Lock className="w-3 h-3" /> sha256 {shortHash(deploy.rules_hash, 12)}
                </div>
              </div>
            </div>
            <div className="lg:col-span-5 min-w-0">
              <div className="label-caps mb-1.5">Endpoints</div>
              <div className="space-y-1.5">
                {deploy.endpoints.map((e) => (
                  <div key={e.url} className="glass-inset rounded-xl px-3 py-2 flex items-center gap-2 min-w-0">
                    <StatusPill tone="indigo">{e.method}</StatusPill>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-ink">{OPERATION_LABEL[e.operation] ?? e.operation}</div>
                      <div className="font-mono text-[10.5px] text-ink-600 truncate" title={e.url}>
                        {e.url}
                      </div>
                    </div>
                    <CopyButton text={e.url} />
                  </div>
                ))}
                {!deploy.endpoints.length && <div className="text-[11px] text-ink-400">—</div>}
              </div>
            </div>
            <div className="lg:col-span-3 min-w-0">
              <div className="label-caps mb-1.5">Smoke</div>
              <div className="space-y-1.5">
                {deploy.smoke.map((s, i) => (
                  <div key={`${s.operation}-${i}`} className="glass-inset rounded-xl px-3 py-2 flex items-center gap-2">
                    {s.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-mint" /> : <XCircle className="w-3.5 h-3.5 text-coral" />}
                    <span className="text-[11px] font-semibold text-ink">{OPERATION_LABEL[s.operation] ?? s.operation}</span>
                    <span className="ml-auto font-mono text-[10.5px] text-ink-600">{s.status_code}</span>
                    <span className="text-[10.5px] text-ink-400 tabular-nums">{Math.round(s.latency_ms)} ms</span>
                  </div>
                ))}
                {!deploy.smoke.length && <div className="text-[11px] text-ink-400">—</div>}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <EmptyState icon={Rocket} title="Not deployed" />
          </div>
        )}
      </StepCard>
    </div>
  );
}

