import React, { useId } from "react";

const OUTER =
  "M 54.5 27.5 L 54.5 19 L 32 6 L 9.5 19 L 9.5 45 L 32 58 L 54.5 45 L 54.5 36.5 L 48.7 36.5 L 48.7 41.65 L 32 51.3 L 15.3 41.65 L 15.3 22.35 L 32 12.7 L 48.7 22.35 L 48.7 27.5 Z";
const INNER =
  "M 45.5 27.5 L 45.5 24.2 L 32 16.4 L 18.5 24.2 L 18.5 39.8 L 32 47.6 L 45.5 39.8 L 45.5 36.5 L 40.3 36.5 L 40.3 36.8 L 32 41.6 L 23.7 36.8 L 23.7 27.2 L 32 22.4 L 40.3 27.2 L 40.3 27.5 Z";
const SPARK = "M 32 24.5 Q 33.4 30.6 39.5 32 Q 33.4 33.4 32 39.5 Q 30.6 33.4 24.5 32 Q 30.6 30.6 32 24.5 Z";

/** ClauseCraft interlocking-clause emblem (brand kit: svg/clausecraft-icon*.svg). */
export function ClauseCraftMark({
  size = 32,
  variant = "light",
  className = "",
}: {
  size?: number;
  /** light = for light surfaces (obsidian outer ribbon); dark = for dark/brand surfaces (white outer ribbon) */
  variant?: "light" | "dark";
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const dark = variant === "dark";
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      role="img"
      aria-label="ClauseCraft"
      className={className}
    >
      <defs>
        <linearGradient id={`${id}c`} x1="18" y1="16" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={dark ? "#547BFF" : "#3B66FF"} />
          <stop offset="100%" stopColor={dark ? "#2952FF" : "#1E40EB"} />
        </linearGradient>
        <linearGradient id={`${id}e`} x1="25" y1="25" x2="39" y2="39" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={dark ? "#2EE5AE" : "#00D99E"} />
          <stop offset="100%" stopColor={dark ? "#00B884" : "#00A676"} />
        </linearGradient>
      </defs>
      <path d={OUTER} fill={dark ? "#FFFFFF" : "#0C1421"} />
      <path d={INNER} fill={`url(#${id}c)`} />
      <path d={SPARK} fill={`url(#${id}e)`} />
    </svg>
  );
}

/** Primary horizontal lockup: emblem + "ClauseCraft" wordmark (+ optional descriptor). */
export function ClauseCraftLogo({
  size = 36,
  showDescriptor = true,
  variant = "light",
  className = "",
}: {
  size?: number;
  showDescriptor?: boolean;
  variant?: "light" | "dark";
  className?: string;
}) {
  const dark = variant === "dark";
  return (
    <div className={`flex items-center gap-2.5 min-w-0 ${className}`}>
      <ClauseCraftMark size={size} variant={variant} className="shrink-0" />
      <div className="min-w-0 leading-none">
        <div
          className={`font-display font-bold text-[19px] tracking-[-0.03em] ${dark ? "text-white" : "text-ink"}`}
        >
          Clause<span className={dark ? "text-[#7592FF]" : "text-brand"}>Craft</span>
        </div>
        {showDescriptor && (
          <div
            className={`mt-1 hidden sm:block text-[8.5px] font-semibold uppercase tracking-[0.16em] truncate ${
              dark ? "text-[#94A3B8]" : "text-ink-500"
            }`}
          >
            Agentic Product Configurator
          </div>
        )}
      </div>
    </div>
  );
}

/** Craft Emerald 4-point spark — the agent-verified glyph from the brand system. */
export function AgentSpark({ size = 12, className = "", color = "#00B884" }: { size?: number; className?: string; color?: string }) {
  return (
    <svg viewBox="24 24 16 16" width={size} height={size} className={className} aria-hidden>
      <path d={SPARK} fill={color} />
    </svg>
  );
}
