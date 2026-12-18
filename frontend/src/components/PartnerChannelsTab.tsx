"use client";

import React, { useCallback, useEffect, useId, useState } from "react";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Code,
  Database,
  FileBadge,
  FileJson,
  FileText,
  Fingerprint,
  Gavel,
  Globe,
  IndianRupee,
  KeyRound,
  Landmark,
  Layers,
  Loader2,
  Network,
  PauseCircle,
  PlayCircle,
  Radio,
  RefreshCw,
  Server,
  Smartphone,
  Sparkles,
  Timer,
  Users,
  Wallet,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { apiFetch, formatINR } from "@/lib/api";
import { AGENT_FLEET, agentDisplayName, modelLabelFor, sanitize } from "@/lib/branding";
import {
  AgentCrew,
  AnimatedNumber,
  AQUA,
  BarChart,
  BRAND,
  CHART_COLORS,
  Donut,
  EmptyState,
  GlassCard,
  HBarList,
  INK,
  Legend,
  ModelBadge,
  MUTED,
  PipelineFlow,
  RadialGauge,
  SectionHeader,
  Skeleton,
  Sparkline,
  StatusPill,
  SubTabs,
  toneHex,
  type AgentState,
  type Tone,
} from "@/components/ui/glass";

interface ChannelInfo {
  channel_code: string;
  channel_type: string;
  partner_display_name: string;
  outside_in_source: string;
  auth_protocol: string;
  partner_api_token: string;
  kyc_rail: string;
  payment_rail: string;
  inferred_partner_stack: string;
  openapi_contract: Record<string, unknown>;
  payload_mapping: Record<string, unknown>;
  adapter_code_snippet: string;
  enabled_uins: string[];
  status: string;
  avg_latency_ms: number;
}

interface BoundPolicy {
  policy_number: string;
  proposal_number: string;
  uin: string;
  product_name: string;
  channel_code: string;
  customer_name: string;
  age: number;
  gender: string;
  sum_assured: number;
  base_annual_premium: number;
  gst_rate_pct: number;
  total_first_premium: number;
  underwriting_decision: string;
  pan_masked: string;
  aadhaar_masked: string;
  issued_at: string;
}

/* ------------------------------------------------------------------ */
/* Local helpers                                                       */
/* ------------------------------------------------------------------ */

const INTEGRATOR_AGENT = "Partner_Channel_Integrator";
const BINDING_AGENT = "Policy_Binding_Agent";
const CHANNEL_CREW = AGENT_FLEET.filter((a) => a.workspace === "channels");

const CHANNEL_ICON: Record<string, LucideIcon> = {
  aggregator: Globe,
  nbfc: Landmark,
  bancassurance: Building2,
  d2c: Smartphone,
  agency: Users,
};

function channelIcon(code: string): LucideIcon {
  return CHANNEL_ICON[code] ?? Radio;
}

function statusTone(status?: string): Tone {
  if (status === "INTEGRATED") return "emerald";
  if (status === "QUARANTINED") return "amber";
  return "slate";
}

/** Display label for a backend channel status (QUARANTINED → "On hold"). */
function statusLabel(status?: string): string {
  if (status === "INTEGRATED") return "Integrated";
  if (status === "QUARANTINED") return "On hold";
  const s = sanitize(status || "Pending").toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Edge colour in the network graphic. */
function edgeHex(status?: string): string {
  if (status === "INTEGRATED") return BRAND;
  if (status === "QUARANTINED") return toneHex("amber");
  return MUTED;
}

function latencyTone(ms: number): Tone {
  if (ms < 300) return "emerald";
  if (ms < 800) return "amber";
  return "rose";
}

function decisionTone(decision?: string): Tone {
  const d = (decision || "").toUpperCase();
  if (d.includes("DECLIN") || d.includes("REJECT")) return "rose";
  if (d.includes("REFER") || d.includes("PEND") || d.includes("MANUAL")) return "amber";
  if (d.includes("ACCEPT") || d.includes("APPROV") || d.includes("STP") || d.includes("STANDARD")) return "emerald";
  return "slate";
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

function flattenMapping(obj: Record<string, unknown> | null | undefined, prefix = "", depth = 0): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && depth < 2) {
      out.push(...flattenMapping(v as Record<string, unknown>, key, depth + 1));
    } else {
      out.push([key, Array.isArray(v) ? v.map((x) => String(x)).join(", ") : String(v)]);
    }
  }
  return out;
}

