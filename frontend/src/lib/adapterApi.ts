// Typed client for the Adapter Workbench (/api/adapter/*) and Channel Launcher (/api/launcher/*).
import { apiFetch } from "./api";

/* ───────────────────────────── shared ───────────────────────────── */

export type ProductType = "TERM" | "ULIP" | "RETIREMENT";
export type ChannelCode = "policybazaar" | "bancassurance" | "d2c" | "acko";
export type Operation = "quote" | "new_business";
export type AgentTier = "critical" | "standard" | "fast" | "open";
export type PasMode = "SIMULATED" | "LIVE";
export type BuildStatus = "MAPPED" | "GENERATED" | "TESTED" | "LIVE" | "BLOCKED";
export type MatrixStatus = BuildStatus | "NOT_STARTED";

export interface AgentRun {
  run_id: string;
  agent: string;
  display_name: string;
  model_label: string;
  tier: AgentTier;
  status: string;
  latency_ms: number;
  steps: string[];
}

/* ───────────────────────────── config ───────────────────────────── */

export interface AdapterProductOption {
  code: ProductType;
  label: string;
}
export interface AdapterChannelOption {
  code: ChannelCode;
  name: string;
  kind: string;
}
export interface AdapterAgentDef {
  key: string;
  name: string;
  agent: string;
  model_label: string;
  tier: AgentTier;
}
export interface AdapterLlmStatus {
  key: string;
  display_name: string;
  status: "ready" | "unconfigured" | "fallback";
  endpoint?: string;
}
export interface AdapterConfig {
  app_name: string;
  tagline: string;
  products: AdapterProductOption[];
  channels: AdapterChannelOption[];
  agents: AdapterAgentDef[];
  llm: AdapterLlmStatus[];
  pas_mode: PasMode;
  launcher_url: string;
  deploy_threshold: number;
}

export interface AdapterSample {
  file: string;
  product_type: ProductType;
  label: string;
}

/* ───────────────────────────── specs ───────────────────────────── */

export interface MinMax {
  min: number | null;
  max: number | null;
}

export interface CanonicalSpec {
  schema_version: string;
  spec_id: string;
  product: { product_type: ProductType; product_name: string; uin: string; insurer: string };
  eligibility: { entry_age: MinMax; maturity_age: MinMax; genders: string[] };
  coverage: {
    sum_assured: MinMax;
    policy_term: MinMax & { options?: number[] };
    premium_payment_term: { options: string[] };
    premium_payment_modes: string[];
  };
  premium: { min_annual_premium: number | null; max_annual_premium: number | null; gst_rate_pct: number | null };
  benefits: { death_benefit?: string; maturity_benefit?: string; riders?: string[] };
  type_specific: Record<string, unknown>;
  regulatory: { free_look_days: number | null; grace_period_days: number | null; suicide_exclusion_months: number | null };
  provenance: {
    source_pdf: string;
    pdf_sha256: string;
    pages: number;
    extractor: string;
    llm_enriched_paths: string[];
  };
  integrity: { rules_hash: string; locked: boolean; guideline_pack: string; guideline_hash: string };
  [key: string]: unknown;
}

export interface SpecStats {
  pages: number;
  chars: number;
  fields_total: number;
  fields_extracted: number;
  fields_llm: number;
  fields_default: number;
  completeness_pct: number;
  elapsed_ms: number;
}

export type EvidenceSource = "pdf" | "llm" | "guideline";
export interface SpecEvidence {
  path: string;
  value: unknown;
  page: number | null;
  snippet: string;
  source: EvidenceSource;
}

export interface SpecExtractResponse {
  spec_id: string;
  rules_hash: string;
  spec: CanonicalSpec;
  stats: SpecStats;
  evidence: SpecEvidence[];
  agent_run: AgentRun | null;
}

export interface SpecSummary {
  spec_id: string;
  product_type: ProductType;
  product_name: string;
  uin: string;
  rules_hash: string;
  completeness_pct: number;
  created_at: string;
}

export interface ExtractSpecInput {
  product_type: ProductType;
  file?: File | Blob | null;
  sample_file?: string | null;
  use_llm?: boolean;
}

/* ───────────────────────────── channels ───────────────────────────── */

export interface ChannelConsent {
  granted: boolean;
  token_hint: string | null;
  granted_at: string | null;
  scopes: string[];
  consent_id?: string;
  expires_at?: string | null;
  partner?: string;
}

export interface ChannelInfo {
  code: ChannelCode;
  name: string;
  kind: string;
  spec_url: string;
  consent: ChannelConsent;
  spec_fetched: boolean;
  spec_hash: string | null;
}

