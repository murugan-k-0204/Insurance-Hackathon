"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bot,
  Boxes,
  Calculator,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  FileCode2,
  LayoutGrid,
  Network,
  RefreshCw,
  Rocket,
  Workflow,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { agentDisplayName, agentTier, MODEL_TIERS, sanitize } from "@/lib/branding";
import { Donut, GlassCard, Legend, ModelBadge, StatusPill } from "@/components/ui/glass";
import { AgentSpark, ClauseCraftLogo, ClauseCraftMark } from "@/components/brand/ClauseCraftLogo";
import OverviewMatrixTab from "@/components/OverviewMatrixTab";
import AgentOpsTab from "@/components/AgentOpsTab";
import ZeroBrdBancsTab from "@/components/ZeroBrdBancsTab";
import ActuarialBiSandboxTab from "@/components/ActuarialBiSandboxTab";
import PartnerChannelsTab from "@/components/PartnerChannelsTab";
import { AdapterWorkbenchTab } from "@/components/AdapterWorkbenchTab";
import { ChannelLauncherTab } from "@/components/ChannelLauncherTab";

interface AgentRunLog {
  run_id: string;
  agent_name: string;
  workflow_stage: string;
  model_id: string;
  harness_engine: string;
  input_summary: string;
  tool_executions: Array<{
    step: number;
    tool_name: string;
    guard_verdict: string;
    result_preview: string;
  }>;
  reasoning_steps: string[];
  output_summary: string;
  prompt_tokens: number;
  completion_tokens: number;
  latency_ms: number;
  status: string;
  created_at: string;
}

type TabId = "overview" | "agents" | "studio" | "sandbox" | "channels" | "adapter" | "launcher";

const NAV_ITEMS: ReadonlyArray<{ id: TabId; label: string; icon: React.ElementType }> = [
  { id: "overview", label: "Executive Command", icon: LayoutGrid },
  { id: "agents", label: "Agent Control Tower", icon: Workflow },
  { id: "studio", label: "Zero-BRD Studio", icon: FileCode2 },
  { id: "sandbox", label: "Policy & BI Lab", icon: Calculator },
  { id: "channels", label: "Partner Hub", icon: Network },
  { id: "adapter", label: "Adapter Workbench", icon: Boxes },
  { id: "launcher", label: "Channel Launcher", icon: Rocket },
];

const TAB_IDS: ReadonlyArray<TabId> = NAV_ITEMS.map((n) => n.id);

