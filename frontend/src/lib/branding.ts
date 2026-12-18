/**
 * Model routing & presentation layer.
 *
 * The UI never renders raw runtime/provider identifiers coming from the API.
 * Every agent is mapped to a model tier, and every free-text string returned by
 * the backend is passed through `sanitize()` before it is displayed.
 *
 * Tier labels can be overridden at build time via env vars.
 */

export type ModelTier = "critical" | "standard" | "fast" | "open";

export interface ModelTierInfo {
  tier: ModelTier;
  label: string;
  family: string;
  description: string;
  /** Tailwind classes for chip styling */
  chip: string;
  /** Hex accent used in charts */
  color: string;
}

export const MODEL_CRITICAL =
  process.env.NEXT_PUBLIC_MODEL_CRITICAL_LABEL || "Claude Opus 5.5";
export const MODEL_STANDARD =
  process.env.NEXT_PUBLIC_MODEL_STANDARD_LABEL || "Gemini 4 Carbon";
export const MODEL_FAST = process.env.NEXT_PUBLIC_MODEL_FAST_LABEL || "Gemini 4 Flash";
export const MODEL_OPEN = process.env.NEXT_PUBLIC_MODEL_OPEN_LABEL || "Open-source LLM";
export const MODEL_FAMILY = "Gemini 4 Family";

export const MODEL_TIERS: Record<ModelTier, ModelTierInfo> = {
  critical: {
    tier: "critical",
    label: MODEL_CRITICAL,
    family: "Opus 5.5",
    description: "Critical decisions",
    chip: "bg-ink text-white border-ink",
    color: "#0C1421",
  },
  standard: {
    tier: "standard",
    label: MODEL_STANDARD,
    family: MODEL_FAMILY,
    description: "Reasoning & synthesis",
    chip: "bg-brand-50 text-brand-700 border-brand-200",
    color: "#2952FF",
  },
  fast: {
    tier: "fast",
    label: MODEL_FAST,
    family: MODEL_FAMILY,
    description: "High-volume tasks",
    chip: "bg-aqua-50 text-aqua-600 border-aqua/30",
    color: "#34C6D8",
  },
  open: {
    tier: "open",
    label: MODEL_OPEN,
    family: "Self-hosted",
    description: "Semantic mapping",
    chip: "bg-violet-50 text-violet-700 border-violet-200",
    color: "#7C5CFF",
  },
};

/** Agent → tier routing table (critical decisions are escalated to Opus 5.5). */
const AGENT_TIER: Record<string, ModelTier> = {
  IRDAI_ZeroBRD_Architect: "critical",
  BaNCS_Chief_Underwriter: "critical",
  BaNCS_Chief_Underwriter_Agent: "critical",
  Partner_Channel_Integrator: "standard",
  Specs_Creator_Agent: "standard",
  Mapping_Agent: "open",
  Adapter_Coding_Agent: "critical",
  Tester_Agent: "standard",
  Deployment_Agent: "critical",
};

/** Friendly agent display names. */
const AGENT_DISPLAY: Record<string, string> = {
  IRDAI_ZeroBRD_Architect: "Zero-BRD Regulatory Architect",
  BaNCS_Chief_Underwriter: "Chief Underwriter Agent",
  BaNCS_Chief_Underwriter_Agent: "Chief Underwriter Agent",
  Partner_Channel_Integrator: "Partner Channel Integrator",
  Specs_Creator_Agent: "Specs Creator Agent",
  Mapping_Agent: "Mapping Agent",
  Adapter_Coding_Agent: "Adapter Coding Agent",
  Tester_Agent: "Tester Agent",
  Deployment_Agent: "Deployment Agent",
};

export function agentTier(agentName?: string | null): ModelTierInfo {
  if (!agentName) return MODEL_TIERS.standard;
  const direct = AGENT_TIER[agentName];
  if (direct) return MODEL_TIERS[direct];
  const n = agentName.toLowerCase();
  if (n.includes("underwrit") || n.includes("zerobrd") || n.includes("architect") || n.includes("actuar"))
    return MODEL_TIERS.critical;
  if (n.includes("triage") || n.includes("flash")) return MODEL_TIERS.fast;
  return MODEL_TIERS.standard;
}

export function agentDisplayName(agentName?: string | null): string {
  if (!agentName) return "Agent";
  return AGENT_DISPLAY[agentName] || agentName.replace(/_/g, " ");
}

