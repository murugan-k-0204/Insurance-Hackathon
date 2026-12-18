"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeIndianRupee,
  Bot,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Crown,
  FileSpreadsheet,
  FileText,
  HeartPulse,
  Landmark,
  LineChart,
  Loader2,
  Play,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserRound,
  Wallet,
} from "lucide-react";
import { apiFetch, formatINR } from "@/lib/api";
import { AGENT_FLEET, agentDisplayName, sanitize } from "@/lib/branding";
import {
  AQUA,
  AgentCrew,
  AreaChart,
  BRAND,
  CHART_COLORS,
  Donut,
  EmptyState,
  GlassCard,
  HBarList,
  Legend,
  ModelBadge,
  MUTED,
  PipelineFlow,
  RadialGauge,
  SectionHeader,
  Skeleton,
  StatCard,
  StatusPill,
  ZoneMeter,
  toneHex,
  type AgentState,
  type Series,
  type Tone,
} from "@/components/ui/glass";

interface ProductOption {
  uin: string;
  name: string;
  category: string;
}

interface QuoteBIResponse {
  product: { uin: string; name: string; category: string; gst_regime: string };
  underwriting: {
    decision: string;
    stp_eligible: boolean;
    bmi: number;
    max_income_multiplier: number;
    max_financial_sum_assured: number;
    emr_loading_pct: number;
    medical_requirements: string[];
    underwriting_reasons: string[];
    knockout_reasons: string[];
  };
  benefit_illustration: {
    uin: string;
    product_name: string;
    category: string;
    channel_code: string;
    sum_assured: number;
    base_annual_premium: number;
    direct_channel_rebate_pct: number;
    gst_rate_pct: number;
    gst_amount: number;
    total_first_year_payable: number;
    maturity_benefit_4pct?: number;
    maturity_benefit_8pct?: number;
    guaranteed_maturity_benefit?: number;
    year_1_ssv?: number;
    fmc_pct?: number;
    section_10_10d_exempt?: boolean;
    disclosures: string[];
    schedule_rows: Array<Record<string, number | string>>;
  };
  chief_underwriter_ai_memo?: string | null;
}

/* ------------------------------------------------------------------ */
/* Local helpers                                                       */
/* ------------------------------------------------------------------ */

const CHIEF_UNDERWRITER_AGENT = "BaNCS_Chief_Underwriter";
const PRICING_AGENT = "Actuarial_Pricing_Agent";

const MINT = "#00B884";
const AMBER = "#D97706";
const CORAL = "#DC2626";
const SOFT_INK = "#C2CCDB";

/** Preferred illustration series (first four present with non-zero values are charted). */
const CHART_PRIORITY: ReadonlyArray<string> = [
  "fund_value_8pct",
  "fund_value_4pct",
  "surrender_value_8pct",
  "death_benefit",
  "payable_surrender_value",
  "guaranteed_benefit_on_claim",
  "outstanding_loan_cover",
  "unexpired_risk_surrender_value",
  "unexpired_risk_exit_value",
  "surrender_value_4pct",
  "death_benefit_8pct",
  "cumulative_premium",
];

const SERIES_COLORS = [CHART_COLORS[0], CHART_COLORS[1], CHART_COLORS[2], MINT, AMBER];
const NON_SERIES_COLS = new Set(["policy_year", "attained_age"]);

function humanizeCol(col: string): string {
  return sanitize(col.replace(/(\d+)pct/g, "$1%").replace(/_/g, " "));
}

function humanizeDecision(decision: string): string {
  return sanitize(decision.replace(/_/g, " "));
}

function decisionTone(decision?: string): Tone {
  if (decision === "DECLINED_OR_POSTPONED") return "rose";
  if (decision === "AUTO_APPROVED_STP") return "emerald";
  return "amber";
}

function bmiZoneLabel(bmi: number): { label: string; tone: Tone } {
  if (bmi < 18.5) return { label: "Underweight", tone: "cyan" };
  if (bmi < 25) return { label: "Normal", tone: "emerald" };
  if (bmi < 30) return { label: "Overweight", tone: "amber" };
  return { label: "Obese", tone: "rose" };
}

const compactINR = (v: number) => formatINR(v, true);

function FieldLabel({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <label className="label-caps truncate min-w-0">{children}</label>
      {hint && <span className="shrink-0 whitespace-nowrap text-[10.5px] font-semibold text-brand-600 tabular-nums">{hint}</span>}
    </div>
  );
}

/** Frosted chip for use on the surface-brand hero card. */
function FrostChip({ children, dot }: { children: React.ReactNode; dot?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 border border-white/30 px-2.5 py-0.5 text-[10.5px] font-semibold text-white whitespace-nowrap">
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} />}
      {children}
    </span>
  );
}

