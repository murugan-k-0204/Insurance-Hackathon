"use client";

import React, { useEffect, useRef, useState } from "react";
import { Sparkles, Zap, Crown, Cog, Loader2, AlertTriangle, Network } from "lucide-react";
import { agentTier, MODEL_TIERS, type ModelTier } from "@/lib/branding";
import { AgentSpark } from "@/components/brand/ClauseCraftLogo";

/* Palette constants for SVG charts */
export const INK = "#0C1421";
export const BRAND = "#2952FF";
export const LILAC = "#EEF1F6";
export const AQUA = "#34C6D8";
export const MUTED = "#7A869A";
export const GRID = "rgba(12,20,33,0.06)";
export const CHART_COLORS = ["#2952FF", "#34C6D8", "#7592FF", "#0C1421", "#DC2626", "#D97706", "#00B884"];

/* ------------------------------------------------------------------ */
/* Layout primitives                                                   */
/* ------------------------------------------------------------------ */

export function GlassCard({
  children,
  className = "",
  strong = false,
  hover = false,
  glow = false,
  as: Tag = "div",
  ...rest
}: React.HTMLAttributes<HTMLElement> & {
  strong?: boolean;
  hover?: boolean;
  /** kept for API compatibility */
  glow?: boolean;
  as?: React.ElementType;
}) {
  return (
    <Tag
      className={`${strong ? "glass-strong" : "glass"} ${hover ? "glass-hover" : ""} ${className}`}
      data-glow={glow ? "" : undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Compact page header: icon + eyebrow + title + actions. (No description copy by design.) */
export function SectionHeader({
  icon: Icon,
  eyebrow,
  title,
  actions,
  className = "",
}: {
  icon?: React.ElementType;
  eyebrow?: string;
  title: React.ReactNode;
  /** @deprecated descriptions are intentionally not rendered */
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col md:flex-row md:items-center md:justify-between gap-3 ${className}`}>
      <div className="flex items-center gap-3 min-w-0">
        {Icon && (
          <div className="h-11 w-11 shrink-0 rounded-2xl bg-brand text-white flex items-center justify-center shadow-[0_10px_24px_-10px_rgba(41,82,255,0.9)]">
            <Icon className="w-5 h-5" />
          </div>
        )}
        <div className="min-w-0">
          {eyebrow && <div className="label-caps !text-brand-600 mb-0.5">{eyebrow}</div>}
          <h2 className="text-xl font-semibold text-ink tracking-tight">{title}</h2>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type Tone = "emerald" | "amber" | "rose" | "cyan" | "violet" | "indigo" | "slate" | "sky";

const TONE_CLASSES: Record<Tone, { pill: string; dot: string; text: string; hex: string }> = {
  emerald: { pill: "bg-mint-50 text-[#008A63] border-[#00B884]/25", dot: "bg-mint", text: "text-[#008A63]", hex: "#00B884" },
  amber: { pill: "bg-amberx-50 text-[#B45309] border-[#D97706]/30", dot: "bg-amberx", text: "text-[#B45309]", hex: "#D97706" },
  rose: { pill: "bg-coral-50 text-[#B91C1C] border-[#DC2626]/25", dot: "bg-coral", text: "text-[#B91C1C]", hex: "#DC2626" },
  cyan: { pill: "bg-aqua-50 text-aqua-600 border-aqua/30", dot: "bg-aqua", text: "text-aqua-600", hex: "#34C6D8" },
  violet: { pill: "bg-[#E8EEFF] text-[#6b4fe0] border-[#7592FF]/35", dot: "bg-[#7592FF]", text: "text-[#6b4fe0]", hex: "#7592FF" },
  indigo: { pill: "bg-brand-50 text-brand-700 border-brand-200", dot: "bg-brand", text: "text-brand-600", hex: "#2952FF" },
  sky: { pill: "bg-[#ebf5ff] text-[#2b7fd0] border-[#3ba4f5]/25", dot: "bg-[#3ba4f5]", text: "text-[#2b7fd0]", hex: "#3BA4F5" },
  slate: { pill: "bg-lilac-100 text-ink-600 border-ink/10", dot: "bg-ink-400", text: "text-ink-600", hex: "#7A869A" },
};

export function toneHex(tone: Tone) {
  return TONE_CLASSES[tone].hex;
}
export function toneText(tone: Tone) {
  return TONE_CLASSES[tone].text;
}

export function StatusPill({
  tone = "slate",
  children,
  pulse = false,
  className = "",
}: {
  tone?: Tone;
  children: React.ReactNode;
  pulse?: boolean;
  className?: string;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10.5px] font-semibold whitespace-nowrap ${t.pill} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${t.dot} ${pulse ? "animate-pulse" : ""}`} />
      {children}
    </span>
  );
}

/** Model tier chip — resolves from an agent name or explicit tier. */
export function ModelBadge({
  agentName,
  tier,
  size = "sm",
  className = "",
}: {
  agentName?: string | null;
  tier?: ModelTier;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const info = tier ? MODEL_TIERS[tier] : agentTier(agentName);
  const Icon = info.tier === "critical" ? Crown : info.tier === "fast" ? Zap : info.tier === "open" ? Network : Sparkles;
  const sz =
    size === "xs"
      ? "text-[10px] px-2 py-0.5 gap-1"
      : size === "md"
        ? "text-xs px-3 py-1 gap-1.5"
        : "text-[11px] px-2.5 py-0.5 gap-1.5";
  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold whitespace-nowrap ${info.chip} ${sz} ${className}`}
      title={info.description}
    >
      <Icon className={size === "md" ? "w-3.5 h-3.5" : "w-3 h-3"} />
      {info.label}
    </span>
  );
}

/** iOS-style segmented control. */
export function SubTabs<T extends string>({
  tabs,
  active,
  onChange,
  className = "",
}: {
  tabs: ReadonlyArray<{ id: T; label: string; icon?: React.ElementType; badge?: React.ReactNode }>;
  active: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={`inline-flex flex-wrap gap-1 p-1 rounded-2xl bg-lilac ${className}`}>
      {tabs.map((t) => {
        const Icon = t.icon;
        const on = t.id === active;
        return (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
              on ? "bg-white text-ink shadow-[0_4px_12px_-4px_rgba(12,20,33,0.18)]" : "text-ink-500 hover:text-ink"
            }`}
          >
            {Icon && <Icon className={`w-3.5 h-3.5 ${on ? "text-brand" : ""}`} />}
            {t.label}
            {t.badge}
          </button>
        );
      })}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`rounded-xl shimmer-line ${className}`} />;
}

