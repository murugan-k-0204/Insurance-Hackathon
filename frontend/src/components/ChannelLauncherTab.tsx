"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  ClipboardCheck,
  Copy,
  FlaskConical,
  Gauge,
  Grid3x3,
  History,
  Layers,
  Loader2,
  Lock,
  PlayCircle,
  Radio,
  RefreshCw,
  Rocket,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Wand2,
  Workflow,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { sanitize } from "@/lib/branding";
import {
  AnimatedNumber,
  BRAND,
  Donut,
  EmptyState,
  GlassCard,
  HBarList,
  Legend,
  SectionHeader,
  Skeleton,
  StatCard,
  StatusPill,
  SubTabs,
  type Tone,
} from "@/components/ui/glass";
import {
  getLauncherExample,
  getLauncherIntegrity,
  getLauncherOverview,
  invokeLauncher,
  listLauncherTestRuns,
  runLauncherSuite,
  type ChannelCode,
  type IntegrityResponse as LauncherIntegrity,
  type InvokeResponse as LauncherInvokeResult,
  type LauncherApi,
  type LauncherOverview,
  type MatrixCell as LauncherMatrixCell,
  type Operation,
  type ProductType,
  type TestCase as LauncherTestCase,
  type TestRunSummary,
} from "@/lib/adapterApi";

type LauncherTestRun = TestRunSummary & { cases?: LauncherTestCase[] };

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const EMERALD = "#00B884";
const EMERALD_TEXT = "#008A63";
const RED = "#E5484D";
const RED_TEXT = "#C9373C";

const CHANNELS: ReadonlyArray<{ code: ChannelCode; name: string }> = [
  { code: "policybazaar", name: "PolicyBazaar" },
  { code: "bancassurance", name: "Bancassurance" },
  { code: "d2c", name: "D2C" },
  { code: "acko", name: "Acko" },
];

const PRODUCTS: ReadonlyArray<{ code: ProductType; label: string }> = [
  { code: "TERM", label: "Term" },
  { code: "ULIP", label: "ULIP" },
  { code: "RETIREMENT", label: "Retirement" },
];

const OPERATIONS: ReadonlyArray<{ code: Operation; label: string }> = [
  { code: "quote", label: "Quote" },
  { code: "new_business", label: "New business" },
];

const REFRESH_MS = 15_000;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function errMsg(err: unknown, fallback: string): string {
  const m = (err as Error | undefined)?.message;
  return sanitize(m || fallback) || fallback;
}

function productLabel(code: string): string {
  return PRODUCTS.find((p) => p.code === code)?.label ?? sanitize(code);
}

function operationLabel(code: string): string {
  return OPERATIONS.find((o) => o.code === code)?.label ?? sanitize(code).replace(/_/g, " ");
}

function humanize(s: string): string {
  const t = sanitize(s).toLowerCase().replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${Math.round(v * 10) / 10}%`;
}

function fmtNum1(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${Math.round(v * 10) / 10}`;
}

function fmtTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function fmtUptime(s?: number | null): string {
  if (!s || s < 0) return "—";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function shortHash(h?: string | null): string {
  return h ? sanitize(h).slice(0, 10) : "—";
}

/** Sanitizes multi-line code/JSON while preserving indentation & newlines. */
function sanitizeCode(text: unknown): string {
  if (text === null || text === undefined) return "";
  return String(text)
    .split("\n")
    .map((line) => {
      const indent = line.match(/^\s*/)?.[0] ?? "";
      return indent + sanitize(line.slice(indent.length));
    })
    .join("\n");
}

function prettyJson(v: unknown): string {
  try {
    return sanitizeCode(JSON.stringify(v ?? {}, null, 2));
  } catch {
    return sanitizeCode(String(v));
  }
}

function statusCodeTone(code?: number | null): Tone {
  if (code === null || code === undefined) return "slate";
  return code >= 200 && code < 300 ? "emerald" : "rose";
}

function sourceMeta(source: string): { label: string; tone: Tone } {
  if (source === "TESTER_AGENT") return { label: "Tester agent", tone: "indigo" };
  if (source === "LAUNCHER") return { label: "Launcher", tone: "cyan" };
  if (source === "CONSOLE") return { label: "Console", tone: "slate" };
  return { label: humanize(source || "Run"), tone: "slate" };
}

function outcomeTone(outcome: string): Tone {
  if (outcome === "OK") return "emerald";
  if (outcome === "BLOCKED") return "indigo";
  return "rose";
}

/** Glass tile styling for each build status in the product × channel matrix. */
function cellStyle(status: string): { bg: string; border: string; text: string; label: string } {
  switch (status) {
    case "LIVE":
      return { bg: "rgba(0,184,132,0.10)", border: "rgba(0,184,132,0.32)", text: EMERALD_TEXT, label: "Live" };
    case "TESTED":
      return { bg: "rgba(41,82,255,0.13)", border: "rgba(41,82,255,0.30)", text: "#1B3AD4", label: "Tested" };
    case "GENERATED":
      return { bg: "rgba(41,82,255,0.08)", border: "rgba(41,82,255,0.20)", text: "#1E40EB", label: "Generated" };
    case "MAPPED":
      return { bg: "rgba(41,82,255,0.045)", border: "rgba(41,82,255,0.14)", text: "#2952FF", label: "Mapped" };
    case "BLOCKED":
      return { bg: "rgba(229,72,77,0.09)", border: "rgba(229,72,77,0.30)", text: RED_TEXT, label: "Blocked" };
    default:
      return { bg: "rgba(238,241,246,0.7)", border: "rgba(12,20,33,0.07)", text: "#7A869A", label: "Not started" };
  }
}

interface LauncherBundle {
  overview: LauncherOverview | null;
  runs: LauncherTestRun[] | null;
  integrity: LauncherIntegrity | null;
  errors: string[];
}

function fetchLauncherBundle(): Promise<LauncherBundle> {
  return Promise.allSettled([getLauncherOverview(), listLauncherTestRuns(50), getLauncherIntegrity()]).then(
    ([o, r, i]) => {
      const errors = Array.from(
        new Set(
          [o, r, i]
            .filter((x): x is PromiseRejectedResult => x.status === "rejected")
            .map((x) => errMsg(x.reason, "Launcher unavailable"))
        )
      );
      return {
        overview: o.status === "fulfilled" ? o.value : null,
        runs: r.status === "fulfilled" ? r.value : null,
        integrity: i.status === "fulfilled" ? i.value : null,
        errors,
      };
    }
  );
}

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */

function CardTitle({ icon: Icon, label, right }: { icon?: LucideIcon; label: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && (
          <div className="h-7 w-7 rounded-xl bg-brand-50 flex items-center justify-center shrink-0">
            <Icon className="w-3.5 h-3.5 text-brand" />
          </div>
        )}
        <h3 className="text-[13px] font-semibold text-ink tracking-tight truncate">{label}</h3>
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

function ErrorAlert({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      className="glass rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 border"
      style={{ borderColor: "rgba(229,72,77,0.28)", background: "rgba(229,72,77,0.06)" }}
      role="alert"
    >
      <XCircle className="w-4 h-4 shrink-0" style={{ color: RED }} />
      <div className="text-[11.5px] font-medium flex-1 min-w-0 truncate" style={{ color: RED_TEXT }}>
        {sanitize(message)}
      </div>
      {onRetry && (
        <button onClick={onRetry} className="btn-ghost !py-1 !px-2.5 !text-[11px]">
          <RefreshCw className="w-3 h-3" /> Retry
        </button>
      )}
    </div>
  );
}

function LiveDot({ live, size = 10 }: { live: boolean; size?: number }) {
  const color = live ? EMERALD : RED;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {live && (
        <span
          className="absolute inline-flex h-full w-full rounded-full opacity-40 animate-ping"
          style={{ background: color, animationDuration: "2.2s" }}
        />
      )}
      <span
        className="relative inline-flex rounded-full"
        style={{
          width: size,
          height: size,
          background: color,
          boxShadow: live ? "0 0 0 3px rgba(0,184,132,0.16)" : "0 0 0 3px rgba(229,72,77,0.14)",
        }}
      />
    </span>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer whitespace-nowrap ${
        active
          ? "bg-brand text-white border-brand shadow-[0_6px_14px_-8px_rgba(41,82,255,0.9)]"
          : "bg-white text-ink-500 border-ink/10 hover:text-ink hover:border-brand/40"
      }`}
    >
      {children}
    </button>
  );
}

function PassFailPill({ passed }: { passed: boolean }) {
  return <StatusPill tone={passed ? "emerald" : "rose"}>{passed ? "Pass" : "Fail"}</StatusPill>;
}

function MethodTag({ method }: { method: string }) {
  return (
    <span className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide font-mono bg-brand-50 text-brand-700 border border-brand-200">
      {sanitize(method).toUpperCase()}
    </span>
  );
}

function CodeBlock({ text, maxH = "max-h-[300px]" }: { text: string; maxH?: string }) {
  return (
    <pre
      className={`glass-inset p-3 font-mono text-[11px] text-ink-700 overflow-auto leading-relaxed whitespace-pre ${maxH}`}
    >
      {text}
    </pre>
  );
}

function HashChip({ label, hash, ok }: { label: string; hash?: string | null; ok: boolean | null }) {
  const color = ok === null ? "#7A869A" : ok ? EMERALD : RED;
  const Icon = ok === null ? CircleDashed : ok ? CheckCircle2 : XCircle;
  return (
    <div className="glass-inset px-2 py-1 flex items-center gap-1.5 min-w-0">
      <Icon className="w-3 h-3 shrink-0" style={{ color }} />
      <div className="min-w-0">
        <div className="text-[8.5px] font-semibold uppercase tracking-[0.12em] text-ink-400 leading-none">{label}</div>
        <div className="font-mono text-[10.5px] text-ink truncate leading-tight mt-0.5">{hash ? shortHash(hash) : "—"}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

type ResultFilter = "all" | "passed" | "failed";
type RespTab = "body" | "headers" | "curl";

export function ChannelLauncherTab({ onOpenWorkbench }: { onOpenWorkbench?: () => void }) {
  /* ------------------------------ Data state ------------------------------ */
  const [overview, setOverview] = useState<LauncherOverview | null>(null);
  const [runsState, setRunsState] = useState<LauncherTestRun[] | null>(null);
  const [integrity, setIntegrity] = useState<LauncherIntegrity | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [suiteRunning, setSuiteRunning] = useState(false);
  const [suiteResult, setSuiteResult] = useState<{ runs: number; passed: number; total: number; ms: number } | null>(
    null
  );
  const [suiteError, setSuiteError] = useState<string | null>(null);

  /* ------------------------------ Filters --------------------------------- */
  const [fChannel, setFChannel] = useState<ChannelCode | "all">("all");
  const [fProduct, setFProduct] = useState<ProductType | "all">("all");
  const [fResult, setFResult] = useState<ResultFilter>("all");
  const [expandedRun, setExpandedRun] = useState<string | null>(null);
  const [expandedCase, setExpandedCase] = useState<string | null>(null);

  /* ------------------------------ Console --------------------------------- */
  const [cChannel, setCChannel] = useState<ChannelCode>("policybazaar");
  const [cProduct, setCProduct] = useState<ProductType>("TERM");
  const [cOperation, setCOperation] = useState<Operation>("quote");
  const [payloadText, setPayloadText] = useState("{\n}");
  const [invokeRes, setInvokeRes] = useState<LauncherInvokeResult | null>(null);
  const [invoking, setInvoking] = useState(false);
  const [exampleLoading, setExampleLoading] = useState(false);
  const [consoleError, setConsoleError] = useState<string | null>(null);
  const [respTab, setRespTab] = useState<RespTab>("body");
  const [copied, setCopied] = useState(false);
  const consoleRef = useRef<HTMLDivElement>(null);

  const [ledgerAll, setLedgerAll] = useState(false);

  /* ------------------------------ Loading --------------------------------- */
  const applyBundle = useCallback((b: LauncherBundle) => {
    if (b.overview) setOverview(b.overview);
    if (b.runs) setRunsState(b.runs);
    if (b.integrity) setIntegrity(b.integrity);
    setLoadError(b.errors.length ? b.errors.join(" · ") : null);
    setLoaded(true);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetchLauncherBundle().then((b) => {
        if (alive) applyBundle(b);
      });
    };
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [applyBundle]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchLauncherBundle()
      .then(applyBundle)
      .finally(() => setRefreshing(false));
  };

  const handleRunSuite = () => {
    setSuiteRunning(true);
    setSuiteError(null);
    setSuiteResult(null);
    runLauncherSuite()
      .then((res) => {
        const runs = res.runs ?? [];
        setSuiteResult({
          runs: runs.length,
          passed: runs.reduce((a, r) => a + (r.passed || 0), 0),
          total: runs.reduce((a, r) => a + (r.total || 0), 0),
          ms: res.elapsed_ms ?? 0,
        });
        setRunsState((prev) => {
          const ids = new Set(runs.map((r) => r.test_run_id));
          return [...runs, ...(prev ?? []).filter((r) => !ids.has(r.test_run_id))];
        });
        if (runs[0]) setExpandedRun(runs[0].test_run_id);
        return fetchLauncherBundle().then(applyBundle);
      })
      .catch((err: unknown) => setSuiteError(errMsg(err, "Test suite failed")))
      .finally(() => setSuiteRunning(false));
  };

  /* ------------------------------ Console actions ------------------------- */
  const loadExample = (ch: ChannelCode, pr: ProductType, op: Operation) => {
    setExampleLoading(true);
    setConsoleError(null);
    getLauncherExample(ch, pr, op)
      .then((r) => setPayloadText(JSON.stringify(r.payload ?? {}, null, 2)))
      .catch((err: unknown) => setConsoleError(errMsg(err, "Example unavailable")))
      .finally(() => setExampleLoading(false));
  };

  const selectTarget = (ch: ChannelCode, pr: ProductType, op: Operation) => {
    setCChannel(ch);
    setCProduct(pr);
    setCOperation(op);
    setInvokeRes(null);
    loadExample(ch, pr, op);
    consoleRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSend = () => {
    let payload: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(payloadText || "{}");
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        setConsoleError("Payload must be a JSON object");
        return;
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      setConsoleError("Invalid JSON payload");
      return;
    }
    setInvoking(true);
    setConsoleError(null);
    setCopied(false);
    invokeLauncher({ channel_code: cChannel, product_type: cProduct, operation: cOperation, payload })
      .then((res) => {
        setInvokeRes(res);
        setRespTab("body");
        return fetchLauncherBundle().then(applyBundle);
      })
      .catch((err: unknown) => setConsoleError(errMsg(err, "Request failed")))
      .finally(() => setInvoking(false));
  };

  const handleFormat = () => {
    try {
      setPayloadText(JSON.stringify(JSON.parse(payloadText || "{}"), null, 2));
      setConsoleError(null);
    } catch {
      setConsoleError("Invalid JSON payload");
    }
  };

  const handleCopyCurl = (text: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => setCopied(false));
  };

  /* ------------------------------ Derived --------------------------------- */
  const gateway = overview?.gateway;
  const kpis = overview?.kpis;
  const apis: LauncherApi[] = overview?.apis ?? [];
  const channelName = (code: string) =>
    sanitize(apis.find((a) => a.channel_code === code)?.channel_name) ||
    CHANNELS.find((c) => c.code === code)?.name ||
    sanitize(code);

  const apiGroups = CHANNELS.map((c) => ({
    code: c.code,
    name: channelName(c.code),
    apis: apis.filter((a) => a.channel_code === c.code),
  })).concat(
    Array.from(new Set(apis.map((a) => a.channel_code)))
      .filter((code) => !CHANNELS.some((c) => c.code === code))
      .map((code) => ({ code: code as ChannelCode, name: channelName(code), apis: apis.filter((a) => a.channel_code === code) }))
  );

  const matrixCell = (product: string, channel: string): LauncherMatrixCell | undefined =>
    overview?.matrix?.find((r) => r.product_type === product)?.cells.find((c) => c.channel_code === channel);

  const allRuns: LauncherTestRun[] = [...(runsState ?? overview?.latest_tests ?? [])].sort(
    (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)
  );
  const filteredRuns = allRuns.filter(
    (r) =>
      (fChannel === "all" || r.channel_code === fChannel) &&
      (fProduct === "all" || r.product_type === fProduct) &&
      (fResult === "all" || (fResult === "passed" ? r.failed === 0 : r.failed > 0))
  );
  const totPassed = filteredRuns.reduce((a, r) => a + (r.passed || 0), 0);
  const totFailed = filteredRuns.reduce((a, r) => a + (r.failed || 0), 0);
  const totCases = totPassed + totFailed;
  const channelBars = CHANNELS.map((c) => {
    const rs = filteredRuns.filter((r) => r.channel_code === c.code);
    const passed = rs.reduce((a, r) => a + (r.passed || 0), 0);
    const total = rs.reduce((a, r) => a + (r.total || 0), 0);
    const rate = total ? (passed / total) * 100 : 0;
    return {
      label: channelName(c.code),
      value: rate,
      color: total === 0 ? "#C2CCDB" : rate >= 100 ? EMERALD : rate >= 80 ? BRAND : RED,
      sublabel: total ? `${passed}/${total} cases · ${rs.length} runs` : "No runs",
    };
  });

  const integ = integrity ?? null;
  const integSummary = integrity
    ? { verified: integrity.verified, rule_overwrites: integrity.rule_overwrites, write_attempts_blocked: integrity.write_attempts_blocked }
    : overview?.integrity
      ? {
          verified: overview.integrity.verified,
          rule_overwrites: overview.integrity.rule_overwrites,
          write_attempts_blocked: overview.integrity.write_attempts_blocked,
        }
      : null;
  const overwrites = integSummary?.rule_overwrites ?? kpis?.rule_overwrites ?? 0;
  const integrityOk = integSummary ? integSummary.verified && integSummary.rule_overwrites === 0 : overwrites === 0;
  const ledger = [...(integ?.ledger ?? [])].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  const ledgerShown = ledgerAll ? ledger : ledger.slice(0, 12);

  const selectedApi = apis.find(
    (a) => a.channel_code === cChannel && a.product_type === cProduct && a.operation === cOperation
  );
  const pasMode = invokeRes ? sanitize(invokeRes.headers?.["X-PAS-Mode"] ?? invokeRes.headers?.["x-pas-mode"] ?? invokeRes.pas_mode) : "";

  const nothingDeployed =
    loaded && !!overview && (kpis?.live_apis ?? 0) === 0 && (kpis?.adapters_live ?? 0) === 0 && !apis.some((a) => a.live);

  /* ------------------------------ Header ---------------------------------- */
  const gatewayPill = !overview ? (
    <StatusPill tone="slate">Gateway unknown</StatusPill>
  ) : gateway?.healthy ? (
    <StatusPill tone="emerald" pulse>
      Gateway healthy
    </StatusPill>
  ) : (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10.5px] font-semibold whitespace-nowrap"
      style={{ background: "rgba(229,72,77,0.08)", borderColor: "rgba(229,72,77,0.3)", color: RED_TEXT }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: RED }} />
      Gateway down
    </span>
  );

  const header = (
    <SectionHeader
      icon={Rocket}
      eyebrow="Deployment agent"
      title="Channel Distribution Launcher"
      actions={
        <>
          {gatewayPill}
          <button onClick={handleRefresh} className="btn-ghost" disabled={refreshing} title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
          </button>
          {onOpenWorkbench && (
            <button onClick={onOpenWorkbench} className="btn-ghost">
              <Workflow className="w-3.5 h-3.5" /> Open Workbench
            </button>
          )}
          <button onClick={handleRunSuite} className="btn-primary" disabled={suiteRunning || !overview}>
            {suiteRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />}
            {suiteRunning ? "Running suite…" : "Run test suite"}
          </button>
        </>
      }
    />
  );

  const gatewayStrip = overview && (
    <GlassCard className="rounded-2xl px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2">
      <div className="flex items-center gap-2 min-w-0">
        <Server className="w-4 h-4 text-brand shrink-0" />
        <span className="label-caps">Gateway</span>
        <span className="font-mono text-[12px] text-ink truncate">{sanitize(gateway?.url) || "—"}</span>
      </div>
      <div className="flex items-center gap-1.5 text-[11.5px] text-ink-500">
        <Activity className="w-3.5 h-3.5" /> Uptime
        <span className="font-semibold text-ink tabular-nums">{fmtUptime(gateway?.uptime_s)}</span>
      </div>
      <div className="flex items-center gap-1.5 text-[11.5px] text-ink-500">
        <Layers className="w-3.5 h-3.5" /> Adapters loaded
        <span className="font-semibold text-ink tabular-nums">{gateway?.adapters_loaded ?? 0}</span>
      </div>
      {gateway?.docs_url && (
        <a
          href={gateway.docs_url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-1.5 text-[12px] font-semibold text-brand hover:text-brand-700"
        >
          <BookOpen className="w-3.5 h-3.5" /> API docs <ArrowRight className="w-3 h-3" />
        </a>
      )}
    </GlassCard>
  );

  /* ------------------------------ Loading / empty ------------------------- */
  if (!loaded) {
    return (
      <div className="space-y-5">
        {header}
        <Skeleton className="h-[52px] rounded-2xl" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-[104px] rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <Skeleton className="h-[360px] xl:col-span-7 rounded-3xl" />
          <Skeleton className="h-[360px] xl:col-span-5 rounded-3xl" />
        </div>
        <Skeleton className="h-[320px] rounded-3xl" />
      </div>
    );
  }

  if (!overview || nothingDeployed) {
    return (
      <div className="space-y-5 animate-fade-up">
        {header}
        {loadError && <ErrorAlert message={loadError} onRetry={handleRefresh} />}
        <GlassCard className="rounded-3xl p-6 flex flex-col items-center">
          <EmptyState
            icon={Rocket}
            title={overview ? "No channel APIs deployed" : "Launcher unavailable"}
            hint={overview ? "Deploy an adapter from the Workbench" : undefined}
          />
          {onOpenWorkbench && (
            <button onClick={onOpenWorkbench} className="btn-primary -mt-2">
              <Workflow className="w-3.5 h-3.5" /> Open Workbench
            </button>
          )}
        </GlassCard>
      </div>
    );
  }

  /* ------------------------------ Render ---------------------------------- */
  const responseHeaders = Object.entries(invokeRes?.headers ?? {});
  const curlText = sanitizeCode(invokeRes?.curl ?? "");

  return (
    <div className="space-y-5 animate-fade-up">
      {header}
      {gatewayStrip}

      {loadError && <ErrorAlert message={loadError} onRetry={handleRefresh} />}
      {suiteError && <ErrorAlert message={suiteError} />}
      {suiteResult && (
        <div
          className="glass rounded-2xl px-4 py-2.5 flex flex-wrap items-center gap-3 border"
          style={
            suiteResult.passed === suiteResult.total
              ? { borderColor: "rgba(0,184,132,0.28)", background: "rgba(0,184,132,0.06)" }
              : { borderColor: "rgba(229,72,77,0.28)", background: "rgba(229,72,77,0.05)" }
          }
        >
          {suiteResult.passed === suiteResult.total ? (
            <CheckCircle2 className="w-4 h-4" style={{ color: EMERALD }} />
          ) : (
            <XCircle className="w-4 h-4" style={{ color: RED }} />
          )}
          <span className="text-[12px] font-semibold text-ink">Suite complete</span>
          <span className="text-[11.5px] text-ink-500 tabular-nums">
            {suiteResult.runs} runs · {suiteResult.passed}/{suiteResult.total} passed ·{" "}
            {fmtPct(suiteResult.total ? (suiteResult.passed / suiteResult.total) * 100 : 0)} · {suiteResult.ms} ms
          </span>
          <button onClick={() => setSuiteResult(null)} className="ml-auto text-[11px] text-ink-400 hover:text-ink">
            Dismiss
          </button>
        </div>
      )}

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard
          label="Live APIs"
          value={kpis?.live_apis ?? 0}
          format={(v) => `${Math.round(v)}/${kpis?.total_apis ?? 0}`}
          icon={Radio}
          tone="emerald"
        />
        <StatCard label="Adapters live" value={kpis?.adapters_live ?? 0} icon={Rocket} tone="indigo" />
        <StatCard label="Tests run" value={kpis?.tests_run ?? 0} icon={FlaskConical} tone="indigo" />
        <StatCard
          label="Pass rate"
          value={kpis?.pass_rate ?? 0}
          format={(v) => `${v.toFixed(1)}%`}
          icon={ClipboardCheck}
          tone={(kpis?.pass_rate ?? 0) >= 90 ? "emerald" : "indigo"}
        />
        <StatCard
          label="Avg confidence"
          value={kpis?.avg_confidence ?? 0}
          format={(v) => v.toFixed(1)}
          icon={Gauge}
          tone="indigo"
        />
        <GlassCard hover className="relative overflow-hidden p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="label-caps">Rule overwrites</div>
            <div
              className="h-8 w-8 rounded-xl flex items-center justify-center"
              style={{ background: overwrites === 0 ? "rgba(0,184,132,0.1)" : "rgba(229,72,77,0.1)" }}
            >
              {overwrites === 0 ? (
                <ShieldCheck className="w-4 h-4" style={{ color: EMERALD }} />
              ) : (
                <ShieldAlert className="w-4 h-4" style={{ color: RED }} />
              )}
            </div>
          </div>
          <div
            className="mt-1.5 text-[26px] leading-tight font-semibold tracking-tight"
            style={{ color: overwrites === 0 ? EMERALD_TEXT : RED_TEXT }}
          >
            <AnimatedNumber value={overwrites} />
          </div>
          <div className="mt-0.5 text-[11px] text-ink-400">
            {integSummary ? `${integSummary.write_attempts_blocked} writes blocked` : "Rules locked"}
          </div>
        </GlassCard>
      </div>

      {/* Status board + matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <GlassCard className="xl:col-span-7 rounded-3xl p-5 space-y-4">
          <CardTitle
            icon={Radio}
            label="Channel API status"
            right={
              <div className="flex items-center gap-3 text-[11px] text-ink-500">
                <span className="flex items-center gap-1.5">
                  <LiveDot live size={8} /> Live
                </span>
                <span className="flex items-center gap-1.5">
                  <LiveDot live={false} size={8} /> Not live
                </span>
              </div>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {apiGroups.map((g) => {
              const liveCount = g.apis.filter((a) => a.live).length;
              return (
                <div key={g.code} className="glass-inset p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 px-1 pb-1">
                    <span className="text-[12.5px] font-semibold text-ink truncate">{g.name}</span>
                    <StatusPill tone={liveCount > 0 ? "emerald" : "slate"}>
                      {liveCount}/{g.apis.length} live
                    </StatusPill>
                  </div>
                  {g.apis.length === 0 && <div className="text-[11px] text-ink-400 px-1 py-2">No APIs</div>}
                  {g.apis.map((a) => {
                    const active =
                      a.channel_code === cChannel && a.product_type === cProduct && a.operation === cOperation;
                    return (
                      <button
                        key={`${a.product_type}-${a.operation}-${a.path}`}
                        onClick={() => selectTarget(a.channel_code, a.product_type, a.operation)}
                        className={`w-full text-left rounded-xl px-2.5 py-2 flex items-center gap-2.5 transition cursor-pointer border ${
                          active
                            ? "bg-white border-brand/40 shadow-[0_6px_16px_-10px_rgba(41,82,255,0.7)]"
                            : "bg-white/60 border-transparent hover:bg-white hover:border-ink/[0.08]"
                        }`}
                        title="Open in API console"
                      >
                        <LiveDot live={a.live} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11.5px] font-semibold text-ink">{productLabel(a.product_type)}</span>
                            <span className="text-[11px] text-ink-400">·</span>
                            <span className="text-[11px] text-ink-600">{operationLabel(a.operation)}</span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                            <MethodTag method={a.method} />
                            <span className="font-mono text-[10.5px] text-ink-500 truncate">{sanitize(a.path)}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className="text-[11px] font-semibold tabular-nums"
                            style={{
                              color:
                                a.last_status === null || a.last_status === undefined
                                  ? "#7A869A"
                                  : a.last_status >= 200 && a.last_status < 300
                                    ? EMERALD_TEXT
                                    : RED_TEXT,
                            }}
                          >
                            {a.last_status ?? "—"}
                          </div>
                          <div className="text-[10px] text-ink-400 tabular-nums">
                            {a.last_latency_ms !== null && a.last_latency_ms !== undefined
                              ? `${Math.round(a.last_latency_ms)} ms`
                              : "—"}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </GlassCard>

        <GlassCard className="xl:col-span-5 rounded-3xl p-5 space-y-4">
          <CardTitle icon={Grid3x3} label="Product × channel" />
          <div className="overflow-x-auto">
            <div className="min-w-[420px]">
              <div className="grid grid-cols-[76px_repeat(4,minmax(0,1fr))] gap-2 mb-2">
                <div />
                {CHANNELS.map((c) => (
                  <div key={c.code} className="text-[10.5px] font-semibold text-ink-500 text-center leading-tight break-words" title={channelName(c.code)}>
                    {channelName(c.code)}
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                {PRODUCTS.map((p) => (
                  <div key={p.code} className="grid grid-cols-[76px_repeat(4,minmax(0,1fr))] gap-2">
                    <div className="flex items-center text-[12px] font-semibold text-ink">{p.label}</div>
                    {CHANNELS.map((c) => {
                      const cell = matrixCell(p.code, c.code);
                      const status = cell?.status ?? "NOT_STARTED";
                      const st = cellStyle(status);
                      const clickable = status !== "NOT_STARTED";
                      return (
                        <button
                          key={c.code}
                          disabled={!clickable}
                          onClick={() => selectTarget(c.code, p.code, "quote")}
                          className={`rounded-2xl border px-2 py-2.5 text-center backdrop-blur-sm transition ${
                            clickable ? "cursor-pointer hover:-translate-y-0.5" : "cursor-default"
                          }`}
                          style={{ background: st.bg, borderColor: st.border }}
                          title={`${p.label} · ${channelName(c.code)}`}
                        >
                          <div className="flex items-center justify-center gap-1">
                            {status === "LIVE" && <LiveDot live size={6} />}
                            <span className="text-[10.5px] font-bold uppercase tracking-wide" style={{ color: st.text }}>
                              {st.label}
                            </span>
                          </div>
                          <div className="mt-1 text-[10px] text-ink-500 tabular-nums leading-tight">
                            <span title="Confidence">{fmtNum1(cell?.confidence)}</span>
                            <span className="text-ink-300"> · </span>
                            <span title="Pass rate">{fmtPct(cell?.pass_rate)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-1">
            {["LIVE", "TESTED", "GENERATED", "MAPPED", "BLOCKED", "NOT_STARTED"].map((s) => {
              const st = cellStyle(s);
              return (
                <span key={s} className="flex items-center gap-1.5 text-[10.5px] text-ink-500">
                  <span className="h-2.5 w-2.5 rounded-[4px] border" style={{ background: st.bg, borderColor: st.border }} />
                  {st.label}
                </span>
              );
            })}
            <span className="text-[10.5px] text-ink-400 ml-auto">Confidence · Pass rate</span>
          </div>
        </GlassCard>
      </div>

      {/* Test results dashboard */}
      <GlassCard className="rounded-3xl p-5 space-y-5">
        <CardTitle
          icon={FlaskConical}
          label="Test results"
          right={<span className="text-[11px] text-ink-400 tabular-nums">{filteredRuns.length} runs</span>}
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="label-caps mr-1">Channel</span>
            <Chip active={fChannel === "all"} onClick={() => setFChannel("all")}>
              All
            </Chip>
            {CHANNELS.map((c) => (
              <Chip key={c.code} active={fChannel === c.code} onClick={() => setFChannel(c.code)}>
                {channelName(c.code)}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="label-caps mr-1">Product</span>
            <Chip active={fProduct === "all"} onClick={() => setFProduct("all")}>
              All
            </Chip>
            {PRODUCTS.map((p) => (
              <Chip key={p.code} active={fProduct === p.code} onClick={() => setFProduct(p.code)}>
                {p.label}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="label-caps mr-1">Result</span>
            {(["all", "passed", "failed"] as const).map((r) => (
              <Chip key={r} active={fResult === r} onClick={() => setFResult(r)}>
                {r === "all" ? "All" : r === "passed" ? "All passed" : "Has failures"}
              </Chip>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 glass-inset p-4 flex items-center gap-5">
            <Donut
              size={132}
              thickness={16}
              segments={[
                { label: "Passed", value: totPassed, color: EMERALD },
                { label: "Failed", value: totFailed, color: RED },
              ]}
              centerValue={fmtPct(totCases ? (totPassed / totCases) * 100 : 0)}
              centerLabel="Pass rate"
            />
            <div className="flex-1 min-w-0">
              <Legend
                items={[
                  { label: "Passed", color: EMERALD, value: totPassed },
                  { label: "Failed", color: RED, value: totFailed },
                  { label: "Cases", color: "#C2CCDB", value: totCases },
                ]}
              />
            </div>
          </div>
          <div className="lg:col-span-8 glass-inset p-4">
            <div className="label-caps mb-3">Pass rate by channel</div>
            <HBarList items={channelBars} max={100} format={(v) => fmtPct(v)} />
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-ink/[0.06] bg-white/70">
          <table className="table-glass min-w-[720px]">
            <thead>
              <tr>
                <th className="w-8" />
                <th>Source</th>
                <th>Channel</th>
                <th>Product</th>
                <th>Passed</th>
                <th>Pass rate</th>
                <th>Run</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {filteredRuns.length === 0 && (
                <tr>
                  <td colSpan={8} className="!py-8 text-center text-ink-400">
                    No test runs
                  </td>
                </tr>
              )}
              {filteredRuns.map((r) => {
                const open = expandedRun === r.test_run_id;
                const src = sourceMeta(r.source);
                const cases: LauncherTestCase[] = r.cases ?? [];
                return (
                  <React.Fragment key={r.test_run_id}>
                    <tr
                      className="cursor-pointer"
                      onClick={() => {
                        setExpandedRun(open ? null : r.test_run_id);
                        setExpandedCase(null);
                      }}
                    >
                      <td>
                        {open ? (
                          <ChevronDown className="w-3.5 h-3.5 text-brand" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-ink-400" />
                        )}
                      </td>
                      <td>
                        <StatusPill tone={src.tone}>{src.label}</StatusPill>
                      </td>
                      <td className="font-semibold !text-ink">{channelName(r.channel_code)}</td>
                      <td>{productLabel(r.product_type)}</td>
                      <td className="tabular-nums">
                        <span className="font-semibold" style={{ color: r.failed > 0 ? RED_TEXT : EMERALD_TEXT }}>
                          {r.passed}
                        </span>
                        <span className="text-ink-400">/{r.total}</span>
                      </td>
                      <td className="tabular-nums">{fmtPct(r.pass_rate)}</td>
                      <td className="font-mono text-[10.5px] text-ink-500">{sanitize(r.test_run_id)}</td>
                      <td className="tabular-nums text-ink-500 whitespace-nowrap">{fmtTime(r.created_at)}</td>
                    </tr>
                    {open && (
                      <tr className="!bg-transparent hover:!bg-transparent">
                        <td colSpan={8} className="!p-0">
                          <div className="bg-lilac-50 px-4 py-3">
                            {cases.length === 0 ? (
                              <div className="text-[11.5px] text-ink-400 py-2">No case details</div>
                            ) : (
                              <div className="overflow-x-auto rounded-xl border border-ink/[0.06] bg-white">
                                <table className="table-glass min-w-[860px]">
                                  <thead>
                                    <tr>
                                      <th className="w-6" />
                                      <th>Case</th>
                                      <th>Category</th>
                                      <th>Name</th>
                                      <th>Expected</th>
                                      <th>Actual</th>
                                      <th>Result</th>
                                      <th>Latency</th>
                                      <th>PAS</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {cases.map((c) => {
                                      const key = `${r.test_run_id}:${c.id}:${c.operation}`;
                                      const copen = expandedCase === key;
                                      return (
                                        <React.Fragment key={key}>
                                          <tr className="cursor-pointer" onClick={() => setExpandedCase(copen ? null : key)}>
                                            <td>
                                              {copen ? (
                                                <ChevronDown className="w-3 h-3 text-brand" />
                                              ) : (
                                                <ChevronRight className="w-3 h-3 text-ink-400" />
                                              )}
                                            </td>
                                            <td className="font-mono text-[10.5px] !text-ink">{sanitize(c.id)}</td>
                                            <td>
                                              <StatusPill tone={c.category === "integrity" ? "emerald" : "slate"}>
                                                {humanize(c.category)}
                                              </StatusPill>
                                            </td>
                                            <td className="max-w-[260px] truncate" title={sanitize(c.name)}>
                                              {sanitize(c.name)}
                                            </td>
                                            <td className="font-mono text-[10.5px]">{sanitize(c.expected)}</td>
                                            <td
                                              className="font-mono text-[10.5px] font-semibold"
                                              style={{ color: c.passed ? EMERALD_TEXT : RED_TEXT }}
                                            >
                                              {sanitize(c.actual)}
                                            </td>
                                            <td>
                                              <PassFailPill passed={c.passed} />
                                            </td>
                                            <td className="tabular-nums">{Math.round(c.latency_ms ?? 0)} ms</td>
                                            <td>
                                              <StatusPill tone={c.pas_mode === "LIVE" ? "emerald" : "indigo"}>
                                                {humanize(c.pas_mode || "—")}
                                              </StatusPill>
                                            </td>
                                          </tr>
                                          {copen && (
                                            <tr className="hover:!bg-transparent">
                                              <td colSpan={9} className="!bg-lilac-50">
                                                {c.detail && (
                                                  <div className="text-[11px] text-ink-600 mb-2">{sanitize(c.detail)}</div>
                                                )}
                                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                                  <div>
                                                    <div className="label-caps mb-1.5">Request</div>
                                                    <CodeBlock text={prettyJson(c.request)} maxH="max-h-[240px]" />
                                                  </div>
                                                  <div>
                                                    <div className="label-caps mb-1.5">Response</div>
                                                    <CodeBlock text={prettyJson(c.response)} maxH="max-h-[240px]" />
                                                  </div>
                                                </div>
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
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Console + integrity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div ref={consoleRef} className="xl:col-span-7 scroll-mt-4">
          <GlassCard className="rounded-3xl p-5 space-y-4 h-full">
            <CardTitle
              icon={TerminalSquare}
              label="API console"
              right={
                selectedApi ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <LiveDot live={selectedApi.live} size={8} />
                    <MethodTag method={selectedApi.method} />
                    <span className="font-mono text-[10.5px] text-ink-500 truncate max-w-[220px]">
                      {sanitize(selectedApi.path)}
                    </span>
                  </div>
                ) : (
                  <StatusPill tone="slate">No route</StatusPill>
                )
              }
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="label-caps">Channel</span>
                <select
                  className="input-glass cursor-pointer"
                  value={cChannel}
                  onChange={(e) => {
                    setCChannel(e.target.value as ChannelCode);
                    setInvokeRes(null);
                  }}
                >
                  {CHANNELS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {channelName(c.code)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="label-caps">Product</span>
                <select
                  className="input-glass cursor-pointer"
                  value={cProduct}
                  onChange={(e) => {
                    setCProduct(e.target.value as ProductType);
                    setInvokeRes(null);
                  }}
                >
                  {PRODUCTS.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="label-caps">Operation</span>
                <select
                  className="input-glass cursor-pointer"
                  value={cOperation}
                  onChange={(e) => {
                    setCOperation(e.target.value as Operation);
                    setInvokeRes(null);
                  }}
                >
                  {OPERATIONS.map((o) => (
                    <option key={o.code} value={o.code}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="label-caps">Payload</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => loadExample(cChannel, cProduct, cOperation)}
                    className="btn-ghost !py-1.5 !px-3 !text-[11.5px]"
                    disabled={exampleLoading}
                  >
                    {exampleLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                    Load example
                  </button>
                  <button onClick={handleFormat} className="btn-ghost !py-1.5 !px-3 !text-[11.5px]">
                    <Sparkles className="w-3.5 h-3.5" /> Format
                  </button>
                </div>
              </div>
              <textarea
                value={payloadText}
                onChange={(e) => setPayloadText(e.target.value)}
                spellCheck={false}
                rows={12}
                className="input-glass font-mono !text-[11.5px] leading-relaxed resize-y min-h-[200px]"
                aria-label="JSON payload"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button onClick={handleSend} className="btn-primary" disabled={invoking}>
                {invoking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send
              </button>
              {invokeRes && (
                <>
                  <StatusPill tone={statusCodeTone(invokeRes.status_code)}>{invokeRes.status_code}</StatusPill>
                  <span className="text-[11.5px] text-ink-500 tabular-nums">{Math.round(invokeRes.latency_ms ?? 0)} ms</span>
                  {pasMode && (
                    <StatusPill tone={pasMode.toUpperCase() === "LIVE" ? "emerald" : "indigo"}>PAS {pasMode}</StatusPill>
                  )}
                  <span className="font-mono text-[10.5px] text-ink-400 truncate min-w-0 max-w-full">
                    {sanitize(invokeRes.url)}
                  </span>
                </>
              )}
            </div>

            {consoleError && <ErrorAlert message={consoleError} />}

            {invokeRes && (
              <div className="space-y-3 animate-fade-up">
                <SubTabs<RespTab>
                  tabs={[
                    { id: "body", label: "Response" },
                    { id: "headers", label: `Headers (${responseHeaders.length})` },
                    { id: "curl", label: "cURL" },
                  ]}
                  active={respTab}
                  onChange={setRespTab}
                />
                {respTab === "body" && <CodeBlock text={prettyJson(invokeRes.body)} maxH="max-h-[360px]" />}
                {respTab === "headers" && (
                  <div className="glass-inset p-3 space-y-1">
                    {responseHeaders.length === 0 && <div className="text-[11px] text-ink-400">No headers</div>}
                    {responseHeaders.map(([k, v]) => (
                      <div key={k} className="flex items-start gap-3 text-[11px] font-mono">
                        <span className="text-brand-700 shrink-0 min-w-[160px]">{sanitize(k)}</span>
                        <span className="text-ink-700 break-all">{sanitize(v)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {respTab === "curl" && (
                  <div className="relative">
                    <CodeBlock text={curlText || "—"} maxH="max-h-[260px]" />
                    {curlText && (
                      <button
                        onClick={() => handleCopyCurl(curlText)}
                        className="btn-ghost !py-1 !px-2.5 !text-[11px] absolute top-2 right-2"
                      >
                        {copied ? (
                          <CheckCircle2 className="w-3 h-3" style={{ color: EMERALD }} />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copied ? "Copied" : "Copy"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </GlassCard>
        </div>

        <GlassCard className="xl:col-span-5 rounded-3xl p-5 space-y-4">
          <CardTitle icon={Lock} label="Rule integrity" />
          <div
            className="rounded-2xl border px-4 py-3.5 flex items-center gap-3"
            style={
              integrityOk
                ? { background: "rgba(0,184,132,0.08)", borderColor: "rgba(0,184,132,0.3)" }
                : { background: "rgba(229,72,77,0.07)", borderColor: "rgba(229,72,77,0.3)" }
            }
          >
            <div
              className="h-10 w-10 rounded-2xl flex items-center justify-center shrink-0"
              style={{ background: integrityOk ? EMERALD : RED }}
            >
              {integrityOk ? <ShieldCheck className="w-5 h-5 text-white" /> : <ShieldAlert className="w-5 h-5 text-white" />}
            </div>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold tracking-tight" style={{ color: integrityOk ? EMERALD_TEXT : RED_TEXT }}>
                {integrityOk
                  ? "0 rule overwrites · all hashes verified"
                  : `${overwrites} rule overwrite${overwrites === 1 ? "" : "s"} · hash mismatch detected`}
              </div>
              <div className="text-[11px] text-ink-500 tabular-nums">
                {integSummary?.write_attempts_blocked ?? 0} write attempts blocked
                {overview.integrity?.checked_at ? ` · checked ${fmtTime(overview.integrity.checked_at)}` : ""}
              </div>
            </div>
          </div>

          {!integ && <Skeleton className="h-[160px] rounded-2xl" />}

          {integ && (
            <div className="space-y-3">
              {integ.products.length === 0 && <div className="text-[11.5px] text-ink-400">No product specs</div>}
              {integ.products.map((p) => (
                <div key={p.spec_id} className="glass-inset p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-ink truncate">
                        {sanitize(p.product_name) || productLabel(p.product_type)}
                      </div>
                      <div className="text-[10px] text-ink-400 font-mono truncate">{sanitize(p.spec_id)}</div>
                    </div>
                    <StatusPill tone={p.adapters.every((a) => a.match) ? "emerald" : "rose"}>
                      {productLabel(p.product_type)}
                    </StatusPill>
                  </div>
                  {p.adapters.length === 0 && <div className="text-[11px] text-ink-400">No adapters</div>}
                  {p.adapters.map((a) => (
                    <div key={a.adapter_id} className="space-y-1">
                      <div className="text-[10.5px] font-semibold text-ink-600">{channelName(a.channel_code)}</div>
                      <div className="flex items-center gap-1 min-w-0">
                        <div className="flex-1 min-w-0">
                          <HashChip label="Spec" hash={p.spec_hash} ok={true} />
                        </div>
                        <ArrowRight className="w-3 h-3 text-ink-300 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <HashChip label="Adapter" hash={a.adapter_hash} ok={a.match} />
                        </div>
                        <ArrowRight className="w-3 h-3 text-ink-300 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <HashChip
                            label="Deployed"
                            hash={a.deployed_hash}
                            ok={a.deployed_hash ? a.match : null}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ))}

              <div className="pt-1">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-brand" />
                    <span className="label-caps">Agent ledger</span>
                  </div>
                  {ledger.length > 12 && (
                    <button
                      onClick={() => setLedgerAll((v) => !v)}
                      className="text-[11px] font-semibold text-brand hover:text-brand-700"
                    >
                      {ledgerAll ? "Show recent" : `Show all ${ledger.length}`}
                    </button>
                  )}
                </div>
                {ledger.length === 0 ? (
                  <div className="text-[11.5px] text-ink-400">No ledger entries</div>
                ) : (
                  <ol className="relative max-h-[380px] overflow-y-auto pr-1">
                    {ledgerShown.map((e, i) => {
                      const tone = outcomeTone(e.outcome);
                      const dot = e.outcome === "OK" ? EMERALD : e.outcome === "BLOCKED" ? BRAND : RED;
                      return (
                        <li key={`${e.at}-${i}`} className="relative pl-5 pb-3 last:pb-0">
                          {i < ledgerShown.length - 1 && (
                            <span className="absolute left-[5px] top-3 bottom-0 w-px bg-ink/[0.08]" />
                          )}
                          <span
                            className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-white"
                            style={{ background: dot, boxShadow: `0 0 0 2px ${dot}22` }}
                          />
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[11.5px] font-semibold text-ink">
                              {sanitize(e.display_name) || humanize(e.agent)}
                            </span>
                            <span className="text-[11px] text-ink-600">{humanize(e.action)}</span>
                            <StatusPill tone={tone} className="ml-auto">
                              {e.outcome}
                            </StatusPill>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-ink-400 mt-0.5">
                            <span className="font-mono truncate max-w-[160px]">{sanitize(e.target)}</span>
                            <span className="font-mono">#{shortHash(e.rules_hash)}</span>
                            <span className="tabular-nums">{fmtTime(e.at)}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}

export default ChannelLauncherTab;