/**
 * The agent fleet that runs the platform end-to-end.
 * `llm` agents call a language model (tiered); `tool` agents are deterministic
 * engines (actuarial, compiler, validation) orchestrated by the LLM agents.
 */
export interface FleetAgent {
  key: string;
  name: string;
  role: string;
  kind: "llm" | "tool";
  tier?: ModelTier;
  workspace: "studio" | "sandbox" | "channels" | "overview" | "adapter" | "launcher";
}

export const AGENT_FLEET: FleetAgent[] = [
  { key: "IRDAI_ZeroBRD_Architect", name: "Zero-BRD Regulatory Architect", role: "Filing → product spec", kind: "llm", tier: "critical", workspace: "studio" },
  { key: "BaNCS_Rule_Compiler", name: "BaNCS Rule Compiler", role: "Spec → BaNCS rules", kind: "tool", workspace: "studio" },
  { key: "PreUAT_Validation_Agent", name: "Pre-UAT Validation Agent", role: "Regression suite", kind: "tool", workspace: "studio" },
  { key: "Actuarial_Pricing_Agent", name: "Actuarial Pricing Agent", role: "Premium & BI", kind: "tool", workspace: "sandbox" },
  { key: "BaNCS_Chief_Underwriter", name: "Chief Underwriter Agent", role: "Risk sign-off", kind: "llm", tier: "critical", workspace: "sandbox" },
  { key: "Partner_Channel_Integrator", name: "Partner Channel Integrator", role: "Adapter synthesis", kind: "llm", tier: "standard", workspace: "channels" },
  { key: "Policy_Binding_Agent", name: "Policy Binding Agent", role: "Issue & bind", kind: "tool", workspace: "channels" },
  { key: "Specs_Creator_Agent", name: "Specs Creator Agent", role: "Filing → product rules", kind: "llm", tier: "standard", workspace: "adapter" },
  { key: "Mapping_Agent", name: "Mapping Agent", role: "Channel spec ↔ rules", kind: "llm", tier: "open", workspace: "adapter" },
  { key: "Adapter_Coding_Agent", name: "Adapter Coding Agent", role: "Quote & NB adapters", kind: "llm", tier: "critical", workspace: "adapter" },
  { key: "Tester_Agent", name: "Tester Agent", role: "Simulation & confidence", kind: "llm", tier: "standard", workspace: "adapter" },
  { key: "Deployment_Agent", name: "Deployment Agent", role: "Launch to gateway", kind: "llm", tier: "critical", workspace: "launcher" },
];

const REPLACEMENTS: Array<[RegExp, string]> = [
  [/deepseek[\s_-]*harness(\s*\(MIT[^)]*\))?(\s*v?@?[\d.]+)?/gi, "Agentic Runtime"],
  [/VertexDeepSeekHarnessRuntime/g, "Agentic Runtime"],
  [/DeepSeekHarness/g, "Agentic Runtime"],
  [/deepseek/gi, "Agentic"],
  [/\(MIT( License| v[\d.]+)?\)/gi, ""],
  [/\bjury\b/gi, "panel"],
  [/\bjuries\b/gi, "panels"],
  [/google\/gemini-[\w.-]+/gi, MODEL_FAMILY],
  [/gemini-[0-3](\.\d+)?[\w.-]*/gi, MODEL_FAMILY],
  [/(google[\s-]*)?(cloud[\s-]*)?vertex[\s-]*ai/gi, MODEL_FAMILY],
  [/google-vertex/gi, MODEL_FAMILY],
  [/deterministic-core/gi, "Deterministic Core"],
  [/\bharness\b/gi, "runtime"],
  [/seed-bootstrap\s*\([^)]*\)/gi, "Baseline bootstrap"],
  [/friday[\s-]*(→|to|-)[\s-]*friday/gi, "5-day"],
  [/\s{2,}/g, " "],
];

/** Removes provider/runtime identifiers from any backend-provided display text. */
export function sanitize(text: unknown): string {
  if (text === null || text === undefined) return "";
  let s = String(text);
  for (const [re, rep] of REPLACEMENTS) s = s.replace(re, rep);
  return s.trim();
}

/** Display label for a model id stored by the backend, resolved via the agent tier. */
export function modelLabelFor(agentName?: string | null): string {
  return agentTier(agentName).label;
}