export interface ConsentResponse {
  granted: boolean;
  consent_id: string;
  token_hint: string;
  scopes: string[];
  granted_at: string;
  expires_at: string;
  partner: string;
}

export interface ApiField {
  path: string;
  name: string;
  type: string;
  format: string | null;
  enum: (string | number | boolean)[] | null;
  required: boolean;
  description: string;
  example: unknown;
}

export interface ChannelOperationSpec {
  method: string;
  path: string;
  summary: string;
  request_fields: ApiField[];
  response_fields: ApiField[];
  request_example: Record<string, unknown>;
}

export interface ChannelSpecResponse {
  channel_code: ChannelCode;
  channel_name: string;
  spec_url: string;
  spec_hash: string;
  openapi_version: string;
  title: string;
  version: string;
  consent: ChannelConsent;
  operations: Partial<Record<Operation, ChannelOperationSpec>>;
  agent_run: AgentRun | null;
}

/* ───────────────────────────── mapping ───────────────────────────── */

export type MapMethod = "embedding" | "llm" | "exact" | "passthrough";
export type MapStatus = "mapped" | "passthrough" | "unmapped" | "low_confidence";

export interface MapRow {
  channel_field: string;
  channel_type: string;
  canonical_field: string | null;
  confidence: number;
  scores: { graph: number; text: number; type: number };
  method: MapMethod;
  transform: string;
  transform_detail: string | null;
  rule_binding: string | null;
  required: boolean;
  status: MapStatus;
}

export interface RuleBinding {
  canonical: string;
  rule_path: string;
  constraint: string;
  operation: Operation;
}

export type EmbeddingGroup = "channel" | "canonical" | "rule";
export interface EmbeddingPoint {
  id: string;
  label: string;
  group: EmbeddingGroup;
  x: number;
  y: number;
}

export interface MappingStats {
  coverage_pct: number;
  mean_confidence: number;
  mapped: number;
  passthrough: number;
  unmapped: number;
  llm_reviewed: number;
  llm_status: "embedding_only" | "reviewed" | "unavailable";
}

export interface MappingResponse {
  adapter_id: string;
  spec_id: string;
  channel_code: ChannelCode;
  product_type: ProductType;
  status: BuildStatus;
  operations: Partial<Record<Operation, { request: MapRow[]; response: MapRow[] }>>;
  rule_bindings: RuleBinding[];
  embedding: {
    method: string;
    dimensions: number;
    graph: { nodes: number; edges: number };
    points: EmbeddingPoint[];
  };
  stats: MappingStats;
  agent_run: AgentRun | null;
}

/* ───────────────────────────── builds ───────────────────────────── */

export interface AdapterFile {
  name: string;
  language: string;
  lines: number;
  content: string;
}

export interface Entrypoint {
  operation: Operation;
  method: string;
  path: string;
}

export interface GenerateResponse {
  adapter_id: string;
  files: AdapterFile[];
  entrypoints: Entrypoint[];
  rules_hash: string;
  agent_run: AgentRun | null;
}

export type TestCategory = "happy_path" | "boundary" | "negative" | "contract" | "integrity";

export interface TestCase {
  id: string;
  operation: Operation;
  category: TestCategory;
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
  latency_ms: number;
  pas_mode: PasMode | string;
  detail: string;
  request: unknown;
  response: unknown;
}

export interface TestSummary {
  total: number;
  passed: number;
  failed: number;
  pass_rate: number;
  by_category: Partial<Record<TestCategory, { total: number; passed: number }>>;
}

export interface ConfidenceComponent {
  key: string;
  label: string;
  value: number;
  weight: number;
}

export interface TestResponse {
  adapter_id: string;
  test_run_id: string;
  cases: TestCase[];
  summary: TestSummary;
  confidence: { score: number; grade: "A" | "B" | "C" | "D"; components: ConfidenceComponent[] };
  agent_run: AgentRun | null;
}

export interface ExampleResponse {
  operation: Operation;
  payload: Record<string, unknown>;
}

export interface TraceStep {
  step: "inbound_transform" | "rule_validation" | "pas_call" | "outbound_transform" | string;
  detail: string;
  ms: number;
  ok: boolean;
}

export interface SimulateResponse {
  status_code: number;
  body: unknown;
  headers: Record<string, string>;
  trace: TraceStep[];
  pas_mode: PasMode | string;
  latency_ms: number;
}

export interface DeployEndpoint {
  operation: Operation;
  method: string;
  path: string;
  url: string;
}