export function EmptyState({
  icon: Icon,
  title,
  hint,
}: {
  icon?: React.ElementType;
  title: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      {Icon && (
        <div className="h-12 w-12 rounded-2xl bg-brand-50 flex items-center justify-center mb-3">
          <Icon className="w-6 h-6 text-brand" />
        </div>
      )}
      <div className="text-sm font-semibold text-ink">{title}</div>
      {hint && <div className="text-xs text-ink-400 mt-1 max-w-sm">{hint}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Agent crew                                                          */
/* ------------------------------------------------------------------ */

export type AgentState = "idle" | "running" | "done" | "error";

/** Horizontal crew of collaborating agents with live state. */
export function AgentCrew({
  agents,
  className = "",
}: {
  agents: Array<{ key: string; name: string; role?: string; tier?: ModelTier; state: AgentState }>;
  className?: string;
}) {
  return (
    <div className={`flex items-stretch gap-2 overflow-x-auto pb-1 ${className}`}>
      {agents.map((a, i) => {
        const tierInfo = a.tier ? MODEL_TIERS[a.tier] : null;
        const color =
          a.state === "done" ? "#00B884" : a.state === "running" ? BRAND : a.state === "error" ? "#DC2626" : "#C2CCDB";
        const StateIcon = a.state === "running" ? Loader2 : a.state === "error" ? AlertTriangle : null;
        const AvatarIcon = tierInfo ? (tierInfo.tier === "critical" ? Crown : tierInfo.tier === "fast" ? Zap : tierInfo.tier === "open" ? Network : Sparkles) : Cog;
        return (
          <React.Fragment key={a.key}>
            <div className="min-w-[168px] flex-1 rounded-2xl bg-white border border-ink/[0.06] px-3 py-2.5 flex items-center gap-2.5 shadow-[0_1px_2px_rgba(12,20,33,0.04)]">
              <div
                className={`relative h-9 w-9 shrink-0 rounded-xl flex items-center justify-center ${
                  a.state === "running" ? "animate-pulse-soft" : ""
                }`}
                style={{ background: tierInfo?.tier === "critical" ? INK : tierInfo ? `${tierInfo.color}1f` : LILAC }}
              >
                <AvatarIcon
                  className="w-4 h-4"
                  style={{ color: tierInfo?.tier === "critical" ? "#fff" : tierInfo ? tierInfo.color : MUTED }}
                />
                <span
                  className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-2 border-white flex items-center justify-center"
                  style={{ background: color }}
                >
                  {a.state === "done" && <AgentSpark size={10} color="#FFFFFF" />}
                  {StateIcon && (
                    <StateIcon className={`w-2.5 h-2.5 text-white ${a.state === "running" ? "animate-spin" : ""}`} />
                  )}
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-ink truncate">{a.name}</div>
                <div className="text-[10.5px] text-ink-400 truncate">
                  {tierInfo ? tierInfo.label : "Tool agent"}
                  {a.role ? ` · ${a.role}` : ""}
                </div>
              </div>
            </div>
            {i < agents.length - 1 && (
              <div className="hidden md:flex items-center">
                <svg width="22" height="8" viewBox="0 0 22 8">
                  <line
                    x1="0"
                    y1="4"
                    x2="22"
                    y2="4"
                    stroke={agents[i + 1].state === "idle" ? "#DDE3EC" : BRAND}
                    strokeWidth="2"
                    strokeDasharray="4 4"
                    className={agents[i + 1].state === "running" ? "animate-dash" : ""}
                  />
                </svg>
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Animated numbers & stat tiles                                       */
/* ------------------------------------------------------------------ */

export function useCountUp(target: number, duration = 900) {
  const [val, setVal] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    const from = fromRef.current;
    const to = Number.isFinite(target) ? target : 0;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(from + (to - from) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = to;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return val;
}

export function AnimatedNumber({
  value,
  format = (v: number) => Math.round(v).toLocaleString("en-IN"),
  duration,
  className = "",
}: {
  value: number;
  format?: (v: number) => string;
  duration?: number;
  className?: string;
}) {
  const v = useCountUp(value, duration);
  return <span className={`tabular-nums ${className}`}>{format(v)}</span>;
}

export function StatCard({
  label,
  value,
  format,
  icon: Icon,
  tone = "indigo",
  sublabel,
  spark,
  className = "",
  onClick,
}: {
  label: string;
  value: number;
  format?: (v: number) => string;
  icon?: React.ElementType;
  tone?: Tone;
  sublabel?: React.ReactNode;
  spark?: number[];
  className?: string;
  onClick?: () => void;
}) {
  const hex = toneHex(tone);
  return (
    <GlassCard
      hover
      onClick={onClick}
      className={`relative overflow-hidden p-4 ${onClick ? "cursor-pointer" : ""} ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="label-caps">{label}</div>
        {Icon && (
          <div className="h-8 w-8 rounded-xl flex items-center justify-center" style={{ background: `${hex}1a` }}>
            <Icon className="w-4 h-4" style={{ color: hex }} />
          </div>
        )}
      </div>
      <div className="mt-1.5 text-[26px] leading-tight font-semibold text-ink tracking-tight">
        <AnimatedNumber value={value} format={format} />
      </div>
      {sublabel && <div className="mt-0.5 text-[11px] text-ink-400">{sublabel}</div>}
      {spark && spark.length > 1 && (
        <div className="mt-2 -mx-1">
          <Sparkline data={spark} color={hex} height={32} />
        </div>
      )}
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */
/* Charts (pure SVG — no runtime dependencies)                         */
/* ------------------------------------------------------------------ */

function useUid(prefix: string) {
  const id = React.useId().replace(/[:«»]/g, "");
  return `${prefix}-${id}`;
}

export function RadialGauge({
  value,
  max = 100,
  size = 140,
  stroke = 12,
  label,
  sublabel,
  from = "#7592FF",
  to = BRAND,
  format = (v: number) => `${Math.round(v)}%`,
  arc = 360,
  track = LILAC,
  dark = false,
}: {
  value: number;
  max?: number;
  size?: number;
  stroke?: number;
  label?: React.ReactNode;
  sublabel?: React.ReactNode;
  from?: string;
  to?: string;
  format?: (v: number) => string;
  arc?: number;
  track?: string;
  /** render light text for use on brand surfaces */
  dark?: boolean;
}) {
  const gid = useUid("gauge");
  const animated = useCountUp(value, 1100);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const arcLen = (c * arc) / 360;
  const pct = Math.max(0, Math.min(1, animated / (max || 1)));
  const rotation = arc >= 360 ? -90 : 90 + (360 - arc) / 2;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: `rotate(${rotation}deg)` }}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={track}
          strokeWidth={stroke}
          strokeDasharray={`${arcLen} ${c}`}
          strokeLinecap="round"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${gid})`}
          strokeWidth={stroke}
          strokeDasharray={`${arcLen * pct} ${c}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
        <div
          className={`font-bold tabular-nums ${dark ? "text-white" : "text-ink"}`}
          style={{ fontSize: size * 0.2 }}
        >
          {format(animated)}
        </div>
        {label && (
          <div className={`text-[10px] font-medium mt-0.5 ${dark ? "text-white/75" : "text-ink-400"}`}>{label}</div>
        )}
        {sublabel && <div className={`text-[10px] ${dark ? "text-white/60" : "text-ink-300"}`}>{sublabel}</div>}
      </div>
    </div>
  );
}

export function Sparkline({
  data,
  color = BRAND,
  height = 40,
  width = 200,
  fill = true,
}: {
  data: number[];
  color?: string;
  height?: number;
  width?: number;
  fill?: boolean;
}) {
  const gid = useUid("spark");
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const pts = data.map((d, i) => [
    (i / (data.length - 1)) * width,
    height - 3 - ((d - min) / range) * (height - 6),
  ]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const area = `${line} L${width},${height} L0,${height} Z`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {fill && <path d={area} fill={`url(#${gid})`} />}
      <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export interface Series {
  name: string;
  color: string;
  data: number[];
  dashed?: boolean;
}

export function AreaChart({
  series,
  labels,
  height = 240,
  formatY = (v: number) => v.toLocaleString("en-IN"),
  formatX = (l: string) => l,
  showLegend = true,
}: {
  series: Series[];
  labels: string[];
  height?: number;
  formatY?: (v: number) => string;
  formatX?: (l: string) => string;
  showLegend?: boolean;
}) {
  const uid = useUid("area");
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const pad = { l: 56, r: 16, t: 14, b: 28 };
  const n = labels.length;
  const all = series.flatMap((s) => s.data).filter((v) => Number.isFinite(v));
  const maxV = Math.max(1, ...all);
  const minV = Math.min(0, ...all);
  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - (v - minV) / (maxV - minV || 1)) * (H - pad.t - pad.b);
  const ticks = 4;
  const xEvery = Math.max(1, Math.ceil(n / 10));

  return (
    <div className="w-full">
      {showLegend && (
        <div className="flex flex-wrap gap-3 mb-2">
          {series.map((s) => (
            <div key={s.name} className="flex items-center gap-1.5 text-[11px] text-ink-500">
              <span className="h-2 w-4 rounded-full" style={{ background: s.color }} />
              {s.name}
            </div>
          ))}
        </div>
      )}
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          style={{ height }}
          preserveAspectRatio="none"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const px = ((e.clientX - rect.left) / rect.width) * W;
            const idx = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1));
            setHover(Math.max(0, Math.min(n - 1, idx)));
          }}
        >
          <defs>
            {series.map((s, i) => (
              <linearGradient key={i} id={`${uid}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          {Array.from({ length: ticks + 1 }).map((_, i) => {
            const v = minV + ((maxV - minV) * i) / ticks;
            return (
              <g key={i}>
                <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={GRID} />
                <text x={pad.l - 8} y={y(v) + 3} textAnchor="end" fontSize={10} fill={MUTED}>
                  {formatY(v)}
                </text>
              </g>
            );
          })}
          {labels.map((l, i) =>
            i % xEvery === 0 || i === n - 1 ? (
              <text
                key={i}
                x={x(i)}
                y={H - 8}
                textAnchor={n > 1 && i === n - 1 ? "end" : n > 1 && i === 0 ? "start" : "middle"}
                fontSize={10}
                fill={MUTED}
              >
                {formatX(l)}
              </text>
            ) : null
          )}
          {series.map((s, si) => {
            const pts = s.data.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
            if (pts.length < 2) return null;
            const line = `M${pts.join(" L")}`;
            const area = `${line} L${x(s.data.length - 1)},${y(minV)} L${x(0)},${y(minV)} Z`;
            return (
              <g key={s.name}>
                {!s.dashed && <path d={area} fill={`url(#${uid}-${si})`} />}
                <path
                  d={line}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2.4}
                  strokeDasharray={s.dashed ? "6 5" : undefined}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="rgba(12,20,33,0.2)" strokeDasharray="3 3" />
              {series.map((s) =>
                Number.isFinite(s.data[hover]) ? (
                  <circle key={s.name} cx={x(hover)} cy={y(s.data[hover])} r={4.5} fill={s.color} stroke="#fff" strokeWidth={2} />
                ) : null
              )}
            </g>
          )}
        </svg>
        {hover !== null && (
          <div
            className="absolute top-2 pointer-events-none glass-strong px-3 py-2 text-[11px] min-w-[150px]"
            style={{
              left: `${(x(hover) / W) * 100}%`,
              transform: `translateX(${hover > n / 2 ? "-105%" : "5%"})`,
            }}
          >
            <div className="text-ink-400 mb-1">{formatX(labels[hover])}</div>
            {series.map((s) => (
              <div key={s.name} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-ink-600">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
                  {s.name}
                </span>
                <span className="text-ink font-semibold tabular-nums">{formatY(s.data[hover] ?? 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function BarChart({
  data,
  height = 220,
  formatY = (v: number) => v.toLocaleString("en-IN"),
  showLegend = true,
}: {
  data: Array<{ label: string; values: Array<{ name: string; value: number; color: string }> }>;
  height?: number;
  formatY?: (v: number) => string;
  showLegend?: boolean;
}) {
  const W = 600;
  const H = height;
  const pad = { l: 52, r: 10, t: 16, b: 30 };
  const maxV = Math.max(1, ...data.flatMap((d) => d.values.map((v) => v.value)));
  const groupW = (W - pad.l - pad.r) / Math.max(1, data.length);
  const nSeries = Math.max(1, ...data.map((d) => d.values.length));
  const barW = Math.min(30, (groupW * 0.62) / nSeries);
  const y = (v: number) => pad.t + (1 - v / maxV) * (H - pad.t - pad.b);
  const legend = data[0]?.values ?? [];
  return (
    <div className="w-full">
      {showLegend && legend.length > 1 && (
        <div className="flex flex-wrap gap-3 mb-2">
          {legend.map((s) => (
            <div key={s.name} className="flex items-center gap-1.5 text-[11px] text-ink-500">
              <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
              {s.name}
            </div>
          ))}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} preserveAspectRatio="none">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={W - pad.r} y1={y(maxV * f)} y2={y(maxV * f)} stroke={GRID} />
            <text x={pad.l - 6} y={y(maxV * f) + 3} textAnchor="end" fontSize={10} fill={MUTED}>
              {formatY(maxV * f)}
            </text>
          </g>
        ))}
        {data.map((d, gi) => {
          const gx = pad.l + gi * groupW + (groupW - barW * d.values.length) / 2;
          return (
            <g key={d.label}>
              {d.values.map((v, vi) => (
                <rect
                  key={v.name}
                  x={gx + vi * barW + 2}
                  y={y(v.value)}
                  width={Math.max(2, barW - 4)}
                  height={Math.max(0, H - pad.b - y(v.value))}
                  rx={6}
                  fill={v.color}
                >
                  <title>{`${d.label} · ${v.name}: ${formatY(v.value)}`}</title>
                </rect>
              ))}
              <text x={pad.l + gi * groupW + groupW / 2} y={H - 10} textAnchor="middle" fontSize={10} fill={MUTED}>
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function HBarList({
  items,
  format = (v: number) => v.toLocaleString("en-IN"),
  max,
}: {
  items: Array<{ label: React.ReactNode; value: number; color?: string; sublabel?: React.ReactNode }>;
  format?: (v: number) => string;
  max?: number;
}) {
  const m = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="space-y-3">
      {items.map((it, idx) => {
        const pct = Math.max(2, Math.min(100, (it.value / (m || 1)) * 100));
        const color = it.color ?? BRAND;
        return (
          <div key={idx}>
            <div className="flex items-center justify-between text-[11.5px] mb-1">
              <span className="text-ink-600 truncate">{it.label}</span>
              <span className="text-ink font-semibold tabular-nums">{format(it.value)}</span>
            </div>
            <div className="h-2 rounded-full bg-lilac overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-700"
                style={{ width: `${pct}%`, background: color }}
              />
            </div>
            {it.sublabel && <div className="text-[10px] text-ink-400 mt-0.5">{it.sublabel}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function Donut({
  segments,
  size = 150,
  thickness = 18,
  centerValue,
  centerLabel,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  size?: number;
  thickness?: number;
  centerValue?: React.ReactNode;
  centerLabel?: React.ReactNode;
}) {
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const offsets = segments.reduce<number[]>((arr, s, i) => {
    arr.push(i === 0 ? 0 : arr[i - 1] + (Math.max(0, segments[i - 1].value) / total) * c);
    return arr;
  }, []);
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={LILAC} strokeWidth={thickness} />
        {segments.map((s, si) => {
          const len = (Math.max(0, s.value) / total) * c;
          const gap = segments.length > 1 ? Math.min(3, len * 0.2) : 0;
          return (
            <circle
              key={s.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={thickness}
              strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
              strokeDashoffset={-offsets[si]}
              style={{ transition: "stroke-dasharray 0.8s ease" }}
            >
              <title>{`${s.label}: ${((s.value / total) * 100).toFixed(1)}%`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {centerValue !== undefined && <div className="text-ink font-bold text-base tabular-nums">{centerValue}</div>}
        {centerLabel && <div className="text-[10px] font-medium text-ink-400">{centerLabel}</div>}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: Array<{ label: React.ReactNode; color: string; value?: React.ReactNode }> }) {
  return (
    <div className="space-y-1.5">
      {items.map((it, i) => (
        <div key={i} className="flex items-center justify-between gap-3 text-[11.5px]">
          <span className="flex items-center gap-2 text-ink-600">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: it.color }} />
            {it.label}
          </span>
          {it.value !== undefined && <span className="text-ink font-semibold tabular-nums">{it.value}</span>}
        </div>
      ))}
    </div>
  );
}

/** Linear meter with colored zones and a marker (e.g., BMI, risk score). */
export function ZoneMeter({
  value,
  min,
  max,
  zones,
  format = (v: number) => v.toFixed(1),
}: {
  value: number;
  min: number;
  max: number;
  zones: Array<{ upTo: number; color: string; label: string }>;
  format?: (v: number) => string;
}) {
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - min) / (max - min || 1)) * 100));
  return (
    <div className="w-full">
      <div className="relative h-2.5 rounded-full overflow-hidden flex bg-lilac gap-0.5">
        {zones.map((z, zi) => {
          const w = pct(z.upTo) - pct(zi === 0 ? min : zones[zi - 1].upTo);
          return <div key={z.label} style={{ width: `${w}%`, background: z.color, opacity: 0.85 }} />;
        })}
      </div>
      <div className="relative h-6">
        <div
          className="absolute -top-[16px] flex flex-col items-center transition-all duration-700"
          style={{ left: `${pct(value)}%`, transform: "translateX(-50%)" }}
        >
          <div className="h-5 w-5 rounded-full bg-white border-4 border-ink shadow-md" />
          <div className="mt-0.5 text-[10px] font-bold text-ink tabular-nums">{format(value)}</div>
        </div>
      </div>
      <div className="flex justify-between text-[9.5px] text-ink-400 mt-1">
        {zones.map((z) => (
          <span key={z.label}>{z.label}</span>
        ))}
      </div>
    </div>
  );
}

/** Horizontal pipeline / stepper with animated connectors. */
export function PipelineFlow({
  steps,
}: {
  steps: Array<{ label: string; sub?: string; icon?: React.ElementType; state: "done" | "active" | "pending" | "error" }>;
}) {
  return (
    <div className="flex items-stretch w-full overflow-x-auto pb-1">
      {steps.map((s, i) => {
        const Icon = s.icon;
        const filled = s.state === "done" || s.state === "active";
        const bg =
          s.state === "done" ? BRAND : s.state === "active" ? INK : s.state === "error" ? "#DC2626" : "#FFFFFF";
        return (
          <React.Fragment key={s.label}>
            <div className="flex flex-col items-center min-w-[92px] flex-1 text-center">
              <div
                className={`relative h-11 w-11 rounded-2xl flex items-center justify-center border ${
                  s.state === "active" ? "animate-pulse-soft" : ""
                }`}
                style={{
                  background: bg,
                  borderColor: filled || s.state === "error" ? "transparent" : "#DDE3EC",
                  boxShadow: filled ? "0 10px 22px -10px rgba(41,82,255,0.9)" : "none",
                }}
              >
                {Icon && <Icon className="w-5 h-5" style={{ color: filled || s.state === "error" ? "#fff" : MUTED }} />}
              </div>
              <div className="mt-2 text-[11px] font-semibold text-ink">{s.label}</div>
              {s.sub && <div className="text-[10px] text-ink-400 leading-tight">{s.sub}</div>}
            </div>
            {i < steps.length - 1 && (
              <div className="flex-1 min-w-[20px] flex items-start pt-5">
                <svg className="w-full h-2" preserveAspectRatio="none" viewBox="0 0 100 4">
                  <line
                    x1="0"
                    y1="2"
                    x2="100"
                    y2="2"
                    stroke={steps[i + 1].state === "pending" ? "#DDE3EC" : BRAND}
                    strokeWidth={2}
                    strokeDasharray="6 6"
                    className={steps[i + 1].state === "active" ? "animate-dash" : ""}
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** Segmented comparison bars (e.g., legacy vs agentic). */
export function CompareBar({
  a,
  b,
  aLabel,
  bLabel,
  format = (v: number) => v.toLocaleString("en-IN"),
  aColor = "#C2CCDB",
  bColor = BRAND,
}: {
  a: number;
  b: number;
  aLabel: string;
  bLabel: string;
  format?: (v: number) => string;
  aColor?: string;
  bColor?: string;
}) {
  const m = Math.max(a, b, 1);
  return (
    <div className="space-y-2">
      {[
        { l: aLabel, v: a, c: aColor },
        { l: bLabel, v: b, c: bColor },
      ].map((r) => (
        <div key={r.l} className="flex items-center gap-2.5 min-w-0">
          <div className="w-[84px] shrink-0 truncate text-[11px] text-ink-500">{r.l}</div>
          <div className="flex-1 min-w-[32px] h-2.5 rounded-full bg-lilac overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{ width: `${Math.max(2, (r.v / m) * 100)}%`, background: r.c }}
            />
          </div>
          <div className="shrink-0 whitespace-nowrap text-right text-[11.5px] font-semibold text-ink tabular-nums">{format(r.v)}</div>
        </div>
      ))}
    </div>
  );
}
