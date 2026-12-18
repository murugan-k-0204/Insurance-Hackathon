# ClauseCraft — Agentic Insurance Product Configurator

ClauseCraft turns an IRDAI product filing into BaNCS-ready product rules, prices and underwrites it, and distributes it through partner channels using autonomous agents.

It includes the **BaNCS Distribution Channel Adapter – Workbench**: *Launch your product through channels*.

---

## Stack

| Layer | Technology | Address |
| :--- | :--- | :--- |
| Workbench UI | Next.js 16.5 (App Router, React 19, Tailwind v4) | http://localhost:3000 |
| Core API | Python 3.12 + FastAPI (managed by `uv`) | http://127.0.0.1:8000 (`/docs`) |
| Channel Gateway | FastAPI app that serves the deployed channel adapters | http://127.0.0.1:8100 (`/docs`) |
| Database | PostgreSQL 16 (embedded via `pgserver`, auto-started) | `127.0.0.1:5432 / bancs_velocity` |
| Models | Gemini 4 Carbon · Gemini 4 Flash · Claude Opus 5.5 (critical) · Open-source LLM (optional) | `backend/config/connections.toml` |

---

## Quick start (Windows / PowerShell)

### Prerequisites
* [uv](https://docs.astral.sh/uv/)
* Node.js 20+

PostgreSQL is downloaded and started automatically, so no admin install is needed.

```powershell
# start backend (API :8000 + PostgreSQL) and frontend (UI :3000)
# installs dependencies on first run, skips anything already running
.\start.ps1              # opens the browser when ready
.\start.ps1 -NoBrowser   # don't open the browser
.\start.ps1 -Stop        # stop backend, frontend and channel gateway

# if script execution is blocked:
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

### Run services individually

```powershell
# 1. Core API (PostgreSQL auto-starts in the lifespan hook)
cd backend
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir app

# 2. Channel Gateway. Optional: the Deployment Agent starts it automatically on first deploy
cd backend
uv run uvicorn app.channel_adapter.gateway_app:app --host 127.0.0.1 --port 8100

# 3. Workbench UI
cd frontend
npm run dev

# 4. Tests
cd backend
uv run pytest -q
```

> [!NOTE]
> Keep `--reload-dir app`. Generated adapters are written to `channel_runtime/`, outside `backend/`, so the API never restarts in the middle of a pipeline.

### pip / requirements.txt

`requirements.txt` at the repo root includes `backend/requirements.txt`, which is generated from `uv.lock`.

```powershell
python -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cd backend; uvicorn app.main:app --port 8000
```

To regenerate the file after changing dependencies:

```powershell
cd backend; uv export --no-hashes --no-dev --no-header -o requirements.txt
```

> [!NOTE]
> On Windows, PyMuPDF needs the MSVC runtime. The `msvc-runtime` package is a pinned dependency, and the app registers its DLL directory before importing `fitz`. No system install is required.

---

## BaNCS Distribution Channel Adapter – Workbench

Open the **Adapter Workbench** tab in the UI. One click runs five agents end-to-end with no manual steps:

```mermaid
flowchart LR
  A["Specs Creator<br/>Gemini 4 Carbon"] --> B["Mapper<br/>Graph embeddings + Open-source LLM"]
  B --> C["Adapter Coder<br/>Claude Opus 5.5"]
  C --> D["Tester<br/>Gemini 4 Carbon"]
  D --> E["Deployer<br/>Claude Opus 5.5"]
  E --> F["Channel Launcher<br/>:8100"]
```

| Agent | What it does |
| :--- | :--- |
| **Specs Creator** | Takes an uploaded product PDF (or a staged sample) and a product type (TERM / ULIP / RETIREMENT). Extracts text with PyMuPDF and produces a **canonical product-rule JSON**: eligibility, sum assured, terms, premium modes, riders, exclusions and evidence. The rules are hashed (SHA-256) and locked. |
| **Mapper** | Grants consent and fetches each channel's OpenAPI contract (PolicyBazaar, Bancassurance, D2C, Acko), then maps every partner field onto the canonical rules. It uses a NetMF graph embedding, char-trigram TF-IDF and a type-compatibility score. An optional open-source LLM, reachable by URL, disambiguates low-confidence fields. The UI shows a Sankey-style view of the mapping. |
| **Adapter Coder** | Generates `adapter.py` for each channel × product, with **Quote** and **New Business** inbound/outbound transformers. Product rules are embedded deep-frozen and verified against their hash at import time. Output also includes `mapping.json` and `rules.lock.json`. |
| **Tester** | Runs happy-path, boundary and negative cases plus contract and integrity checks against a PAS simulator. If the PAS is unreachable or not configured, it returns a simulated BaNCS response. The result is an **integration confidence score** (0–100, grade A–D). |
| **Deployer** | Applies a confidence gate (default ≥ 70), takes a hash-verified snapshot into `channel_runtime/deployed_adapters`, updates the registry, starts or hot-reloads the **Channel Gateway** (FastAPI, :8100) and smoke-tests every endpoint. |

### Channel Distribution Launcher

The **Channel Launcher** tab provides:

* **Channel API list:** 24 APIs (4 channels × 3 products × Quote / New Business). Each is green when live and red when not.
* **Product × Channel matrix:** TERM / ULIP / Retirement × PolicyBazaar / Bancassurance / D2C / Acko.
* **Interactive API console:** example payloads, live invoke, response headers (`X-PAS-Mode`, `X-Rules-Hash`) and a cURL command.
* **Test runs:** full suite runs over HTTP against the gateway, with per-case request, response and assertions.
* **Rule integrity ledger:** proves that no agent overwrote product rules or guidelines. For each product it compares the spec hash, the adapter lock hash and the deployed hash, and counts blocked write attempts.

Gateway routes: `POST /channels/{channel}/{product}/quote`, `POST /channels/{channel}/{product}/new-business`, `GET /channels/{channel}/{product}/health`, `GET /health`, `GET /registry`.

### Configuration: `backend/config/connections.toml`

| Section | Purpose |
| :--- | :--- |
| `[llm.gemini_4_carbon]` | Standard reasoning model (Vertex AI ADC; project from `GCP_PROJECT_ID`). |
| `[llm.claude_opus_5_5]` | Critical model for code generation and the deploy gate. Key from `ANTHROPIC_API_KEY`; falls back to Carbon if the key is missing. |
| `[llm.open_source]` | Any OpenAI-compatible URL (Hugging Face router, Ollama, vLLM). Key from `OPEN_LLM_API_KEY`. Without it, the Mapper runs on embeddings only. |
| `[pas]` | `quote_url` / `new_business_url` for a live PAS. Leave empty to use the built-in simulator. |
| `[channels.*]` | Partner consent and OpenAPI URLs. They point to local partner sandboxes by default; replace them with partner portal URLs in production. |
| `[launcher]` | Gateway host and port, and the deploy confidence threshold. |

Any key can be overridden with an environment variable: `CLAUSECRAFT__<SECTION>__<KEY>`, e.g. `CLAUSECRAFT__PAS__QUOTE_URL=https://pas.example.com/quote`.
Set `CLAUSECRAFT_RUNTIME_DIR` to move generated and deployed adapters.

### Workbench API (core :8000)

| Method | Path | Purpose |
| :--- | :--- | :--- |
| GET | `/api/adapter/config` | App metadata, agents, model readiness, PAS mode |
| POST | `/api/adapter/specs/extract` | PDF and product type → canonical rules (multipart) |
| GET | `/api/adapter/specs`, `/api/adapter/specs/{id}` | Locked product specs |
| POST | `/api/adapter/channels/{code}/consent`, `/fetch-spec` | Consent and channel OpenAPI retrieval |
| POST | `/api/adapter/mappings` | Map a spec to a channel |
| POST | `/api/adapter/builds/{id}/generate` \| `/test` \| `/deploy` | Generate, test and deploy a single build |
| POST | `/api/adapter/pipeline` | Fully autonomous run: map → code → test → deploy for all channels |
| GET | `/api/launcher/overview` \| `/test-runs` \| `/integrity` | Launcher views |
| POST | `/api/launcher/run-suite` \| `/invoke` | Run a test suite or a single API call through the gateway |

---

## Other workspaces

* **Executive Command:** product × channel readiness and KPIs.
* **Agent Control Tower:** every agent run, its model tier, tools and latency.
* **Zero-BRD Studio:** IRDAI filing → product spec → BaNCS rules → pre-UAT suite.
* **Policy & BI Lab:** IALM 2012-14 pricing, underwriting, and statutory benefit illustrations. GST is 0% for individual life and 18% for group credit life.
* **Partner Hub:** partner sandboxes and policy binding.

## Project layout

```
backend/
  app/                     FastAPI app (core + channel_adapter package)
  app/channel_adapter/     specs, mapper, codegen, tester, deployer agents, gateway, PAS client
  config/connections.toml  model / PAS / channel connections
  sample_filings/          staged IRDAI filings
  tests/                   pytest suites
channel_runtime/           generated + deployed adapters, gateway log (git-ignored)
frontend/src/              Next.js workbench
```