export interface SmokeResult {
  operation: Operation;
  status_code: number;
  ok: boolean;
  latency_ms: number;
}

export interface DeployResponse {
  deployment_id: string;
  adapter_id: string;
  status: "LIVE" | "BLOCKED";
  gate: { threshold: number; score: number; passed: boolean };
  gateway: { url: string; docs_url: string; started: boolean; healthy: boolean };
  endpoints: DeployEndpoint[];
  smoke: SmokeResult[];
  rules_hash: string;
  agent_run: AgentRun | null;
}

export interface BuildSummary {
  adapter_id: string;
  channel_code: ChannelCode;
  channel_name: string;
  product_type: ProductType;
  spec_id: string;
  status: BuildStatus;
  confidence: number | null;
  rules_hash: string;
  created_at: string;
  updated_at: string;
}

export interface BuildDetail extends BuildSummary {
  mapping: MappingResponse;
  files: AdapterFile[] | null;
  entrypoints?: Entrypoint[] | null;
  test: TestResponse | null;
  deployment: DeployResponse | null;
}

export interface PipelineResult {
  channel_code: ChannelCode;
  adapter_id: string | null;
  status: string;
  confidence: number | null;
  coverage_pct: number | null;
  pass_rate: number | null;
  deployed: boolean;
  error: string | null;
}

export interface PipelineResponse {
  spec_id: string;
  results: PipelineResult[];
  elapsed_ms: number;
  agent_runs: AgentRun[];
}

/* ───────────────────────────── launcher ───────────────────────────── */

export interface LauncherApi {
  channel_code: ChannelCode;
  channel_name: string;
  product_type: ProductType;
  operation: Operation;
  method: string;
  path: string;
  url: string;
  live: boolean;
  last_status: number | null;
  last_latency_ms: number | null;
  adapter_id: string | null;
}

export interface MatrixCell {
  channel_code: ChannelCode;
  status: MatrixStatus;
  confidence: number | null;
  pass_rate: number | null;
  adapter_id: string | null;
}

export interface TestRunSummary {
  test_run_id: string;
  adapter_id: string;
  channel_code: ChannelCode;
  product_type: ProductType;
  source: "TESTER_AGENT" | "LAUNCHER" | "CONSOLE";
  total: number;
  passed: number;
  failed: number;
  pass_rate: number;
  created_at: string;
}

export type TestRunWithCases = TestRunSummary & { cases: TestCase[] };

export interface LauncherOverview {
  gateway: { url: string; docs_url: string; healthy: boolean; uptime_s: number; adapters_loaded: number };
  kpis: {
    live_apis: number;
    total_apis: number;
    adapters_live: number;
    tests_run: number;
    pass_rate: number;
    avg_confidence: number;
    rule_overwrites: number;
  };
  apis: LauncherApi[];
  matrix: { product_type: ProductType; cells: MatrixCell[] }[];
  latest_tests: TestRunSummary[];
  integrity: { rule_overwrites: number; write_attempts_blocked: number; verified: boolean; checked_at: string };
}

export interface RunSuiteResponse {
  runs: TestRunWithCases[];
  elapsed_ms: number;
}

export interface InvokeInput {
  channel_code: ChannelCode;
  product_type: ProductType;
  operation: Operation;
  payload: unknown;
}

export interface InvokeResponse {
  url: string;
  status_code: number;
  body: unknown;
  headers: Record<string, string>;
  latency_ms: number;
  pas_mode: PasMode | string;
  curl: string;
}

export type LedgerAction =
  | "READ_RULES"
  | "BIND_RULES"
  | "EMBED_RULES"
  | "WRITE_ATTEMPT_BLOCKED"
  | "VERIFY_HASH"
  | "DEPLOY_HASH_CHECK";

export interface IntegrityLedgerEntry {
  at: string;
  agent: string;
  display_name: string;
  action: LedgerAction | string;
  target: string;
  rules_hash: string;
  outcome: "OK" | "BLOCKED" | "MISMATCH";
}

export interface IntegrityResponse {
  verified: boolean;
  rule_overwrites: number;
  write_attempts_blocked: number;
  products: {
    spec_id: string;
    product_type: ProductType;
    product_name: string;
    spec_hash: string;
    adapters: {
      adapter_id: string;
      channel_code: ChannelCode;
      adapter_hash: string;
      deployed_hash: string | null;
      match: boolean;
    }[];
  }[];
  ledger: IntegrityLedgerEntry[];
}

/* ───────────────────────────── helpers ───────────────────────────── */

const json = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body ?? {}) });
const enc = encodeURIComponent;