function fetchHubData(): Promise<[ChannelInfo[], BoundPolicy[]]> {
  return Promise.all([
    apiFetch<ChannelInfo[]>("/api/channels"),
    apiFetch<BoundPolicy[]>("/api/policies"),
  ]);
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** Small card heading used across the tab. */
function CardTitle({
  icon: Icon,
  label,
  right,
}: {
  icon?: LucideIcon;
  label: React.ReactNode;
  right?: React.ReactNode;
}) {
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

/* ------------------------------------------------------------------ */
/* Hub-and-spoke network graphic                                       */
/* ------------------------------------------------------------------ */

function HubSpokeNetwork({
  channels,
  selectedCode,
  policyCount,
  onSelect,
}: {
  channels: ChannelInfo[];
  selectedCode?: string;
  policyCount: Record<string, number>;
  onSelect: (code: string) => void;
}) {
  const uid = useId().replace(/[:«»]/g, "");
  const W = 680;
  const H = 390;
  const cx = W / 2;
  const cy = 192;
  const rx = 250;
  const ry = 132;
  const n = Math.max(1, channels.length);
  const amber = toneHex("amber");

  const nodes = channels.map((ch, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    return { ch, x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img" aria-label="Partner channel network">
      <defs>
        <radialGradient id={`${uid}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={BRAND} stopOpacity={0.1} />
          <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
        </radialGradient>
        <linearGradient id={`${uid}-core`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4B6FFF" />
          <stop offset="100%" stopColor="#1E40EB" />
        </linearGradient>
        {nodes.map(({ ch, x, y }, i) => (
          <linearGradient
            key={`grad-${ch.channel_code}`}
            id={`${uid}-edge-${i}`}
            gradientUnits="userSpaceOnUse"
            x1={x}
            y1={y}
            x2={cx}
            y2={cy}
          >
            <stop offset="0%" stopColor={AQUA} />
            <stop offset="100%" stopColor={BRAND} />
          </linearGradient>
        ))}
      </defs>

      {/* Decorative orbits */}
      <ellipse cx={cx} cy={cy} rx={rx + 34} ry={ry + 34} fill={`url(#${uid}-halo)`} />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(12,20,33,0.08)" strokeDasharray="2 6" />
      <ellipse cx={cx} cy={cy} rx={rx * 0.55} ry={ry * 0.55} fill="none" stroke="rgba(12,20,33,0.06)" strokeDasharray="2 6" />

      {/* Edges */}
      {nodes.map(({ ch, x, y }, i) => {
        const hex = edgeHex(ch.status);
        const selected = ch.channel_code === selectedCode;
        const integrated = ch.status === "INTEGRATED";
        const onHold = ch.status === "QUARANTINED";
        const inbound = `M${x.toFixed(1)},${y.toFixed(1)} L${cx},${cy}`;
        const mx = cx + (x - cx) * 0.52;
        const my = cy + (y - cy) * 0.52;
        const count = policyCount[ch.channel_code] ?? 0;
        const stroke = integrated ? `url(#${uid}-edge-${i})` : hex;
        return (
          <g key={`edge-${ch.channel_code}`}>
            <line
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke={hex}
              strokeOpacity={selected ? 0.14 : 0.06}
              strokeWidth={selected ? 12 : 8}
              strokeLinecap="round"
            />
            <line
              x1={x}
              y1={y}
              x2={cx}
              y2={cy}
              stroke={stroke}
              strokeWidth={selected ? 2.4 : 1.6}
              strokeDasharray={integrated ? "6 6" : onHold ? "2 7" : "4 4"}
              strokeLinecap="round"
              className={integrated ? "animate-dash" : ""}
            />
            {integrated &&
              ["0s", "1.3s"].map((begin) => (
                <circle key={begin} r={3} fill={AQUA} stroke="#fff" strokeWidth={1}>
                  <animateMotion dur="2.6s" repeatCount="indefinite" path={inbound} begin={begin} />
                </circle>
              ))}
            {onHold && (
              <g transform={`translate(${mx.toFixed(1)},${my.toFixed(1)})`}>
                <circle r={10} fill="#ffffff" stroke={amber} strokeWidth={1.5} />
                <path d="M-2.5,-4 L-2.5,4 M2.5,-4 L2.5,4" stroke={amber} strokeWidth={2} strokeLinecap="round" />
                <title>On hold</title>
              </g>
            )}
            {!onHold && count > 0 && (
              <g transform={`translate(${mx.toFixed(1)},${my.toFixed(1)})`}>
                <rect x={-23} y={-10} width={46} height={20} rx={10} fill="#ffffff" stroke="rgba(12,20,33,0.08)" />
                <text textAnchor="middle" y={3.5} fontSize={9.5} fontWeight={600} fill={INK}>
                  {count} pol
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* Core */}
      <g className="animate-spin-slow" style={{ transformOrigin: `${cx}px ${cy}px` }}>
        <circle cx={cx} cy={cy} r={68} fill="none" stroke={BRAND} strokeOpacity={0.3} strokeDasharray="3 7" />
      </g>
      <circle cx={cx} cy={cy} r={58} fill="#ffffff" stroke="rgba(41,82,255,0.18)" />
      <circle cx={cx} cy={cy} r={50} fill={`url(#${uid}-core)`} />
      <Database x={cx - 9} y={cy - 30} width={18} height={18} color="#ffffff" />
      <text x={cx} y={cy + 6} textAnchor="middle" fontSize={12.5} fontWeight={700} fill="#ffffff">
        TCS BaNCS
      </text>
      <text x={cx} y={cy + 20} textAnchor="middle" fontSize={8.5} fill="rgba(255,255,255,0.75)" letterSpacing="0.12em">
        CORE PAS
      </text>

      {/* Partner nodes */}
      {nodes.map(({ ch, x, y }) => {
        const tone = statusTone(ch.status);
        const dot = toneHex(tone);
        const selected = ch.channel_code === selectedCode;
        const Icon = channelIcon(ch.channel_code);
        return (
          <g
            key={`node-${ch.channel_code}`}
            role="button"
            tabIndex={0}
            aria-label={`Select ${ch.channel_code} channel`}
            onClick={() => onSelect(ch.channel_code)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(ch.channel_code);
              }
            }}
            className="cursor-pointer outline-none"
          >
            {selected && <circle cx={x} cy={y} r={42} fill="none" stroke={BRAND} strokeOpacity={0.35} strokeWidth={1.5} />}
            <circle cx={x} cy={y + 3} r={34} fill={BRAND} fillOpacity={0.06} />
            <circle
              cx={x}
              cy={y}
              r={34}
              fill="#ffffff"
              stroke={selected ? BRAND : "rgba(12,20,33,0.10)"}
              strokeWidth={selected ? 2.2 : 1.2}
              style={{ transition: "all 0.3s ease" }}
            />
            <circle cx={x + 24} cy={y - 24} r={5} fill={dot} stroke="#ffffff" strokeWidth={2} />
            <Icon x={x - 8} y={y - 23} width={16} height={16} color={selected ? BRAND : INK} />
            <text x={x} y={y + 6} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={INK} letterSpacing="0.06em">
              {ch.channel_code.toUpperCase()}
            </text>
            <text x={x} y={y + 18} textAnchor="middle" fontSize={8.5} fill={MUTED}>
              {Math.round(ch.avg_latency_ms || 0)} ms
            </text>
            <text
              x={x}
              y={y + 50}
              textAnchor="middle"
              fontSize={9.5}
              fill={selected ? INK : MUTED}
              fontWeight={selected ? 600 : 500}
            >
              {truncate(sanitize(ch.partner_display_name), 24)}
            </text>
            <title>{`${sanitize(ch.partner_display_name)} · ${statusLabel(ch.status)}`}</title>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

type CodeView = "adapter" | "mapping" | "contract";
type BindPhase = "idle" | "running" | "done" | "error";

export default function PartnerChannelsTab({
  initialChannel,
  onDataMutated,
}: {
  initialChannel?: string;
  onDataMutated: () => void;
}) {
  const [channels, setChannels] = useState<ChannelInfo[]>([]);
  const [selectedCode, setSelectedCode] = useState(initialChannel || "aggregator");
  const [policies, setPolicies] = useState<BoundPolicy[]>([]);
  const [synthesizing, setSynthesizing] = useState(false);
  const [binding, setBinding] = useState(false);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Presentation state
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [codeView, setCodeView] = useState<CodeView>("adapter");
  const [ledgerFilter, setLedgerFilter] = useState<"all" | "active">("all");
  const [bindPhase, setBindPhase] = useState<BindPhase>("idle");
  const [synthPhase, setSynthPhase] = useState<BindPhase>("idle");
  const [lastBind, setLastBind] = useState<{
    policy_number: string;
    total_first_premium: number;
    gst_rate_pct: number;
    channel_code: string;
  } | null>(null);

  // Channel bind form
  const [uin, setUin] = useState("122N153V02");
  const [customerName, setCustomerName] = useState("Vikramaditya Nair");
  const [age, setAge] = useState(33);
  const [gender, setGender] = useState("M");
  const [smoker, setSmoker] = useState(false);
  const [annualIncome, setAnnualIncome] = useState(2_200_000);
  const [sumAssured, setSumAssured] = useState(10_000_000);
  const [pan, setPan] = useState("BNZPN4419K");
  const [aadhaar, setAadhaar] = useState("881244907123");
  const [partnerRef, setPartnerRef] = useState("PB-QUOTE-884920");

  const applyHubData = useCallback(
    ([chList, polList]: [ChannelInfo[], BoundPolicy[]], targetChannel?: string) => {
      setChannels(chList);
      setPolicies(polList);
      if (targetChannel) setSelectedCode(targetChannel);
      setLoadError(null);
      setLoaded(true);
    },
    []
  );

  const loadAll = useCallback(
    async (targetChannel?: string) => {
      applyHubData(await fetchHubData(), targetChannel);
    },
    [applyHubData]
  );

  useEffect(() => {
    fetchHubData()
      .then((data) => applyHubData(data, initialChannel))
      .catch((err: unknown) => {
        setLoadError(sanitize((err as Error)?.message || "Partner gateway unreachable"));
        setLoaded(true);
      });
  }, [initialChannel, applyHubData]);

  const activeChannel = channels.find((c) => c.channel_code === selectedCode) || channels[0];

  const handleSelectChannel = (code: string) => {
    setSelectedCode(code);
    setBanner(null);
    setBindPhase("idle");
    setLastBind(null);
    if (code === "nbfc") {
      setUin("122N141V03");
      setSumAssured(3_500_000);
      setPartnerRef("LN-BAJAJ-992014");
    } else if (code === "bancassurance") {
      setUin("122N181V01");
      setSumAssured(2_500_000);
      setPartnerRef("CASA-HDFC-551902");
    } else if (code === "d2c") {
      setUin("122L149V02");
      setSumAssured(3_000_000);
      setPartnerRef("ABHA-91-4482-1190");
    } else if (code === "agency") {
      setUin("122B036V02");
      setSumAssured(5_000_000);
      setPartnerRef("POSP-IRDAI-77412");
    } else {
      setUin("122N153V02");
      setSumAssured(15_000_000);
      setPartnerRef("PB-LEAD-884920");
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    loadAll()
      .catch((err: unknown) => setLoadError(sanitize((err as Error)?.message)))
      .finally(() => setRefreshing(false));
  };

  const handleSynthesizeOutsideIn = async () => {
    if (!activeChannel) return;
    setSynthesizing(true);
    setSynthPhase("running");
    setBanner(null);
    try {
      await apiFetch(`/api/channels/${activeChannel.channel_code}/synthesize`, {
        method: "POST",
      });
      await loadAll();
      onDataMutated();
      setSynthPhase("done");
      setBanner({
        kind: "ok",
        text: `Adapter re-synthesized · ${agentDisplayName(INTEGRATOR_AGENT)} · ${modelLabelFor(
          INTEGRATOR_AGENT
        )} · ${sanitize(activeChannel.partner_display_name)}`,
      });
    } catch (err) {
      setSynthPhase("error");
      setBanner({ kind: "err", text: (err as Error).message });
    } finally {
      setSynthesizing(false);
    }
  };

  const handleUnquarantine = async () => {
    if (!activeChannel) return;
    setResuming(true);
    try {
      await apiFetch(`/api/channels/${activeChannel.channel_code}/unquarantine`, {
        method: "POST",
      });
      await loadAll();
      onDataMutated();
      setBindPhase("idle");
      setBanner({
        kind: "ok",
        text: `Channel '${activeChannel.channel_code}' resumed · Integrated`,
      });
    } catch (err) {
      setBanner({ kind: "err", text: `Resume failed: ${(err as Error).message}` });
    } finally {
      setResuming(false);
    }
  };

  const policyTermYears = uin === "122N141V03" ? 10 : 20;
  const pptYears = uin === "122N141V03" ? 5 : 10;

  const handleBindPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel) return;
    setBinding(true);
    setBindPhase("running");
    setBanner(null);
    try {
      const res = await apiFetch<{
        policy_number: string;
        total_first_premium: number;
        gst_rate_pct: number;
      }>(`/api/channels/${activeChannel.channel_code}/bind`, {
        method: "POST",
        body: JSON.stringify({
          uin,
          customer_name: customerName,
          age,
          gender,
          smoker,
          annual_income: annualIncome,
          sum_assured: sumAssured,
          pan,
          aadhaar,
          kyc_reference: `${activeChannel.channel_code.toUpperCase()}-KYC-${partnerRef}`,
          dpdp_consent_id: `DPDP-2026-${activeChannel.channel_code.toUpperCase()}-OK`,
          policy_term_years: policyTermYears,
          ppt_years: pptYears,
          channel_metadata: { partner_reference: partnerRef },
        }),
      });
      await loadAll();
      onDataMutated();
      setBindPhase("done");
      setLastBind({
        policy_number: res.policy_number,
        total_first_premium: res.total_first_premium,
        gst_rate_pct: res.gst_rate_pct,
        channel_code: activeChannel.channel_code,
      });
      setBanner({
        kind: "ok",
        text: `Policy ${res.policy_number} bound · ${formatINR(res.total_first_premium)} incl. ${res.gst_rate_pct}% GST`,
      });
    } catch (err) {
      setBindPhase("error");
      setBanner({ kind: "err", text: `Bind rejected: ${(err as Error).message}` });
    } finally {
      setBinding(false);
    }
  };

  /* ----------------------------- Derived data ----------------------------- */

  const isOnHold = activeChannel?.status === "QUARANTINED";
  const codes = Array.from(new Set([...channels.map((c) => c.channel_code), ...policies.map((p) => p.channel_code)]));
  const colorOf = (code: string) => CHART_COLORS[Math.max(0, codes.indexOf(code)) % CHART_COLORS.length];

  const byChannel = codes.map((code) => {
    const ps = policies.filter((p) => p.channel_code === code);
    return {
      code,
      count: ps.length,
      premium: ps.reduce((a, p) => a + (p.total_first_premium || 0), 0),
      sumAssured: ps.reduce((a, p) => a + (p.sum_assured || 0), 0),
    };
  });
  const policyCount: Record<string, number> = Object.fromEntries(byChannel.map((b) => [b.code, b.count]));

  const latencies = channels.map((c) => c.avg_latency_ms || 0);
  const avgLatency = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
  const maxLatency = Math.max(1, ...latencies);
  const integratedCount = channels.filter((c) => c.status === "INTEGRATED").length;
  const onHoldCount = channels.filter((c) => c.status === "QUARANTINED").length;
  const totalUins = new Set(channels.flatMap((c) => c.enabled_uins)).size;

  const sortedPolicies = [...policies].sort(
    (a, b) => (Date.parse(a.issued_at) || 0) - (Date.parse(b.issued_at) || 0)
  );
  const cumPremium = sortedPolicies.reduce<number[]>(
    (acc, p) => {
      acc.push(acc[acc.length - 1] + (p.total_first_premium || 0));
      return acc;
    },
    [0]
  );
  const totalPremium = cumPremium[cumPremium.length - 1] ?? 0;

  const decisionCounts = policies.reduce<Record<string, number>>((acc, p) => {
    const k = sanitize(p.underwriting_decision || "UNSPECIFIED") || "UNSPECIFIED";
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
  const decisionSegments = Object.entries(decisionCounts).map(([label, value], i) => {
    const tone = decisionTone(label);
    return { label, value, color: tone === "slate" ? CHART_COLORS[i % CHART_COLORS.length] : toneHex(tone) };
  });

  const ledgerRows =
    ledgerFilter === "active" && activeChannel
      ? policies.filter((p) => p.channel_code === activeChannel.channel_code)
      : policies;

  const mappingRows = activeChannel ? flattenMapping(activeChannel.payload_mapping).slice(0, 14) : [];
  const contract = activeChannel?.openapi_contract as { paths?: Record<string, unknown> } | undefined;
  const contractPaths = Object.keys(contract?.paths ?? {});

  const coverMultiple = annualIncome > 0 ? sumAssured / annualIncome : 0;

  const stepState = (i: number): "done" | "active" | "pending" | "error" => {
    if (isOnHold) return i === 0 ? "error" : "pending";
    if (bindPhase === "running") return i === 0 ? "done" : "active";
    if (bindPhase === "done") return "done";
    if (bindPhase === "error") return i === 0 ? "done" : "pending";
    return i === 0 ? "active" : "pending";
  };
  const bindSteps = [
    { label: "Quote", sub: truncate(partnerRef || "Partner ref", 16), icon: FileText },
    { label: "KYC", sub: truncate(sanitize(activeChannel?.kyc_rail) || "DPDP consent", 16), icon: Fingerprint },
    { label: "Payment", sub: truncate(sanitize(activeChannel?.payment_rail) || "Mandate", 16), icon: Wallet },
    { label: "Issue", sub: uin, icon: Gavel },
    { label: "Bound", sub: "Ledger", icon: Database },
  ].map((s, i) => ({ ...s, state: stepState(i) }));

  // Agent crew state derived from real UI state
  const integratorState: AgentState =
    synthPhase === "running"
      ? "running"
      : synthPhase === "error"
        ? "error"
        : synthPhase === "done" || channels.length > 0
          ? "done"
          : "idle";
  const binderState: AgentState =
    bindPhase === "running"
      ? "running"
      : bindPhase === "error"
        ? "error"
        : bindPhase === "done" || policies.length > 0
          ? "done"
          : "idle";
  const crew = CHANNEL_CREW.map((a) => ({
    key: a.key,
    name: a.name,
    role: a.role,
    tier: a.kind === "llm" ? a.tier : undefined,
    state: a.key === INTEGRATOR_AGENT ? integratorState : a.key === BINDING_AGENT ? binderState : ("idle" as AgentState),
  }));
  const crewBusy = synthesizing || binding;

  /* ------------------------------- Render -------------------------------- */

  const header = (
    <SectionHeader
      icon={Network}
      eyebrow="Partner Hub"
      title="Partner Channels"
      actions={
        <>
          <ModelBadge agentName={INTEGRATOR_AGENT} size="md" />
          <button onClick={handleRefresh} className="btn-ghost" disabled={refreshing} title="Reload channels & ledger">
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
          </button>
        </>
      }
    />
  );

  if (!loaded) {
    return (
      <div className="space-y-5">
        {header}
        <Skeleton className="h-[72px] rounded-2xl" />
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <Skeleton className="h-[380px] xl:col-span-4 rounded-3xl" />
          <Skeleton className="h-[380px] xl:col-span-8 rounded-3xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}

      {loadError && (
        <div className="rounded-2xl border border-[#DC2626]/25 bg-coral-50 p-4 flex items-center gap-3">
          <XCircle className="w-5 h-5 text-coral shrink-0" />
          <div className="text-xs font-medium text-[#B91C1C] flex-1 min-w-0 truncate">{sanitize(loadError)}</div>
          <button onClick={handleRefresh} className="btn-ghost">
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Agent crew */}
      <GlassCard className="p-4 rounded-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="label-caps">Agent crew</div>
          <StatusPill tone={crewBusy ? "indigo" : "emerald"} pulse={crewBusy}>
            {crewBusy ? "Running" : "Ready"}
          </StatusPill>
        </div>
        <AgentCrew agents={crew} />
      </GlassCard>

      {/* Hero + network */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="surface-brand xl:col-span-4 p-6 rounded-3xl flex flex-col gap-5">
          <div className="relative z-[1] flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/70">Bound policies</div>
              <div className="mt-1 text-[44px] leading-none font-semibold tracking-tight">
                <AnimatedNumber value={policies.length} />
              </div>
              <div className="mt-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/70">
                First-year premium
              </div>
              <div className="mt-0.5 text-xl font-semibold tabular-nums">
                <AnimatedNumber value={totalPremium} format={(v) => formatINR(v, true)} />
              </div>
            </div>
            <RadialGauge
              value={integratedCount}
              max={Math.max(1, channels.length)}
              size={112}
              stroke={10}
              format={(v) => `${Math.round(v)}/${channels.length}`}
              label="Integrated"
              from="#FFFFFF"
              to="#BFF3FA"
              track="rgba(255,255,255,0.22)"
              dark
            />
          </div>
          {cumPremium.length > 2 && (
            <div className="relative z-[1] -mx-1">
              <Sparkline data={cumPremium} color="#FFFFFF" height={40} />
            </div>
          )}
          <div className="relative z-[1] grid grid-cols-2 gap-2.5 mt-auto">
            {[
              { label: "Integrated", value: `${integratedCount}`, icon: Network },
              { label: "On hold", value: `${onHoldCount}`, icon: PauseCircle },
              { label: "Mean latency", value: `${Math.round(avgLatency)} ms`, icon: Timer },
              { label: "UINs mounted", value: `${totalUins}`, icon: Layers },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <div key={t.label} className="frost px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-medium text-white/75">
                    <Icon className="w-3 h-3" /> {t.label}
                  </div>
                  <div className="mt-0.5 text-base font-semibold tabular-nums">{t.value}</div>
                </div>
              );
            })}
          </div>
        </div>

        <GlassCard strong className="xl:col-span-8 p-5 rounded-3xl relative overflow-hidden">
          <CardTitle
            icon={Network}
            label="Partner network"
            right={
              <>
                <StatusPill tone="emerald" pulse>
                  Integrated
                </StatusPill>
                <StatusPill tone="amber">On hold</StatusPill>
                <StatusPill tone="slate">Pending</StatusPill>
              </>
            }
          />
          {channels.length ? (
            <div className="mt-2">
              <HubSpokeNetwork
                channels={channels}
                selectedCode={activeChannel?.channel_code}
                policyCount={policyCount}
                onSelect={handleSelectChannel}
              />
            </div>
          ) : (
            <EmptyState icon={Network} title="No partner channels" />
          )}
        </GlassCard>
      </div>

      {/* Channel cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {channels.map((ch) => {
          const selected = ch.channel_code === activeChannel?.channel_code;
          const tone = statusTone(ch.status);
          const lat = ch.avg_latency_ms || 0;
          const latHex = toneHex(latencyTone(lat));
          const Icon = channelIcon(ch.channel_code);
          return (
            <button
              key={ch.channel_code}
              onClick={() => handleSelectChannel(ch.channel_code)}
              className={`glass glass-hover relative overflow-hidden p-4 text-left cursor-pointer rounded-2xl ${
                selected ? "!border-brand/50 ring-2 ring-brand/15" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
                      selected ? "bg-brand text-white" : "bg-lilac text-ink"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-ink truncate">{ch.channel_code}</span>
                </div>
                <StatusPill tone={tone} pulse={ch.status === "INTEGRATED"}>
                  {statusLabel(ch.status)}
                </StatusPill>
              </div>
              <div className="mt-3 text-[12px] font-medium text-ink-600 line-clamp-1">{sanitize(ch.partner_display_name)}</div>
              <div className="mt-3">
                <div className="flex items-center justify-between text-[10.5px] mb-1">
                  <span className="text-ink-400">Latency</span>
                  <span className="font-semibold tabular-nums text-ink">{Math.round(lat)} ms</span>
                </div>
                <div className="h-1.5 rounded-full bg-lilac overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${Math.max(4, (lat / maxLatency) * 100)}%`, background: latHex }}
                  />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-[10.5px] text-ink-500">
                <span className="flex items-center gap-1">
                  <Layers className="w-3 h-3" /> {ch.enabled_uins.length} UINs
                </span>
                <span className="flex items-center gap-1">
                  <FileBadge className="w-3 h-3" /> {policyCount[ch.channel_code] ?? 0} policies
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {banner && (
        <div
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-up ${
            banner.kind === "ok" ? "bg-mint-50 border-[#00B884]/25" : "bg-coral-50 border-[#DC2626]/25"
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            {banner.kind === "ok" ? (
              <CheckCircle2 className="w-5 h-5 text-mint shrink-0" />
            ) : (
              <XCircle className="w-5 h-5 text-coral shrink-0" />
            )}
            <span
              className={`text-xs font-medium leading-relaxed ${banner.kind === "ok" ? "text-[#008A63]" : "text-[#B91C1C]"}`}
            >
              {sanitize(banner.text)}
            </span>
          </div>
          {isOnHold && (
            <button onClick={handleUnquarantine} disabled={resuming} className="btn-ghost shrink-0">
              {resuming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />}
              Resume channel
            </button>
          )}
        </div>
      )}

      {activeChannel && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Adapter inspector */}
          <GlassCard className="xl:col-span-7 p-5 rounded-3xl space-y-5 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-ink/[0.06]">
              <div className="min-w-0">
                <div className="label-caps">Partner adapter</div>
                <h3 className="text-base font-semibold text-ink mt-1 flex items-center gap-2 flex-wrap">
                  {sanitize(activeChannel.partner_display_name)}
                  <StatusPill tone={statusTone(activeChannel.status)} pulse={activeChannel.status === "INTEGRATED"}>
                    {statusLabel(activeChannel.status)}
                  </StatusPill>
                </h3>
                {activeChannel.outside_in_source && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] min-w-0">
                    <span className="label-caps shrink-0">Source</span>
                    <span className="text-ink-500 truncate" title={sanitize(activeChannel.outside_in_source)}>
                      {sanitize(activeChannel.outside_in_source)}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {isOnHold && (
                  <button onClick={handleUnquarantine} disabled={resuming} className="btn-ghost">
                    {resuming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />}
                    Resume channel
                  </button>
                )}
                <button onClick={handleSynthesizeOutsideIn} disabled={synthesizing} className="btn-primary">
                  {synthesizing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Synthesizing…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" /> Re-synthesize adapter
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Synthesis agent row */}
            <div className="glass-inset relative overflow-hidden p-3.5 flex flex-wrap items-center justify-between gap-3">
              {synthesizing && <div className="absolute inset-0 shimmer-line opacity-70 pointer-events-none" />}
              <div className="relative flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-brand-50 flex items-center justify-center shrink-0">
                  {synthesizing ? (
                    <Loader2 className="w-4 h-4 text-brand animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-brand" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-ink">{agentDisplayName(INTEGRATOR_AGENT)}</div>
                  <div className="text-[10.5px] text-ink-400">
                    {synthesizing ? "Synthesizing" : synthPhase === "error" ? "Failed" : "Adapter synthesized"}
                  </div>
                </div>
              </div>
              <div className="relative flex items-center gap-2">
                <StatusPill tone={synthesizing ? "indigo" : synthPhase === "error" ? "rose" : "emerald"} pulse={synthesizing}>
                  {synthesizing ? "Running" : synthPhase === "error" ? "Error" : "Done"}
                </StatusPill>
                <ModelBadge agentName={INTEGRATOR_AGENT} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-5 items-center">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { label: "Partner stack", value: activeChannel.inferred_partner_stack, icon: Server, tone: "indigo" as Tone },
                  { label: "Auth protocol", value: activeChannel.auth_protocol, icon: KeyRound, tone: "violet" as Tone },
                  { label: "KYC rail", value: activeChannel.kyc_rail, icon: Fingerprint, tone: "cyan" as Tone },
                  { label: "Payment rail", value: activeChannel.payment_rail, icon: Wallet, tone: "emerald" as Tone },
                ].map((t) => {
                  const Icon = t.icon;
                  const hex = toneHex(t.tone);
                  return (
                    <div key={t.label} className="glass-inset p-3 flex items-start gap-2.5">
                      <div className="h-7 w-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${hex}1a` }}>
                        <Icon className="w-3.5 h-3.5" style={{ color: hex }} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10.5px] text-ink-400">{t.label}</div>
                        <div className="mt-0.5 font-semibold text-ink break-words">{sanitize(t.value) || "—"}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-col items-center">
                <RadialGauge
                  value={activeChannel.avg_latency_ms || 0}
                  max={Math.max(maxLatency * 1.25, 1)}
                  size={128}
                  stroke={10}
                  format={(v) => `${Math.round(v)}ms`}
                  label="Avg latency"
                  from={toneHex(latencyTone(activeChannel.avg_latency_ms || 0))}
                  to={AQUA}
                />
              </div>
            </div>

            <div>
              <div className="label-caps mb-2">Mounted products</div>
              <div className="flex flex-wrap gap-1.5">
                {activeChannel.enabled_uins.length ? (
                  activeChannel.enabled_uins.map((u) => (
                    <span
                      key={u}
                      className={`px-2 py-0.5 rounded-lg font-mono text-[10.5px] border ${
                        u === uin ? "bg-brand-50 border-brand-200 text-brand-700" : "bg-lilac-50 border-ink/[0.06] text-ink-600"
                      }`}
                    >
                      {u}
                    </span>
                  ))
                ) : (
                  <span className="text-ink-400">None</span>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-ink flex items-center gap-1.5">
                  <Code className="w-3.5 h-3.5 text-brand" /> BaNCS channel adapter
                </div>
                <SubTabs<CodeView>
                  tabs={[
                    { id: "adapter", label: "Adapter", icon: Code },
                    { id: "mapping", label: "Mapping", icon: ArrowRight },
                    { id: "contract", label: "OpenAPI", icon: FileJson },
                  ]}
                  active={codeView}
                  onChange={setCodeView}
                />
              </div>

              {codeView === "adapter" && (
                <pre className="glass-inset p-4 font-mono text-[11px] text-ink-700 overflow-x-auto leading-relaxed max-h-[340px]">
                  {sanitizeCode(activeChannel.adapter_code_snippet) || "// No adapter synthesized yet."}
                </pre>
              )}

              {codeView === "mapping" && (
                <div className="space-y-3">
                  {mappingRows.length > 0 && (
                    <div className="glass-inset p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between label-caps mb-1">
                        <span>Partner payload</span>
                        <span>BaNCS field</span>
                      </div>
                      {mappingRows.map(([k, v]) => (
                        <div key={k} className="flex items-center gap-2 text-[11px]">
                          <span
                            className="flex-1 min-w-0 truncate font-mono px-2 py-1 rounded-lg bg-aqua-50 border border-aqua/25 text-aqua-600"
                            title={sanitize(k)}
                          >
                            {sanitize(k)}
                          </span>
                          <svg className="w-10 h-3 shrink-0" viewBox="0 0 40 6" preserveAspectRatio="none">
                            <line x1="0" y1="3" x2="34" y2="3" stroke={BRAND} strokeWidth={1.5} strokeDasharray="4 4" className="animate-dash" />
                            <path d="M33,0 L40,3 L33,6 Z" fill={BRAND} />
                          </svg>
                          <span
                            className="flex-1 min-w-0 truncate font-mono px-2 py-1 rounded-lg bg-brand-50 border border-brand-200 text-brand-700"
                            title={sanitize(v)}
                          >
                            {sanitize(v)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <pre className="glass-inset p-4 font-mono text-[11px] text-ink-700 overflow-x-auto leading-relaxed max-h-[280px]">
                    {sanitizeCode(JSON.stringify(activeChannel.payload_mapping ?? {}, null, 2))}
                  </pre>
                </div>
              )}

              {codeView === "contract" && (
                <div className="space-y-3">
                  {contractPaths.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {contractPaths.slice(0, 12).map((p) => (
                        <span
                          key={p}
                          className="px-2 py-0.5 rounded-lg font-mono text-[10.5px] bg-mint-50 border border-[#00B884]/25 text-[#008A63]"
                        >
                          {sanitize(p)}
                        </span>
                      ))}
                    </div>
                  )}
                  <pre className="glass-inset p-4 font-mono text-[11px] text-ink-700 overflow-x-auto leading-relaxed max-h-[340px]">
                    {sanitizeCode(JSON.stringify(activeChannel.openapi_contract ?? {}, null, 2))}
                  </pre>
                </div>
              )}
            </div>
          </GlassCard>

          {/* Bind policy */}
          <GlassCard className="xl:col-span-5 p-5 rounded-3xl space-y-5 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="label-caps">Bind policy</div>
                <h3 className="text-base font-semibold text-ink mt-1 flex items-center gap-2">
                  Channel
                  <span className="px-2 py-0.5 rounded-lg bg-brand-50 text-brand-700 text-[11px] font-semibold uppercase tracking-wider">
                    {activeChannel.channel_code}
                  </span>
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {bindPhase === "error" && <StatusPill tone="rose">Rejected</StatusPill>}
                {bindPhase === "done" && <StatusPill tone="emerald">Bound</StatusPill>}
                {bindPhase === "running" && (
                  <StatusPill tone="indigo" pulse>
                    Running
                  </StatusPill>
                )}
                {isOnHold && bindPhase === "idle" && <StatusPill tone="amber">On hold</StatusPill>}
                <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-lilac-100 px-2.5 py-0.5 text-[11px] font-semibold text-ink-600">
                  Tool agent
                </span>
              </div>
            </div>

            <div className="glass-inset p-3">
              <PipelineFlow steps={bindSteps} />
            </div>

            {lastBind && lastBind.channel_code === activeChannel.channel_code && (
              <div className="rounded-2xl border border-[#00B884]/25 bg-mint-50 p-3.5 flex items-center justify-between gap-3 animate-fade-up">
                <div className="min-w-0">
                  <div className="label-caps !text-[#008A63]">Policy issued</div>
                  <div className="font-mono font-semibold text-ink mt-0.5 truncate">{sanitize(lastBind.policy_number)}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-base font-semibold text-ink tabular-nums">{formatINR(lastBind.total_first_premium)}</div>
                  <div className="text-[10.5px] text-ink-500">incl. {lastBind.gst_rate_pct}% GST</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-[auto_1fr] gap-5 items-center">
              <RadialGauge
                value={coverMultiple}
                max={25}
                size={112}
                stroke={9}
                format={(v) => `${v.toFixed(1)}×`}
                label="Cover / income"
                from="#7592FF"
                to={AQUA}
              />
              <div className="space-y-2 text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-400">Term · PPT</span>
                  <span className="text-ink font-medium tabular-nums">
                    {policyTermYears}y · {pptYears}y
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-400">Sum assured</span>
                  <span className="text-ink font-medium tabular-nums">{formatINR(sumAssured, true)}</span>
                </div>
                <div className="flex justify-between gap-2 min-w-0">
                  <span className="text-ink-400 shrink-0">KYC ref</span>
                  <span className="text-ink-600 font-mono truncate">
                    {activeChannel.channel_code.toUpperCase()}-KYC-{partnerRef}
                  </span>
                </div>
                <div className="flex justify-between gap-2 min-w-0">
                  <span className="text-ink-400 shrink-0">DPDP consent</span>
                  <span className="text-ink-600 font-mono truncate">DPDP-2026-{activeChannel.channel_code.toUpperCase()}-OK</span>
                </div>
              </div>
            </div>

            <form onSubmit={handleBindPolicy} className="space-y-3">
              <div>
                <label className="label-caps block mb-1">Product UIN</label>
                <select value={uin} onChange={(e) => setUin(e.target.value)} className="input-glass font-mono">
                  {activeChannel.enabled_uins.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-caps block mb-1">Customer name</label>
                  <input type="text" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="input-glass" />
                </div>
                <div>
                  <label className="label-caps block mb-1">Partner ref</label>
                  <input type="text" required value={partnerRef} onChange={(e) => setPartnerRef(e.target.value)} className="input-glass font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="label-caps block mb-1">Age</label>
                  <input type="number" value={age} onChange={(e) => setAge(Number(e.target.value))} className="input-glass tabular-nums" />
                </div>
                <div>
                  <label className="label-caps block mb-1">Gender</label>
                  <select value={gender} onChange={(e) => setGender(e.target.value)} className="input-glass">
                    <option value="M">Male</option>
                    <option value="F">Female</option>
                  </select>
                </div>
                <div>
                  <label className="label-caps block mb-1">Smoker</label>
                  <select value={smoker ? "yes" : "no"} onChange={(e) => setSmoker(e.target.value === "yes")} className="input-glass">
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-caps block mb-1">Annual income (₹)</label>
                  <input type="number" value={annualIncome} onChange={(e) => setAnnualIncome(Number(e.target.value))} className="input-glass tabular-nums" />
                </div>
                <div>
                  <label className="label-caps block mb-1">Sum assured (₹)</label>
                  <input type="number" value={sumAssured} onChange={(e) => setSumAssured(Number(e.target.value))} className="input-glass tabular-nums" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-caps block mb-1">PAN</label>
                  <input type="text" value={pan} onChange={(e) => setPan(e.target.value)} className="input-glass font-mono uppercase" />
                </div>
                <div>
                  <label className="label-caps block mb-1">Aadhaar</label>
                  <input type="text" value={aadhaar} onChange={(e) => setAadhaar(e.target.value)} className="input-glass font-mono" />
                </div>
              </div>

              <button type="submit" disabled={binding} className="btn-primary w-full !py-3">
                {binding ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Binding…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Dispatch Policy Binding Agent
                  </>
                )}
              </button>
            </form>
          </GlassCard>
        </div>
      )}

      {/* Analytics */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        <GlassCard className="p-5 rounded-3xl">
          <CardTitle icon={Timer} label="Adapter latency" />
          <div className="mt-4">
            {channels.length ? (
              <HBarList
                max={maxLatency}
                format={(v) => `${Math.round(v)} ms`}
                items={channels.map((c) => ({
                  label: (
                    <span className="flex items-center gap-1.5">
                      <span className="uppercase font-semibold text-ink">{c.channel_code}</span>
                      <span className="text-ink-400 truncate">{truncate(sanitize(c.partner_display_name), 18)}</span>
                    </span>
                  ),
                  value: c.avg_latency_ms || 0,
                  color: toneHex(latencyTone(c.avg_latency_ms || 0)),
                }))}
              />
            ) : (
              <EmptyState icon={Timer} title="No latency data" />
            )}
          </div>
        </GlassCard>

        <GlassCard className="p-5 rounded-3xl">
          <CardTitle icon={FileBadge} label="Policies by channel" />
          <div className="mt-4">
            {policies.length ? (
              <BarChart
                height={200}
                showLegend={false}
                formatY={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
                data={byChannel.map((b) => ({
                  label: b.code.toUpperCase(),
                  values: [{ name: "Policies", value: b.count, color: colorOf(b.code) }],
                }))}
              />
            ) : (
              <EmptyState icon={FileBadge} title="No policies bound" />
            )}
          </div>
        </GlassCard>

        <GlassCard className="p-5 rounded-3xl">
          <CardTitle icon={IndianRupee} label="Premium by channel" />
          <div className="mt-4">
            {policies.length ? (
              <HBarList
                format={(v) => formatINR(v, true)}
                items={byChannel
                  .filter((b) => b.count > 0)
                  .sort((a, b) => b.premium - a.premium)
                  .map((b) => ({
                    label: <span className="uppercase font-semibold text-ink">{b.code}</span>,
                    value: b.premium,
                    color: colorOf(b.code),
                    sublabel: `${b.count} ${b.count === 1 ? "policy" : "policies"} · SA ${formatINR(b.sumAssured, true)}`,
                  }))}
              />
            ) : (
              <EmptyState icon={IndianRupee} title="No premium recorded" />
            )}
          </div>
        </GlassCard>

        <GlassCard className="p-5 rounded-3xl">
          <CardTitle icon={Gavel} label="Decision mix" />
          <div className="mt-4">
            {decisionSegments.length ? (
              <div className="flex flex-col items-center gap-4">
                <Donut segments={decisionSegments} size={128} thickness={14} centerValue={policies.length} centerLabel="Policies" />
                <div className="w-full">
                  <Legend items={decisionSegments.map((s) => ({ label: s.label, color: s.color, value: s.value }))} />
                </div>
              </div>
            ) : (
              <EmptyState icon={Gavel} title="No decisions yet" />
            )}
          </div>
        </GlassCard>
      </div>

      {/* Bound policy ledger */}
      <GlassCard className="overflow-hidden rounded-3xl">
        <div className="px-5 py-4 border-b border-ink/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-brand-50 flex items-center justify-center shrink-0">
              <Database className="w-4 h-4 text-brand" />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-sm font-semibold text-ink">Policy ledger</h4>
              <span className="px-2 py-0.5 rounded-lg bg-lilac-100 font-mono text-[10.5px] text-ink-500">policy_records</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeChannel && (
              <SubTabs<"all" | "active">
                tabs={[
                  { id: "all", label: "All channels" },
                  { id: "active", label: activeChannel.channel_code.toUpperCase() },
                ]}
                active={ledgerFilter}
                onChange={setLedgerFilter}
              />
            )}
            <StatusPill tone="indigo">{policies.length} policies</StatusPill>
          </div>
        </div>

        {ledgerRows.length ? (
          <div className="overflow-auto max-h-[460px]">
            <table className="table-glass">
              <thead>
                <tr>
                  <th>Policy</th>
                  <th>Channel</th>
                  <th>Product</th>
                  <th>Policyholder</th>
                  <th>Decision</th>
                  <th className="!text-right">Sum assured</th>
                  <th className="!text-right">GST</th>
                  <th className="!text-right">Total premium</th>
                </tr>
              </thead>
              <tbody>
                {ledgerRows.map((p) => (
                  <tr key={p.policy_number}>
                    <td className="font-mono font-semibold !text-brand-700 whitespace-nowrap">{p.policy_number}</td>
                    <td>
                      <span className="inline-flex items-center gap-1.5 uppercase font-semibold text-[11px] text-ink">
                        <span className="h-2 w-2 rounded-full" style={{ background: colorOf(p.channel_code) }} />
                        {p.channel_code}
                      </span>
                    </td>
                    <td>
                      <div className="font-mono text-[11px] font-medium text-ink">{p.uin}</div>
                      {p.product_name && (
                        <div className="text-[10px] text-ink-400 truncate max-w-[180px]">{sanitize(p.product_name)}</div>
                      )}
                    </td>
                    <td>
                      <div className="font-medium text-ink">{p.customer_name}</div>
                      <div className="text-[10px] font-mono text-ink-400">
                        PAN {p.pan_masked} · UID {p.aadhaar_masked}
                      </div>
                    </td>
                    <td>
                      {p.underwriting_decision ? (
                        <StatusPill tone={decisionTone(p.underwriting_decision)}>{sanitize(p.underwriting_decision)}</StatusPill>
                      ) : (
                        <span className="text-ink-300">—</span>
                      )}
                    </td>
                    <td className="text-right tabular-nums font-medium">{formatINR(p.sum_assured, true)}</td>
                    <td className="text-right tabular-nums">{p.gst_rate_pct}%</td>
                    <td className="text-right tabular-nums font-semibold !text-ink">{formatINR(p.total_first_premium)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Database} title={ledgerFilter === "active" ? "No policies on this channel" : "Ledger is empty"} />
        )}
      </GlassCard>
    </div>
  );
}