/** Card heading row: icon tile + label. */
function CardTitle({
  icon: Icon,
  children,
  color = BRAND,
  right,
}: {
  icon: React.ElementType;
  children: React.ReactNode;
  color?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="h-8 w-8 shrink-0 rounded-xl flex items-center justify-center"
          style={{ background: `${color}1a` }}
        >
          <Icon className="w-4 h-4" style={{ color }} />
        </div>
        <div className="text-sm font-semibold text-ink tracking-tight truncate">{children}</div>
      </div>
      {right}
    </div>
  );
}

/** Policy term vs premium-paying term timeline (derived from intake inputs). */
function TermTimeline({ term, ppt }: { term: number; ppt: number }) {
  const safeTerm = Math.max(1, term || 1);
  const payPct = Math.max(0, Math.min(100, ((ppt || 0) / safeTerm) * 100));
  const ticks = Math.min(safeTerm, 40);
  return (
    <div className="glass-inset p-3.5">
      <div className="flex items-center justify-between text-[10.5px] text-ink-500 mb-2.5">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-brand" /> Paying · {ppt} yrs
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-aqua" /> Cover only · {Math.max(0, safeTerm - ppt)} yrs
        </span>
      </div>
      <div className="relative h-2.5 rounded-full bg-lilac overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-brand transition-all duration-700"
          style={{ width: `${payPct}%` }}
        />
        <div
          className="absolute inset-y-0 rounded-r-full transition-all duration-700"
          style={{ left: `${payPct}%`, right: 0, background: `${AQUA}59` }}
        />
        <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox={`0 0 ${ticks} 10`}>
          {Array.from({ length: Math.max(0, ticks - 1) }).map((_, i) => (
            <line key={i} x1={i + 1} x2={i + 1} y1={0} y2={10} stroke="rgba(255,255,255,0.85)" strokeWidth={0.06} />
          ))}
        </svg>
      </div>
      <div className="flex justify-between text-[9.5px] text-ink-400 mt-1.5 tabular-nums">
        <span>Year 1</span>
        <span>Year {safeTerm}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ActuarialBiSandboxTab() {
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [uin, setUin] = useState("122L149V02");
  const [channelCode, setChannelCode] = useState("d2c");
  const [age, setAge] = useState(34);
  const [gender, setGender] = useState("M");
  const [smoker, setSmoker] = useState(false);
  const [heightCm, setHeightCm] = useState(174);
  const [weightKg, setWeightKg] = useState(72);
  const [annualIncome, setAnnualIncome] = useState(2_500_000);
  const [occupation, setOccupation] = useState("salaried_professional");
  const [conditionsText, setConditionsText] = useState("");
  const [sumAssured, setSumAssured] = useState(3_000_000);
  const [annualPremium, setAnnualPremium] = useState(250_000);
  const [policyTerm, setPolicyTerm] = useState(15);
  const [pptYears, setPptYears] = useState(10);
  const [loanRoi, setLoanRoi] = useState(10.5);

  const [result, setResult] = useState<QuoteBIResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [memoLoading, setMemoLoading] = useState(false);
  const [failed, setFailed] = useState<null | "calc" | "memo">(null);

  const selectedCategory =
    products.find((p) => p.uin === uin)?.category || "ULIP";

  useEffect(() => {
    apiFetch<ProductOption[]>("/api/products")
      .then((list) => {
        setProducts(list);
      })
      .catch(() => {});
  }, []);

  const runCalculation = async (includeAiMemo = false) => {
    if (includeAiMemo) setMemoLoading(true);
    else setLoading(true);
    setFailed(null);
    try {
      const conditions = conditionsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<QuoteBIResponse>("/api/actuarial/quote-and-bi", {
        method: "POST",
        body: JSON.stringify({
          uin,
          channel_code: channelCode,
          age,
          gender,
          smoker,
          height_cm: heightCm,
          weight_kg: weightKg,
          annual_income: annualIncome,
          occupation,
          pre_existing_conditions: conditions,
          sum_assured: sumAssured,
          annual_premium:
            selectedCategory === "ULIP" || selectedCategory === "SAVINGS"
              ? annualPremium
              : null,
          policy_term_years: policyTerm,
          ppt_years: pptYears,
          ulip_fmc_pct: 1.35,
          loan_interest_rate_pct: loanRoi,
          include_ai_memo: includeAiMemo,
        }),
      });
      setResult(res);
    } catch {
      setFailed(includeAiMemo ? "memo" : "calc");
    } finally {
      setLoading(false);
      setMemoLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => runCalculation(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uin, channelCode]);

  const handleProductSwitch = (newUin: string) => {
    setUin(newUin);
    const cat = products.find((p) => p.uin === newUin)?.category;
    if (cat === "TERM") {
      setSumAssured(15_000_000);
      setPolicyTerm(25);
      setPptYears(15);
    } else if (cat === "CRITICAL_ILLNESS") {
      setSumAssured(5_000_000);
      setPolicyTerm(20);
      setPptYears(10);
    } else if (cat === "ULIP") {
      setSumAssured(3_000_000);
      setAnnualPremium(250_000);
      setPolicyTerm(15);
      setPptYears(10);
    } else if (cat === "SAVINGS") {
      setSumAssured(2_000_000);
      setAnnualPremium(180_000);
      setPolicyTerm(15);
      setPptYears(8);
    } else if (cat === "CREDIT_LIFE") {
      setChannelCode("nbfc");
      setSumAssured(3_500_000);
      setPolicyTerm(10);
      setPptYears(5);
    }
  };

  const bi = result?.benefit_illustration;
  const uw = result?.underwriting;
  const rows = useMemo(() => bi?.schedule_rows ?? [], [bi]);
  const cols = rows[0] ? Object.keys(rows[0]) : [];

  const conditionChips = conditionsText
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  /* ---------- Derived visual data (from API response only) ---------- */

  const numericSeries = (key: string): number[] =>
    rows.map((r) => {
      const v = r[key];
      return typeof v === "number" ? v : Number(v) || 0;
    });

  const chart = useMemo(() => {
    if (!rows.length) return { series: [] as Series[], labels: [] as string[] };
    const first = rows[0];
    const isNumericCol = (k: string) => typeof first[k] === "number" && !NON_SERIES_COLS.has(k);
    const hasSignal = (k: string) => rows.some((r) => typeof r[k] === "number" && (r[k] as number) !== 0);
    let keys = CHART_PRIORITY.filter((k) => k in first && isNumericCol(k) && hasSignal(k)).slice(0, 4);
    if (keys.length === 0) {
      keys = Object.keys(first).filter((k) => isNumericCol(k) && hasSignal(k)).slice(0, 4);
    }
    const series: Series[] = keys.map((k, i) => ({
      name: humanizeCol(k),
      color: k === "cumulative_premium" ? MUTED : SERIES_COLORS[i % SERIES_COLORS.length],
      dashed: k === "cumulative_premium",
      data: rows.map((r) => (typeof r[k] === "number" ? (r[k] as number) : 0)),
    }));
    const labels = rows.map((r, i) => `Y${typeof r.policy_year === "number" ? r.policy_year : i + 1}`);
    return { series, labels };
  }, [rows]);

  const lastRow = rows.length ? rows[rows.length - 1] : undefined;
  const totalPremiumPaid =
    lastRow && typeof lastRow.cumulative_premium === "number" ? lastRow.cumulative_premium : undefined;

  const outcomeItems: Array<{ label: string; value: number; color: string }> = [];
  if (bi) {
    if (typeof totalPremiumPaid === "number")
      outcomeItems.push({ label: "Total premiums paid", value: totalPremiumPaid, color: SOFT_INK });
    if (typeof bi.guaranteed_maturity_benefit === "number")
      outcomeItems.push({ label: "Guaranteed maturity", value: bi.guaranteed_maturity_benefit, color: MINT });
    if (typeof bi.maturity_benefit_4pct === "number")
      outcomeItems.push({ label: "Maturity @ 4% p.a.", value: bi.maturity_benefit_4pct, color: AQUA });
    if (typeof bi.maturity_benefit_8pct === "number")
      outcomeItems.push({ label: "Maturity @ 8% p.a.", value: bi.maturity_benefit_8pct, color: BRAND });
    if (typeof bi.year_1_ssv === "number")
      outcomeItems.push({ label: "Year-1 special surrender value", value: bi.year_1_ssv, color: AMBER });
  }

  const premiumSpark =
    rows.length > 1 && cols.includes("cumulative_premium") ? numericSeries("cumulative_premium") : undefined;
  const coverSpark = chart.series[0] && chart.series[0].data.length > 1 ? chart.series[0].data : undefined;

  const tone = decisionTone(uw?.decision);
  const toneColor = toneHex(tone);
  const coverUtilPct =
    uw && bi && uw.max_financial_sum_assured > 0 ? (bi.sum_assured / uw.max_financial_sum_assured) * 100 : 0;
  const bmiInfo = uw ? bmiZoneLabel(uw.bmi) : null;
  const memoText = result?.chief_underwriter_ai_memo ? sanitize(result.chief_underwriter_ai_memo) : "";

  /* ---------- Agent crew state (from real request lifecycle) ---------- */

  const pricingState: AgentState =
    loading || memoLoading ? "running" : failed ? "error" : result ? "done" : "idle";
  const chiefState: AgentState = memoLoading
    ? "running"
    : failed === "memo"
      ? "error"
      : memoText
        ? "done"
        : "idle";

  const crew = AGENT_FLEET.filter((a) => a.workspace === "sandbox").map((a) => ({
    key: a.key,
    name: a.name,
    role: a.role,
    tier: a.kind === "llm" ? a.tier : undefined,
    state: a.key === CHIEF_UNDERWRITER_AGENT ? chiefState : a.key === PRICING_AGENT ? pricingState : ("idle" as AgentState),
  }));

  const pipelineSteps: Array<{
    label: string;
    sub?: string;
    icon?: React.ElementType;
    state: "done" | "active" | "pending" | "error";
  }> = [
    { label: "Policy intake", sub: "Proposer & cover", icon: UserRound, state: "done" },
    {
      label: "STP underwriting",
      sub: uw ? humanizeDecision(uw.decision) : "Risk rules",
      icon: Stethoscope,
      state: loading ? "active" : uw ? (uw.decision === "DECLINED_OR_POSTPONED" ? "error" : "done") : "pending",
    },
    {
      label: "Pricing & GST",
      sub: bi ? `GST ${bi.gst_rate_pct}%` : "IALM 2012-14",
      icon: BadgeIndianRupee,
      state: loading ? "pending" : bi ? "done" : "pending",
    },
    {
      label: "Benefit illustration",
      sub: bi ? `${rows.length} policy years` : "IRDAI schedule",
      icon: LineChart,
      state: loading ? "pending" : bi ? "done" : "pending",
    },
    {
      label: "Underwriter sign-off",
      sub: memoLoading ? "Reviewing…" : memoText ? "Memo issued" : "On request",
      icon: Crown,
      state: memoLoading ? "active" : failed === "memo" ? "error" : memoText ? "done" : "pending",
    },
  ];

  const productName = products.find((p) => p.uin === uin)?.name;
  const isBusy = loading || memoLoading;

  return (
    <div className="space-y-5 animate-fade-up">
      <SectionHeader
        icon={Calculator}
        eyebrow="Policy & BI Lab"
        title="Underwriting & Benefit Illustration"
        actions={
          <>
            {failed && <StatusPill tone="rose">Agent run failed</StatusPill>}
            <StatusPill tone="indigo">{sanitize(selectedCategory.replace(/_/g, " "))}</StatusPill>
            <button onClick={() => runCalculation(false)} disabled={loading} className="btn-ghost">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Re-run
            </button>
          </>
        }
      />

      {/* Agent crew + pipeline */}
      <GlassCard className="p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="label-caps flex items-center gap-1.5">
            <Bot className="w-3.5 h-3.5 text-brand" /> Agent crew
          </div>
          <div className="flex items-center gap-2 min-w-0">
            {productName && (
              <span className="text-[11px] text-ink-500 truncate max-w-[320px]" title={sanitize(productName)}>
                <span className="font-mono text-ink-400">{uin}</span> · {sanitize(productName)}
              </span>
            )}
            <StatusPill tone={isBusy ? "indigo" : failed ? "rose" : result ? "emerald" : "slate"} pulse={isBusy}>
              {isBusy ? "Running" : failed ? "Error" : result ? "Complete" : "Idle"}
            </StatusPill>
          </div>
        </div>
        <AgentCrew agents={crew} />
        <div className="h-px bg-ink/[0.06]" />
        <PipelineFlow steps={pipelineSteps} />
      </GlassCard>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Policy intake */}
        <GlassCard strong className="lg:col-span-4 p-5 space-y-5 text-xs h-fit lg:sticky lg:top-4">
          <CardTitle icon={ClipboardList}>Policy intake</CardTitle>

          <div className="space-y-4">
            <div>
              <FieldLabel>Product</FieldLabel>
              <select
                value={uin}
                onChange={(e) => handleProductSwitch(e.target.value)}
                className="input-glass font-medium"
              >
                {products.map((p) => (
                  <option key={p.uin} value={p.uin}>
                    [{p.uin}] {sanitize(p.name)} ({p.category})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <FieldLabel>Channel</FieldLabel>
              <select
                value={channelCode}
                onChange={(e) => setChannelCode(e.target.value)}
                className="input-glass"
              >
                <option value="d2c">D2C Direct (Online Rebate)</option>
                <option value="aggregator">PolicyBazaar Aggregator</option>
                <option value="bancassurance">Bancassurance CBS</option>
                <option value="nbfc">NBFC Credit-Life LMS</option>
                <option value="agency">Direct Agency / POSP</option>
              </select>
            </div>

            <div>
              <FieldLabel hint={`${age} yrs`}>Entry age & gender</FieldLabel>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={12}
                  max={80}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="range-glass flex-1"
                  aria-label="Entry age slider"
                />
                <input
                  type="number"
                  min={12}
                  max={80}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="input-glass !w-16 tabular-nums text-center"
                  aria-label="Entry age"
                />
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="input-glass !w-24"
                >
                  <option value="M">Male</option>
                  <option value="F">Female</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <FieldLabel>Height cm</FieldLabel>
                <input
                  type="number"
                  value={heightCm}
                  onChange={(e) => setHeightCm(Number(e.target.value))}
                  className="input-glass tabular-nums"
                />
              </div>
              <div>
                <FieldLabel>Weight kg</FieldLabel>
                <input
                  type="number"
                  value={weightKg}
                  onChange={(e) => setWeightKg(Number(e.target.value))}
                  className="input-glass tabular-nums"
                />
              </div>
              <div>
                <FieldLabel>Tobacco</FieldLabel>
                <select
                  value={smoker ? "yes" : "no"}
                  onChange={(e) => setSmoker(e.target.value === "yes")}
                  className="input-glass"
                >
                  <option value="no">Non-Smoker</option>
                  <option value="yes">Smoker</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <FieldLabel hint={compactINR(annualIncome)}>Income ₹</FieldLabel>
                <input
                  type="number"
                  step={100000}
                  value={annualIncome}
                  onChange={(e) => setAnnualIncome(Number(e.target.value))}
                  className="input-glass tabular-nums"
                />
              </div>
              <div>
                <FieldLabel>Occupation</FieldLabel>
                <select
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  className="input-glass"
                >
                  <option value="salaried_professional">Salaried / IT / Desk</option>
                  <option value="commercial_pilot">Commercial Pilot (+25%)</option>
                  <option value="merchant_navy">Merchant Navy (+25%)</option>
                  <option value="mining">Underground Mining (+50%)</option>
                </select>
              </div>
            </div>

            <div>
              <FieldLabel>Pre-existing conditions</FieldLabel>
              <input
                type="text"
                placeholder="e.g. diabetes, hypertension"
                value={conditionsText}
                onChange={(e) => setConditionsText(e.target.value)}
                className="input-glass"
                title="Comma-separated; blank = clean health"
              />
              {conditionChips.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {conditionChips.map((c, i) => (
                    <StatusPill key={`${c}-${i}`} tone="amber">
                      {c}
                    </StatusPill>
                  ))}
                </div>
              )}
            </div>

            <div className="h-px bg-ink/[0.06]" />

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <FieldLabel hint={compactINR(sumAssured)}>Sum assured ₹</FieldLabel>
                <input
                  type="number"
                  step={500000}
                  value={sumAssured}
                  onChange={(e) => setSumAssured(Number(e.target.value))}
                  className="input-glass tabular-nums"
                />
              </div>
              {(selectedCategory === "ULIP" || selectedCategory === "SAVINGS") && (
                <div>
                  <FieldLabel hint={compactINR(annualPremium)}>Premium ₹</FieldLabel>
                  <input
                    type="number"
                    step={25000}
                    value={annualPremium}
                    onChange={(e) => setAnnualPremium(Number(e.target.value))}
                    className="input-glass tabular-nums"
                  />
                </div>
              )}
              {selectedCategory === "CREDIT_LIFE" && (
                <div>
                  <FieldLabel>Loan ROI %</FieldLabel>
                  <input
                    type="number"
                    step={0.25}
                    value={loanRoi}
                    onChange={(e) => setLoanRoi(Number(e.target.value))}
                    className="input-glass tabular-nums"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <FieldLabel>Term yrs</FieldLabel>
                <input
                  type="number"
                  min={3}
                  max={40}
                  value={policyTerm}
                  onChange={(e) => setPolicyTerm(Number(e.target.value))}
                  className="input-glass tabular-nums"
                />
              </div>
              <div>
                <FieldLabel>PPT yrs</FieldLabel>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={pptYears}
                  onChange={(e) => setPptYears(Number(e.target.value))}
                  className="input-glass tabular-nums"
                />
              </div>
            </div>

            <TermTimeline term={policyTerm} ppt={pptYears} />

            <div className="flex flex-col gap-2 pt-1">
              <button
                onClick={() => runCalculation(false)}
                disabled={loading}
                className="btn-primary w-full !py-2.5"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Agents running…
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" /> Run agents
                  </>
                )}
              </button>
              <button
                onClick={() => runCalculation(true)}
                disabled={memoLoading}
                className="btn-dark w-full"
                title={agentDisplayName(CHIEF_UNDERWRITER_AGENT)}
              >
                {memoLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Chief Underwriter reviewing…
                  </>
                ) : (
                  <>
                    <Crown className="w-3.5 h-3.5" /> Dispatch Chief Underwriter
                  </>
                )}
              </button>
            </div>
          </div>
        </GlassCard>

        {/* Right: decision, pricing, illustration */}
        <div className="lg:col-span-8 space-y-5">
          {!(uw && bi) && (
            <div className="space-y-5">
              {loading ? (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-5">
                    <Skeleton className="h-60 md:col-span-3 !rounded-3xl" />
                    <Skeleton className="h-60 md:col-span-2 !rounded-3xl" />
                  </div>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-5">
                    {[0, 1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-28 !rounded-2xl" />
                    ))}
                  </div>
                  <Skeleton className="h-72 !rounded-3xl" />
                </>
              ) : (
                <GlassCard className="p-6">
                  <EmptyState icon={Calculator} title={failed ? "Agent run failed" : "No quote yet"} />
                  <div className="flex justify-center">
                    <button onClick={() => runCalculation(false)} disabled={loading} className="btn-primary">
                      <Play className="w-3.5 h-3.5" /> Run agents
                    </button>
                  </div>
                </GlassCard>
              )}
            </div>
          )}

          {uw && bi && (
            <>
              {/* Decision hero + premium breakdown */}
              <div className="grid grid-cols-1 md:grid-cols-5 gap-5">
                <div className="surface-brand md:col-span-3 p-6">
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/75">
                      <Scale className="w-3.5 h-3.5" /> Underwriting decision
                    </div>
                    <div className="h-8 w-8 rounded-xl frost flex items-center justify-center">
                      {uw.decision === "DECLINED_OR_POSTPONED" ? (
                        <AlertTriangle className="w-4 h-4 text-white" />
                      ) : uw.decision === "AUTO_APPROVED_STP" ? (
                        <ShieldCheck className="w-4 h-4 text-white" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-white" />
                      )}
                    </div>
                  </div>

                  <div className="relative z-10 mt-4 flex flex-col sm:flex-row items-center gap-6">
                    <RadialGauge
                      dark
                      value={uw.emr_loading_pct}
                      max={Math.max(100, uw.emr_loading_pct)}
                      size={150}
                      stroke={12}
                      track="rgba(255,255,255,0.22)"
                      from="#FFFFFF"
                      to="#D3DDFF"
                      format={(v) => `+${Math.round(v)}%`}
                      label="EMR loading"
                    />
                    <div className="flex-1 min-w-0 text-center sm:text-left">
                      <div className="text-2xl font-semibold tracking-tight text-white">
                        {humanizeDecision(uw.decision)}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5 justify-center sm:justify-start">
                        <FrostChip dot={toneColor}>{uw.stp_eligible ? "STP eligible" : "Manual review"}</FrostChip>
                        {bmiInfo && (
                          <FrostChip dot={toneHex(bmiInfo.tone)}>
                            BMI {uw.bmi} · {bmiInfo.label}
                          </FrostChip>
                        )}
                        {uw.knockout_reasons.length > 0 && (
                          <FrostChip dot={CORAL}>{uw.knockout_reasons.length} knockout</FrostChip>
                        )}
                      </div>
                      <div className="mt-4 frost p-3 flex items-center gap-3">
                        <RadialGauge
                          dark
                          value={coverUtilPct}
                          max={Math.max(100, coverUtilPct)}
                          size={60}
                          stroke={6}
                          track="rgba(255,255,255,0.22)"
                          from="#FFFFFF"
                          to={coverUtilPct > 100 ? CORAL : AQUA}
                          format={(v) => `${Math.round(v)}%`}
                        />
                        <div className="text-[11px] min-w-0 text-left">
                          <div className="text-white font-semibold">Cover utilisation</div>
                          <div className="text-white/80 tabular-nums">
                            {compactINR(bi.sum_assured)} / {compactINR(uw.max_financial_sum_assured)}
                          </div>
                          <div className="text-white/65 tabular-nums">Income cap {uw.max_income_multiplier}×</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <GlassCard className="md:col-span-2 p-5">
                  <CardTitle icon={Wallet} color={AQUA}>
                    First-year payable
                  </CardTitle>
                  <div className="mt-4 flex flex-col items-center">
                    <Donut
                      size={150}
                      thickness={16}
                      segments={[
                        { label: "Base premium", value: bi.base_annual_premium, color: BRAND },
                        { label: `GST ${bi.gst_rate_pct}%`, value: bi.gst_amount, color: AQUA },
                      ]}
                      centerValue={compactINR(bi.total_first_year_payable)}
                      centerLabel="Total"
                    />
                    <div className="w-full mt-5">
                      <Legend
                        items={[
                          { label: "Base premium", color: BRAND, value: formatINR(bi.base_annual_premium) },
                          { label: `GST (${bi.gst_rate_pct}%)`, color: AQUA, value: formatINR(bi.gst_amount) },
                        ]}
                      />
                    </div>
                    <div className="w-full mt-4 flex flex-wrap gap-1.5">
                      {result?.product.gst_regime && (
                        <StatusPill tone="indigo">{sanitize(result.product.gst_regime)}</StatusPill>
                      )}
                      {bi.direct_channel_rebate_pct > 0 && (
                        <StatusPill tone="emerald">{bi.direct_channel_rebate_pct}% online rebate</StatusPill>
                      )}
                      {bi.section_10_10d_exempt && <StatusPill tone="violet">Sec 10(10D) exempt</StatusPill>}
                    </div>
                  </div>
                </GlassCard>
              </div>

              {/* KPI tiles */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-5">
                <StatCard
                  label="First-year payable"
                  value={bi.total_first_year_payable}
                  format={(v) => formatINR(Math.round(v))}
                  icon={BadgeIndianRupee}
                  tone="indigo"
                  sublabel={`incl. GST ${formatINR(bi.gst_amount)}`}
                  spark={premiumSpark}
                />
                <StatCard
                  label="Cover"
                  value={bi.sum_assured}
                  format={compactINR}
                  icon={ShieldCheck}
                  tone="cyan"
                  sublabel={
                    bi.category === "ULIP" || bi.category === "SAVINGS" ? "Sum assured" : "IALM 2012-14 basis"
                  }
                  spark={coverSpark}
                />
                <StatCard
                  label="Max financial cover"
                  value={uw.max_financial_sum_assured}
                  format={compactINR}
                  icon={Landmark}
                  tone="violet"
                  sublabel={`${uw.max_income_multiplier}× income`}
                />
                {bi.category === "ULIP" && typeof bi.maturity_benefit_8pct === "number" ? (
                  <StatCard
                    label="Maturity @ 8%"
                    value={bi.maturity_benefit_8pct}
                    format={compactINR}
                    icon={LineChart}
                    tone="emerald"
                    sublabel={`@ 4%: ${compactINR(bi.maturity_benefit_4pct ?? 0)}${
                      typeof bi.fmc_pct === "number" ? ` · FMC ${bi.fmc_pct}%` : ""
                    }`}
                  />
                ) : bi.category === "SAVINGS" && typeof bi.guaranteed_maturity_benefit === "number" ? (
                  <StatCard
                    label="Guaranteed maturity"
                    value={bi.guaranteed_maturity_benefit}
                    format={compactINR}
                    icon={LineChart}
                    tone="emerald"
                    sublabel={`Yr-1 SSV ${formatINR(bi.year_1_ssv)}`}
                  />
                ) : (
                  <StatCard
                    label="Policy years"
                    value={rows.length}
                    icon={FileSpreadsheet}
                    tone="emerald"
                    sublabel="Illustrated"
                  />
                )}
              </div>

              {/* Health & risk assessment */}
              <GlassCard className="p-5 space-y-5 text-xs">
                <CardTitle
                  icon={HeartPulse}
                  color={CORAL}
                  right={
                    bmiInfo && (
                      <StatusPill tone={bmiInfo.tone}>
                        BMI {uw.bmi} · {bmiInfo.label}
                      </StatusPill>
                    )
                  }
                >
                  Health & risk
                </CardTitle>
                <div className="pt-5 px-1">
                  <ZoneMeter
                    value={uw.bmi}
                    min={14}
                    max={40}
                    zones={[
                      { upTo: 18.5, color: AQUA, label: "Underweight" },
                      { upTo: 25, color: MINT, label: "Normal" },
                      { upTo: 30, color: AMBER, label: "Overweight" },
                      { upTo: 40, color: CORAL, label: "Obese" },
                    ]}
                  />
                </div>

                {uw.knockout_reasons.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-coral-50 border border-coral/25 text-[#B91C1C] space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> Knockout triggers
                    </div>
                    {uw.knockout_reasons.map((k, idx) => (
                      <div key={idx}>• {sanitize(k)}</div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="glass-inset p-4">
                    <div className="font-semibold text-ink mb-2.5 flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5 text-brand" /> Risk findings
                    </div>
                    {uw.underwriting_reasons.length === 0 ? (
                      <div className="text-ink-400">None</div>
                    ) : (
                      <ul className="space-y-1.5 text-ink-600">
                        {uw.underwriting_reasons.map((r, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-mint shrink-0 mt-0.5" />
                            <span>{sanitize(r)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="glass-inset p-4">
                    <div className="font-semibold text-ink mb-2.5 flex items-center gap-1.5">
                      <Stethoscope className="w-3.5 h-3.5 text-aqua-600" /> Medical & KYC requirements
                    </div>
                    {uw.medical_requirements.length === 0 ? (
                      <div className="flex items-center gap-1.5 text-[#008A63] font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5" /> No medicals · STP issuance
                      </div>
                    ) : (
                      <ul className="space-y-1.5 text-ink-600">
                        {uw.medical_requirements.map((m, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-amberx shrink-0" />
                            <span>{sanitize(m)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </GlassCard>

              {/* Chief Underwriter Agent memo */}
              <GlassCard className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-ink flex items-center justify-center">
                      <Crown className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-ink tracking-tight">
                        {agentDisplayName(CHIEF_UNDERWRITER_AGENT)}
                      </div>
                      <div className="label-caps !text-[9.5px] mt-0.5">Sign-off memo</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill
                      tone={
                        chiefState === "running"
                          ? "indigo"
                          : chiefState === "error"
                            ? "rose"
                            : chiefState === "done"
                              ? "emerald"
                              : "slate"
                      }
                      pulse={chiefState === "running"}
                    >
                      {chiefState === "running"
                        ? "Reviewing"
                        : chiefState === "error"
                          ? "Failed"
                          : chiefState === "done"
                            ? "Issued"
                            : "Idle"}
                    </StatusPill>
                    <ModelBadge tier="critical" />
                  </div>
                </div>
                {memoLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-3 w-11/12" />
                    <Skeleton className="h-3 w-10/12" />
                    <Skeleton className="h-3 w-8/12" />
                  </div>
                ) : memoText ? (
                  <div className="glass-inset p-4 text-[12.5px] leading-relaxed text-ink-700 whitespace-pre-line">
                    {memoText}
                  </div>
                ) : (
                  <div className="glass-inset p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="text-[12px] font-medium text-ink-400">No memo yet</div>
                    <button onClick={() => runCalculation(true)} disabled={memoLoading} className="btn-dark shrink-0">
                      <Crown className="w-3.5 h-3.5" /> Dispatch Chief Underwriter
                    </button>
                  </div>
                )}
              </GlassCard>

              {/* Benefit illustration chart + maturity outcomes */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                <GlassCard className={`p-5 ${outcomeItems.length > 0 ? "xl:col-span-2" : "xl:col-span-3"}`}>
                  <div className="mb-4">
                    <CardTitle icon={LineChart} right={<StatusPill tone="indigo">{rows.length} years</StatusPill>}>
                      Benefit illustration
                    </CardTitle>
                  </div>
                  {chart.series.length > 0 && chart.labels.length > 1 ? (
                    <AreaChart series={chart.series} labels={chart.labels} height={240} formatY={compactINR} />
                  ) : (
                    <EmptyState icon={LineChart} title="No numeric schedule" />
                  )}
                </GlassCard>

                {outcomeItems.length > 0 && (
                  <GlassCard className="p-5">
                    <div className="mb-5">
                      <CardTitle icon={Wallet} color={MINT}>
                        Outcome vs outlay
                      </CardTitle>
                    </div>
                    <HBarList items={outcomeItems} format={compactINR} />
                    {typeof totalPremiumPaid === "number" &&
                      totalPremiumPaid > 0 &&
                      typeof (bi.maturity_benefit_8pct ?? bi.guaranteed_maturity_benefit) === "number" && (
                        <div className="mt-5 glass-inset p-3.5 flex items-center justify-between">
                          <span className="label-caps">Value multiple</span>
                          <span className="text-lg font-semibold text-ink tabular-nums">
                            {(
                              ((bi.maturity_benefit_8pct ?? bi.guaranteed_maturity_benefit ?? 0) as number) /
                              totalPremiumPaid
                            ).toFixed(2)}
                            ×
                          </span>
                        </div>
                      )}
                  </GlassCard>
                )}
              </div>

              {/* Statutory year-by-year Benefit Illustration table */}
              <GlassCard className="overflow-hidden">
                <div className="px-5 py-4 border-b border-ink/[0.06] flex flex-wrap items-center justify-between gap-2">
                  <CardTitle icon={FileSpreadsheet} color={AQUA}>
                    <span className="flex items-center gap-2">
                      BI schedule
                      <span className="font-mono text-[11px] font-normal text-ink-400">{bi.uin}</span>
                    </span>
                  </CardTitle>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-lilac text-ink-600 tabular-nums">
                    {rows.length} policy years
                  </span>
                </div>

                <div className="overflow-auto max-h-[420px]">
                  <table className="table-glass tabular-nums">
                    <thead>
                      <tr>
                        {cols.map((col) => (
                          <th
                            key={col}
                            className={`whitespace-nowrap ${
                              col === "policy_year" || col === "lock_in_status" ? "!text-left" : "!text-right"
                            }`}
                          >
                            {humanizeCol(col)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, idx) => (
                        <tr key={idx}>
                          {cols.map((col) => {
                            const v = row[col];
                            const isYearOrAge = col === "policy_year" || col === "attained_age";
                            const leftAligned = col === "policy_year" || col === "lock_in_status";
                            return (
                              <td
                                key={col}
                                className={`whitespace-nowrap ${
                                  leftAligned ? "text-left font-semibold !text-ink" : "text-right"
                                }`}
                              >
                                {typeof v === "number" ? (
                                  isYearOrAge ? (
                                    v
                                  ) : (
                                    formatINR(v)
                                  )
                                ) : col === "lock_in_status" ? (
                                  <StatusPill tone={String(v).startsWith("LOCKED") ? "amber" : "emerald"}>
                                    {sanitize(v)}
                                  </StatusPill>
                                ) : (
                                  sanitize(v)
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GlassCard>

              {/* Regulatory disclosures */}
              {bi.disclosures.length > 0 && (
                <GlassCard className="p-5">
                  <div className="mb-4">
                    <CardTitle icon={FileText} color="#7592FF">
                      Disclosures
                    </CardTitle>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {bi.disclosures.map((d, idx) => (
                      <div key={idx} className="glass-inset px-3.5 py-2.5 text-[11px] text-ink-600 flex gap-2">
                        <span className="text-brand font-semibold">§</span>
                        <span>{sanitize(d)}</span>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