/* ───────────────────────────── adapter endpoints ───────────────────────────── */

export const getAdapterConfig = () => apiFetch<AdapterConfig>("/api/adapter/config");

export const getAdapterSamples = () => apiFetch<AdapterSample[]>("/api/adapter/samples");

export function extractSpec(input: ExtractSpecInput): Promise<SpecExtractResponse> {
  const fd = new FormData();
  fd.append("product_type", input.product_type);
  if (input.file) fd.append("file", input.file);
  if (input.sample_file) fd.append("sample_file", input.sample_file);
  fd.append("use_llm", input.use_llm === false ? "false" : "true");
  return apiFetch<SpecExtractResponse>("/api/adapter/specs/extract", { method: "POST", body: fd });
}

export const listSpecs = () => apiFetch<SpecSummary[]>("/api/adapter/specs");

export const getSpec = (specId: string) => apiFetch<SpecExtractResponse>(`/api/adapter/specs/${enc(specId)}`);

export const listChannels = () => apiFetch<ChannelInfo[]>("/api/adapter/channels");

export const grantConsent = (code: ChannelCode) =>
  apiFetch<ConsentResponse>(`/api/adapter/channels/${enc(code)}/consent`, json({}));

export const fetchChannelSpec = (code: ChannelCode, specUrl?: string) =>
  apiFetch<ChannelSpecResponse>(
    `/api/adapter/channels/${enc(code)}/fetch-spec`,
    json(specUrl ? { spec_url: specUrl } : {})
  );

export const createMapping = (specId: string, channelCode: ChannelCode) =>
  apiFetch<MappingResponse>("/api/adapter/mappings", json({ spec_id: specId, channel_code: channelCode }));

export const generateAdapter = (adapterId: string) =>
  apiFetch<GenerateResponse>(`/api/adapter/builds/${enc(adapterId)}/generate`, json({}));

export const testAdapter = (adapterId: string) =>
  apiFetch<TestResponse>(`/api/adapter/builds/${enc(adapterId)}/test`, json({}));

export const getBuildExample = (adapterId: string, operation: Operation) =>
  apiFetch<ExampleResponse>(`/api/adapter/builds/${enc(adapterId)}/example?operation=${enc(operation)}`);

export const simulateAdapter = (adapterId: string, operation: Operation, payload: unknown) =>
  apiFetch<SimulateResponse>(`/api/adapter/builds/${enc(adapterId)}/simulate`, json({ operation, payload }));

export const deployAdapter = (adapterId: string) =>
  apiFetch<DeployResponse>(`/api/adapter/builds/${enc(adapterId)}/deploy`, json({}));

export const listBuilds = () => apiFetch<BuildSummary[]>("/api/adapter/builds");

export const getBuild = (adapterId: string) => apiFetch<BuildDetail>(`/api/adapter/builds/${enc(adapterId)}`);

export const runPipeline = (specId: string, channelCodes: ChannelCode[], deploy = true) =>
  apiFetch<PipelineResponse>(
    "/api/adapter/pipeline",
    json({ spec_id: specId, channel_codes: channelCodes, deploy })
  );

/* ───────────────────────────── launcher endpoints ───────────────────────────── */

export const getLauncherOverview = () => apiFetch<LauncherOverview>("/api/launcher/overview");

export const runLauncherSuite = (adapterIds?: string[]) =>
  apiFetch<RunSuiteResponse>("/api/launcher/run-suite", json(adapterIds && adapterIds.length ? { adapter_ids: adapterIds } : {}));

export const invokeLauncher = (input: InvokeInput) =>
  apiFetch<InvokeResponse>("/api/launcher/invoke", json(input));

export const getLauncherExample = (channelCode: ChannelCode, productType: ProductType, operation: Operation) =>
  apiFetch<{ payload: Record<string, unknown> }>(
    `/api/launcher/example?channel_code=${enc(channelCode)}&product_type=${enc(productType)}&operation=${enc(operation)}`
  );

export const listLauncherTestRuns = (limit = 50) =>
  apiFetch<TestRunWithCases[]>(`/api/launcher/test-runs?limit=${limit}`);

export const getLauncherIntegrity = () => apiFetch<IntegrityResponse>("/api/launcher/integrity");

/* ───────────────────────────── constants ───────────────────────────── */

export const CHANNEL_CODES: ChannelCode[] = ["policybazaar", "bancassurance", "d2c", "acko"];
export const OPERATIONS: Operation[] = ["quote", "new_business"];
export const OPERATION_LABEL: Record<Operation, string> = { quote: "Quote", new_business: "New business" };