export default function EnterpriseCommandWorkspace() {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [selectedUin, setSelectedUin] = useState<string | undefined>(undefined);
  const [selectedChannel, setSelectedChannel] = useState<string | undefined>(undefined);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [systemStatus, setSystemStatus] = useState<any>(null);
  const [agentLogs, setAgentLogs] = useState<AgentRunLog[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);

  const refreshGlobalTelemetry = useCallback(async () => {
    setRefreshing(true);
    try {
      const [st, logs] = await Promise.all([
        apiFetch("/api/system/status"),
        apiFetch<AgentRunLog[]>("/api/harness/logs"),
      ]);
      setSystemStatus(st);
      setAgentLogs(logs);
      setOnline(true);
    } catch {
      setOnline(false);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch("/api/system/status"),
      apiFetch<AgentRunLog[]>("/api/harness/logs"),
    ])
      .then(([st, logs]) => {
        if (cancelled) return;
        setSystemStatus(st);
        setAgentLogs(logs);
        setOnline(true);
      })
      .catch(() => {
        if (!cancelled) setOnline(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleNavigate = (tab: string, target?: string) => {
    if (tab === "studio") {
      if (target) setSelectedUin(target);
      setActiveTab("studio");
    } else if (tab === "channels") {
      if (target) setSelectedChannel(target);
      setActiveTab("channels");
    } else if ((TAB_IDS as ReadonlyArray<string>).includes(tab)) {
      setActiveTab(tab as TabId);
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab]);

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="relative min-h-screen flex flex-col">
      {/* Soft background */}
      <div className="app-canvas" aria-hidden>
        <div className="app-orb animate-float h-[560px] w-[560px] -top-52 -left-40 bg-brand/15" />
        <div className="app-orb animate-float-slow h-[480px] w-[480px] top-1/3 -right-48 bg-[#7592FF]/15" />
        <div className="app-orb animate-float h-[420px] w-[420px] bottom-[-180px] left-1/3 bg-mint/10" />
      </div>

      {/* Top bar */}
      <header className="sticky top-0 z-30 px-3 sm:px-5 pt-3">
        <div className="glass-strong max-w-[1560px] mx-auto px-4 sm:px-5 h-16 flex items-center justify-between gap-4 !rounded-2xl">
          <ClauseCraftLogo size={38} />
          <h1 className="sr-only">ClauseCraft</h1>

          <div className="flex items-center gap-2">
            <div className="hidden xl:flex items-center gap-1.5 px-1.5 py-1 rounded-full bg-lilac/70 border border-ink/5">
              <ModelBadge tier="fast" size="xs" />
              <ModelBadge tier="standard" size="xs" />
              <ModelBadge tier="critical" size="xs" />
            </div>
            <StatusPill
              tone={online === false ? "rose" : online ? "emerald" : "slate"}
              pulse={!!online}
              className="hidden sm:inline-flex"
            >
              {online === false ? "API offline" : online ? "All agents online" : "Connecting"}
            </StatusPill>
            <button onClick={() => setDrawerOpen(true)} className="btn-ghost !py-2">
              <Bot className="w-4 h-4 text-brand" />
              <span className="hidden sm:inline">Agent Activity</span>
              <span className="inline-flex items-center gap-1 px-1.5 rounded-md bg-mint-50 text-[#008A63] text-[10px] font-semibold tabular-nums">
                <AgentSpark size={9} />
                {agentLogs.length}
              </span>
            </button>
            <button onClick={refreshGlobalTelemetry} title="Refresh" className="btn-ghost !p-2.5">
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      <div className="relative z-10 flex-1 w-full max-w-[1560px] mx-auto px-3 sm:px-5 py-4 flex gap-5">
        {/* Sidebar */}
        <aside className="hidden lg:flex flex-col w-[240px] shrink-0">
          <div className="sticky top-[92px] space-y-4">
            <GlassCard className="p-2">
              <div className="label-caps px-3 pt-2 pb-2">Workspaces</div>
              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveTab(item.id)}
                      className={`group w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition cursor-pointer ${
                        active
                          ? "bg-brand text-white shadow-[0_10px_24px_-10px_rgba(41,82,255,0.8)]"
                          : "text-ink-600 hover:bg-lilac/70"
                      }`}
                    >
                      <div
                        className={`h-8 w-8 rounded-lg flex items-center justify-center transition ${
                          active ? "bg-white/20 text-white" : "bg-lilac text-brand group-hover:bg-white"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className={`text-[13px] font-medium ${active ? "text-white" : "text-ink"}`}>
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </GlassCard>

            <GlassCard className="p-4 space-y-2">
              <div className="label-caps">Model tiers</div>
              {(["critical", "standard", "fast", "open"] as const).map((t) => (
                <div key={t}>
                  <ModelBadge tier={t} />
                </div>
              ))}
            </GlassCard>

            <GlassCard className="p-4 space-y-2.5 text-[11.5px]">
              <div className="label-caps">Platform health</div>
              <HealthRow
                icon={Database}
                label="PostgreSQL"
                value={systemStatus?.infrastructure?.database ? "Online" : "—"}
                ok={!!systemStatus}
              />
              <HealthRow icon={Cpu} label="Agent runtime" value={online ? "Active" : "—"} ok={!!online} />
              <HealthRow
                icon={Activity}
                label="Agent runs"
                value={String(systemStatus?.kpis?.harness_agent_runs ?? agentLogs.length)}
                ok
              />
            </GlassCard>
          </div>
        </aside>

        {/* Main */}
        <main className="flex-1 min-w-0">
          {/* Mobile nav */}
          <nav className="lg:hidden flex gap-1.5 overflow-x-auto pb-3 -mx-1 px-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`shrink-0 px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition cursor-pointer ${
                    active ? "bg-brand border-brand text-white" : "bg-white/80 border-ink/5 text-ink"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 text-[11px] text-ink-400 mb-3">
            <span>Workspace</span>
            <span>/</span>
            <span className="text-ink font-medium">{activeNav.label}</span>
          </div>

          <div key={activeTab} className="animate-fade-up">
            {activeTab === "overview" && <OverviewMatrixTab status={systemStatus} onNavigate={handleNavigate} />}
            {activeTab === "agents" && <AgentOpsTab onNavigate={handleNavigate} />}
            {activeTab === "studio" && (
              <ZeroBrdBancsTab initialUin={selectedUin} onDataMutated={refreshGlobalTelemetry} />
            )}
            {activeTab === "sandbox" && <ActuarialBiSandboxTab />}
            {activeTab === "channels" && (
              <PartnerChannelsTab initialChannel={selectedChannel} onDataMutated={refreshGlobalTelemetry} />
            )}
            {activeTab === "adapter" && <AdapterWorkbenchTab onOpenLauncher={() => setActiveTab("launcher")} />}
            {activeTab === "launcher" && <ChannelLauncherTab onOpenWorkbench={() => setActiveTab("adapter")} />}
          </div>
        </main>
      </div>

      <AgentActivityDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} logs={agentLogs} />
    </div>
  );
}

function HealthRow({
  icon: Icon,
  label,
  value,
  ok,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  ok: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-ink-500">
        <Icon className="w-3.5 h-3.5" />
        {label}
      </span>
      <span className="flex items-center gap-1.5 text-ink font-medium">
        <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-mint" : "bg-ink-300"}`} />
        {value}
      </span>
    </div>
  );
}

function AgentActivityDrawer({
  open,
  onClose,
  logs,
}: {
  open: boolean;
  onClose: () => void;
  logs: AgentRunLog[];
}) {
  const stats = useMemo(() => {
    const tokens = logs.reduce((a, l) => a + (l.prompt_tokens || 0) + (l.completion_tokens || 0), 0);
    const avgLatency = logs.length ? logs.reduce((a, l) => a + (l.latency_ms || 0), 0) / logs.length : 0;
    const tiers = { critical: 0, standard: 0, fast: 0, open: 0 };
    logs.forEach((l) => {
      tiers[agentTier(l.agent_name).tier] += 1;
    });
    return { tokens, avgLatency, tiers };
  }, [logs]);

  return (
    <>
      <div
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-ink/20 backdrop-blur-sm transition-opacity ${
          open ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />
      <aside
        className={`fixed top-0 right-0 z-50 h-full w-full sm:w-[520px] p-3 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="glass-strong h-full flex flex-col overflow-hidden">
          <div className="p-5 border-b border-ink/5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-semibold text-ink flex items-center gap-2">
                <span className="h-9 w-9 rounded-lg bg-ink flex items-center justify-center">
                  <ClauseCraftMark size={24} variant="dark" />
                </span>
                Agent Activity
              </h3>
              <button onClick={onClose} className="btn-ghost !p-2">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-[auto_1fr] gap-4 items-center">
              <Donut
                size={104}
                thickness={12}
                centerValue={logs.length}
                centerLabel="runs"
                segments={(["critical", "standard", "fast", "open"] as const).map((t) => ({
                  label: MODEL_TIERS[t].label,
                  value: stats.tiers[t],
                  color: MODEL_TIERS[t].color,
                }))}
              />
              <div className="space-y-3">
                <Legend
                  items={(["critical", "standard", "fast", "open"] as const).map((t) => ({
                    label: MODEL_TIERS[t].label,
                    color: MODEL_TIERS[t].color,
                    value: stats.tiers[t],
                  }))}
                />
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="glass-inset px-3 py-2">
                    <div className="text-ink-400">Tokens</div>
                    <div className="text-ink font-semibold tabular-nums">{stats.tokens.toLocaleString("en-IN")}</div>
                  </div>
                  <div className="glass-inset px-3 py-2">
                    <div className="text-ink-400">Avg latency</div>
                    <div className="text-ink font-semibold tabular-nums">{(stats.avgLatency / 1000).toFixed(2)}s</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {logs.length === 0 ? (
              <div className="text-xs text-ink-400 text-center py-10">No agent runs yet</div>
            ) : (
              logs.map((log) => {
                const ok = log.status === "COMPLETED";
                return (
                  <div key={log.run_id} className="glass p-4 !rounded-2xl space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink truncate">{agentDisplayName(log.agent_name)}</div>
                        <div className="text-[10.5px] text-ink-400 font-mono truncate">
                          {log.run_id} · {sanitize(log.workflow_stage)}
                        </div>
                      </div>
                      <ModelBadge agentName={log.agent_name} size="xs" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
                      <StatusPill tone={ok ? "emerald" : "amber"}>{ok ? "Completed" : "Completed · failover"}</StatusPill>
                      <span className="inline-flex items-center gap-1 text-ink-500">
                        <Clock className="w-3 h-3" /> {(log.latency_ms / 1000).toFixed(2)}s
                      </span>
                      <span className="inline-flex items-center gap-1 text-ink-500">
                        <Cpu className="w-3 h-3" />
                        {(log.prompt_tokens + log.completion_tokens || 0).toLocaleString("en-IN")} tokens
                      </span>
                      <span className="text-ink-400">
                        {log.created_at ? new Date(log.created_at).toLocaleString("en-IN") : ""}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-ink-600 line-clamp-2">{sanitize(log.input_summary)}</p>
                    {(log.tool_executions?.length ?? 0) > 0 && (
                      <div className="glass-inset p-2.5 space-y-1">
                        {log.tool_executions.map((te, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                            <span className="text-brand truncate">↳ {te.tool_name}()</span>
                            <span
                              className={`flex items-center gap-1 ${
                                /allow|pass|ok/i.test(te.guard_verdict) ? "text-mint" : "text-amberx"
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {sanitize(te.guard_verdict)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
