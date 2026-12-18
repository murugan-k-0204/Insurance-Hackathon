"""HTTP API for the Adapter Workbench (/api/adapter/*) and Channel Distribution Launcher (/api/launcher/*)."""
from __future__ import annotations

import asyncio
import hashlib
import json
import shlex
import time
import uuid
from typing import Any

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.channel_adapter import llm
from app.channel_adapter.codegen_agent import entrypoints as build_entrypoints
from app.channel_adapter.codegen_agent import load_adapter, run_codegen
from app.channel_adapter.deployer_agent import ensure_gateway, gateway_health, read_registry, run_deployer
from app.channel_adapter.integrity import rules_hash as compute_rules_hash
from app.channel_adapter.integrity import sha256
from app.channel_adapter.mapper_agent import run_mapper
from app.channel_adapter.models import AdapterBuild, AdapterChannelSpec, AdapterIntegrityEvent, AdapterProductSpec, AdapterTestRun
from app.channel_adapter.pas import pas_status
from app.channel_adapter.settings import (
    BACKEND_DIR, CHANNEL_ORDER, DEPLOYED_DIR, GENERATED_DIR, PRODUCT_LABELS, PRODUCT_TYPES, app_meta, channel, channels,
    deploy_threshold, launcher_url,
)
from app.channel_adapter.spec_fetcher import fetch_channel_spec, request_consent
from app.channel_adapter.specs_agent import run_specs_agent
from app.channel_adapter.tester_agent import base_canonical, channel_payload, http_invoker, run_suite, run_tester
from app.database import get_db
from app.models import HarnessRunLog

router = APIRouter(tags=["Channel Adapter Workbench"])

SAMPLES_DIR = BACKEND_DIR / "sample_filings"
SAMPLES = [
    ("01_IRDAI_122N153V02_Signature_3D_Term_Platinum.pdf", "TERM", "Signature 3D Term Platinum · 122N153V02"),
    ("custom_33e789_exide-life-elite-term-insurance-plan-brochure.pdf", "TERM", "Exide Life Elite Term · brochure"),
    ("custom_6acef9_indiafirst-life-elite-term-plan-brochure.pdf", "TERM", "IndiaFirst Life Elite Term · brochure"),
    ("03_IRDAI_122L149V02_Signature_ULIP_Wealth_Platinum.pdf", "ULIP", "Signature ULIP Wealth Platinum · 122L149V02"),
    ("06_IRDAI_122N190V01_Golden_Years_Retirement_Plan.pdf", "RETIREMENT", "Golden Years Retirement Plan · 122N190V01"),
]
AGENTS = [
    {"key": "specs", "name": "Specs Creator", "agent": "Specs_Creator_Agent", "model_key": "gemini_4_carbon"},
    {"key": "mapper", "name": "Mapper", "agent": "Mapping_Agent", "model_key": "open_source"},
    {"key": "coder", "name": "Adapter Coder", "agent": "Adapter_Coding_Agent", "model_key": "claude_opus_5_5"},
    {"key": "tester", "name": "Tester", "agent": "Tester_Agent", "model_key": "gemini_4_carbon"},
    {"key": "deployer", "name": "Deployer", "agent": "Deployment_Agent", "model_key": "claude_opus_5_5"},
]
AGENT_DISPLAY = {a["agent"]: a["name"] for a in AGENTS} | {"Channel_Launcher": "Channel Launcher"}
STAGE = {"Specs_Creator_Agent": "ADAPTER_SPECS", "Mapping_Agent": "ADAPTER_MAPPING", "Adapter_Coding_Agent": "ADAPTER_CODEGEN",
         "Tester_Agent": "ADAPTER_TEST", "Deployment_Agent": "ADAPTER_DEPLOY"}


# ----------------------------------------------------------------- helpers

def _json(obj: Any) -> Any:
    return json.loads(json.dumps(obj, default=str))


def _public_run(run: dict[str, Any] | None) -> dict[str, Any] | None:
    return {k: v for k, v in run.items() if not k.startswith("_")} if run else None


def _iso(dt: Any) -> str | None:
    return dt.isoformat() if dt else None


async def _log_run(db: AsyncSession, run: dict[str, Any], input_summary: str, output_summary: str) -> None:
    db.add(HarnessRunLog(
        run_id=run["run_id"], agent_name=run["agent"], workflow_stage=STAGE.get(run["agent"], "ADAPTER"),
        model_id=run.get("model_label", ""), harness_engine="clausecraft-adapter-workbench", input_summary=input_summary[:2000],
        reasoning_steps=list(run.get("steps", [])), output_summary=output_summary[:2000], prompt_tokens=int(run.get("_tokens", 0)),
        latency_ms=int(run.get("latency_ms", 0)), status=run.get("status", "COMPLETED"),
    ))


def _event(db: AsyncSession, agent: str, action: str, target: str, rh: str, outcome: str = "OK", detail: str = "") -> None:
    db.add(AdapterIntegrityEvent(agent=agent, action=action, target=target[:80], rules_hash=rh, outcome=outcome, detail=detail[:500]))


async def _get_spec(db: AsyncSession, spec_id: str) -> AdapterProductSpec:
    row = await db.get(AdapterProductSpec, spec_id)
    if not row:
        raise HTTPException(404, f"Product spec {spec_id} not found")
    return row


def _verify_spec(row: AdapterProductSpec) -> None:
    """Every agent works on a copy; the stored spec must still hash to its locked value."""
    if compute_rules_hash(row.spec) != row.rules_hash:
        raise HTTPException(409, f"Locked rules for {row.spec_id} failed hash verification")


async def _get_build(db: AsyncSession, adapter_id: str) -> AdapterBuild:
    row = await db.get(AdapterBuild, adapter_id)
    if not row:
        raise HTTPException(404, f"Adapter {adapter_id} not found")
    return row


async def _channel_spec(db: AsyncSession, code: str, refresh: bool = False, spec_url: str | None = None) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Returns (parsed channel spec, agent_run if fetched now)."""
    if not channel(code):
        raise HTTPException(404, f"Unknown channel {code}")
    row = await db.get(AdapterChannelSpec, code)
    if row and row.parsed and not refresh and not spec_url:
        return row.parsed, None
    run = llm.new_run("Mapping_Agent", "Mapper", "open_source")
    try:
        cs = await fetch_channel_spec(code, spec_url)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, f"Could not fetch {code} API spec: {type(exc).__name__}") from exc
    raw = cs.pop("raw", {})
    ops = cs["operations"]
    run["steps"] += [f"Consent {cs['consent'].get('consent_id', '')} granted by {cs['channel_name']}",
                     f"Downloaded {cs.get('title', '')} v{cs.get('version', '')} (OpenAPI {cs.get('openapi_version', '')})",
                     f"Parsed {sum(len(o['request_fields']) + len(o['response_fields']) for o in ops.values())} fields across {len(ops)} operations"]
    llm.finish_run(run)
    parsed = _json(cs)
    if row is None:
        row = AdapterChannelSpec(channel_code=code, spec_url=cs["spec_url"])
        db.add(row)
    row.spec_url, row.spec_hash, row.raw_spec, row.parsed, row.consent = cs["spec_url"], cs["spec_hash"], _json(raw), parsed, _json(cs["consent"])
    from app.models import utcnow

    row.fetched_at = utcnow()
    await _log_run(db, run, f"fetch {code} OpenAPI", f"{cs['spec_hash'][:12]}")
    await db.commit()
    return parsed, _public_run(run)


def _adapter_id(code: str, pt: str, spec_hash: str, rh: str) -> str:
    return f"ADP-{code.upper()}-{pt}-{hashlib.sha256((spec_hash + rh).encode()).hexdigest()[:6]}"


def _build_summary(b: AdapterBuild) -> dict[str, Any]:
    ch = channel(b.channel_code) or {}
    return {"adapter_id": b.adapter_id, "channel_code": b.channel_code, "channel_name": ch.get("name", b.channel_code),
            "product_type": b.product_type, "spec_id": b.spec_id, "status": b.status, "confidence": b.confidence,
            "rules_hash": b.rules_hash, "created_at": _iso(b.created_at), "updated_at": _iso(b.updated_at)}


def _test_summary(t: AdapterTestRun, with_cases: bool = False) -> dict[str, Any]:
    d = {"test_run_id": t.test_run_id, "adapter_id": t.adapter_id, "channel_code": t.channel_code, "product_type": t.product_type,
         "source": t.source, "total": t.total, "passed": t.passed, "failed": t.failed, "pass_rate": t.pass_rate, "created_at": _iso(t.created_at)}
    if with_cases:
        d["cases"] = t.cases
    return d


# ----------------------------------------------------------------- Workbench: config & specs

@router.get("/api/adapter/config")
async def adapter_config() -> dict[str, Any]:
    return {
        **app_meta(),
        "products": [{"code": p, "label": PRODUCT_LABELS[p]} for p in PRODUCT_TYPES],
        "channels": [{"code": c["code"], "name": c["name"], "kind": c["kind"]} for c in channels()],
        "agents": [{k: v for k, v in a.items() if k != "model_key"} | {"model_label": llm.display_name(a["model_key"]), "tier": llm.TIER_OF[a["model_key"]]}
                   for a in AGENTS],
        "llm": llm.all_status(),
        "pas_mode": pas_status()["mode"],
        "launcher_url": launcher_url(),
        "deploy_threshold": deploy_threshold(),
    }


@router.get("/api/adapter/samples")
async def adapter_samples() -> list[dict[str, Any]]:
    return [{"file": f, "product_type": pt, "label": label} for f, pt, label in SAMPLES if (SAMPLES_DIR / f).exists()]


@router.post("/api/adapter/specs/extract")
async def extract_spec(
    product_type: str = Form(...),
    file: UploadFile | None = File(default=None),
    sample_file: str | None = Form(default=None),
    use_llm: str = Form(default="true"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    pt = product_type.strip().upper()
    if pt not in PRODUCT_TYPES:
        raise HTTPException(400, f"product_type must be one of {', '.join(PRODUCT_TYPES)}")
    if file is not None and file.filename:
        data, name = await file.read(), file.filename
    elif sample_file:
        allowed = {s[0] for s in SAMPLES}
        if sample_file not in allowed:
            raise HTTPException(400, "Unknown sample")
        data, name = (SAMPLES_DIR / sample_file).read_bytes(), sample_file
    else:
        raise HTTPException(400, "Upload a PDF or choose a sample filing")
    if not data[:5].startswith(b"%PDF"):
        raise HTTPException(400, "File is not a PDF")
    try:
        r = await run_specs_agent(data, name, pt, use_llm=use_llm.lower() not in ("false", "0", "no"))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(422, f"Could not read PDF: {type(exc).__name__}: {str(exc)[:120]}") from exc
    spec = _json({**r["spec"], "spec_id": r["spec_id"]})
    rh = compute_rules_hash(spec)
    row = await db.get(AdapterProductSpec, r["spec_id"])
    if row is None:
        row = AdapterProductSpec(spec_id=r["spec_id"])
        db.add(row)
    row.product_type, row.product_name, row.uin = pt, (spec["product"].get("product_name") or name)[:200], spec["product"].get("uin")
    row.source_pdf, row.rules_hash, row.spec, row.stats = name[:255], rh, spec, _json(r["stats"])
    row.evidence, row.agent_run = _json(r["evidence"]), _json(_public_run(r["agent_run"]))
    _event(db, "Specs_Creator_Agent", "LOCK_RULES", r["spec_id"], rh, "OK", f"{pt} rules locked from {name}")
    await _log_run(db, r["agent_run"], f"{pt} filing {name}", f"{r['spec_id']} · completeness {r['stats'].get('completeness_pct')}%")
    await db.commit()
    return {"spec_id": r["spec_id"], "rules_hash": rh, "spec": spec, "stats": r["stats"], "evidence": r["evidence"],
            "agent_run": _public_run(r["agent_run"])}


@router.get("/api/adapter/specs")
async def list_specs(db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    rows = (await db.execute(select(AdapterProductSpec).order_by(desc(AdapterProductSpec.created_at)))).scalars().all()
    return [{"spec_id": s.spec_id, "product_type": s.product_type, "product_name": s.product_name, "uin": s.uin, "rules_hash": s.rules_hash,
             "completeness_pct": (s.stats or {}).get("completeness_pct"), "source_pdf": s.source_pdf, "created_at": _iso(s.created_at)} for s in rows]


@router.get("/api/adapter/specs/{spec_id}")
async def get_spec(spec_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    s = await _get_spec(db, spec_id)
    return {"spec_id": s.spec_id, "rules_hash": s.rules_hash, "spec": s.spec, "stats": s.stats, "evidence": s.evidence, "agent_run": s.agent_run}


# ----------------------------------------------------------------- Workbench: channels

@router.get("/api/adapter/channels")
async def list_adapter_channels(db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    rows = {r.channel_code: r for r in (await db.execute(select(AdapterChannelSpec))).scalars().all()}
    out = []
    for c in channels():
        r = rows.get(c["code"])
        consent = (r.consent if r else None) or {}
        out.append({**c, "consent": {"granted": bool(consent.get("granted")), "token_hint": consent.get("token_hint"),
                                     "granted_at": consent.get("granted_at"), "scopes": consent.get("scopes", []),
                                     "consent_id": consent.get("consent_id")},
                    "spec_fetched": bool(r and r.parsed), "spec_hash": r.spec_hash if r else None,
                    "title": (r.parsed or {}).get("title") if r else None, "version": (r.parsed or {}).get("version") if r else None})
    return out


@router.post("/api/adapter/channels/{code}/consent")
async def grant_channel_consent(code: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    ch = channel(code)
    if not ch:
        raise HTTPException(404, f"Unknown channel {code}")
    try:
        consent = await request_consent(code, ch["consent_url"])
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, f"{ch['name']} consent endpoint unavailable") from exc
    public = {k: v for k, v in consent.items() if k != "token"}
    row = await db.get(AdapterChannelSpec, code)
    if row is None:
        row = AdapterChannelSpec(channel_code=code, spec_url=ch["spec_url"])
        db.add(row)
    row.consent = _json(public)
    await db.commit()
    return public


class FetchSpecBody(BaseModel):
    spec_url: str | None = None


@router.post("/api/adapter/channels/{code}/fetch-spec")
async def fetch_spec(code: str, body: FetchSpecBody | None = None, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    parsed, run = await _channel_spec(db, code, refresh=True, spec_url=(body.spec_url if body else None) or None)
    return {**parsed, "agent_run": run}


# ----------------------------------------------------------------- Workbench: mapping → build → test → deploy

class MappingBody(BaseModel):
    spec_id: str
    channel_code: str


async def _do_mapping(db: AsyncSession, spec_id: str, code: str) -> dict[str, Any]:
    s = await _get_spec(db, spec_id)
    _verify_spec(s)
    cs, _ = await _channel_spec(db, code)
    m = await run_mapper(json.loads(json.dumps(s.spec)), cs)
    aid = _adapter_id(code, s.product_type, cs.get("spec_hash", ""), s.rules_hash)
    run = m.pop("agent_run")
    resp = {"adapter_id": aid, "spec_id": spec_id, "channel_code": code, "product_type": s.product_type, "status": "MAPPED", **m,
            "agent_run": _public_run(run)}
    b = await db.get(AdapterBuild, aid)
    if b is None:
        b = AdapterBuild(adapter_id=aid, spec_id=spec_id, channel_code=code, product_type=s.product_type, rules_hash=s.rules_hash)
        db.add(b)
    b.status, b.mapping, b.files, b.test, b.deployment, b.confidence = "MAPPED", _json(resp), None, None, None, None
    for action, detail in (("READ_RULES", "rules read for binding"), ("EMBED_RULES", "rule nodes embedded in knowledge graph"),
                           ("BIND_RULES", f"{len(m['rule_bindings'])} fields bound read-only")):
        _event(db, "Mapping_Agent", action, aid, s.rules_hash, "OK", detail)
    await _log_run(db, run, f"{spec_id} × {code}", f"coverage {m['stats']['coverage_pct']}% · conf {m['stats']['mean_confidence']}")
    await db.commit()
    return resp


@router.post("/api/adapter/mappings")
async def create_mapping(body: MappingBody, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await _do_mapping(db, body.spec_id, body.channel_code)


async def _do_generate(db: AsyncSession, adapter_id: str, use_llm: bool = True) -> dict[str, Any]:
    b = await _get_build(db, adapter_id)
    s = await _get_spec(db, b.spec_id)
    _verify_spec(s)
    cs, _ = await _channel_spec(db, b.channel_code)
    g = await run_codegen(adapter_id=adapter_id, spec=json.loads(json.dumps(s.spec)), channel_spec=cs, mapping=b.mapping, use_llm=use_llm)
    b.files, b.status, b.test, b.deployment, b.confidence = _json(g["files"]), "GENERATED", None, None, None
    _event(db, "Adapter_Coding_Agent", "READ_RULES", adapter_id, s.rules_hash, "OK", "rules embedded as frozen constant")
    _event(db, "Adapter_Coding_Agent", "VERIFY_HASH", adapter_id, s.rules_hash, "OK" if g["rules_verified"] else "MISMATCH", "generated module re-hash")
    await _log_run(db, g["agent_run"], adapter_id, f"{g['files'][0]['lines']} lines")
    await db.commit()
    return {**g, "agent_run": _public_run(g["agent_run"])}


@router.post("/api/adapter/builds/{adapter_id}/generate")
async def generate_adapter(adapter_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await _do_generate(db, adapter_id)


async def _do_test(db: AsyncSession, adapter_id: str) -> dict[str, Any]:
    b = await _get_build(db, adapter_id)
    if not b.files:
        raise HTTPException(409, "Generate the adapter first")
    s = await _get_spec(db, b.spec_id)
    _verify_spec(s)
    cs, _ = await _channel_spec(db, b.channel_code)
    mod = load_adapter(adapter_id)
    t = await asyncio.to_thread(run_tester, adapter_id=adapter_id, spec=json.loads(json.dumps(s.spec)), channel_spec=cs, mapping=b.mapping, module=mod)
    events = t.pop("integrity_events", [])
    resp = _json({**t, "agent_run": _public_run(t["agent_run"])})
    b.test, b.confidence, b.status, b.deployment = resp, t["confidence"]["score"], "TESTED", None
    sm = t["summary"]
    db.add(AdapterTestRun(test_run_id=t["test_run_id"], adapter_id=adapter_id, channel_code=b.channel_code, product_type=b.product_type,
                          source="TESTER_AGENT", total=sm["total"], passed=sm["passed"], failed=sm["failed"], pass_rate=sm["pass_rate"],
                          cases=resp["cases"]))
    for e in events:
        _event(db, "Tester_Agent", e["action"], adapter_id, s.rules_hash, e["outcome"], e.get("detail", ""))
    await _log_run(db, t["agent_run"], adapter_id, f"{sm['passed']}/{sm['total']} · confidence {t['confidence']['score']}")
    await db.commit()
    return resp


@router.post("/api/adapter/builds/{adapter_id}/test")
async def test_adapter(adapter_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await _do_test(db, adapter_id)


async def _example(db: AsyncSession, b: AdapterBuild, operation: str) -> dict[str, Any]:
    if operation not in ("quote", "new_business"):
        raise HTTPException(400, "operation must be quote or new_business")
    s = await _get_spec(db, b.spec_id)
    cs, _ = await _channel_spec(db, b.channel_code)
    return channel_payload(b.mapping, cs, operation, base_canonical(s.spec, operation))


@router.get("/api/adapter/builds/{adapter_id}/example")
async def build_example(adapter_id: str, operation: str = Query("quote"), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    b = await _get_build(db, adapter_id)
    return {"operation": operation, "payload": await _example(db, b, operation)}


class SimulateBody(BaseModel):
    operation: str = "quote"
    payload: dict[str, Any] = {}


@router.post("/api/adapter/builds/{adapter_id}/simulate")
async def simulate_adapter(adapter_id: str, body: SimulateBody, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    b = await _get_build(db, adapter_id)
    if not b.files:
        raise HTTPException(409, "Generate the adapter first")
    if body.operation not in ("quote", "new_business"):
        raise HTTPException(400, "operation must be quote or new_business")
    mod = load_adapter(adapter_id)
    res = mod.handle(body.operation, body.payload or {})
    return _json({k: res.get(k) for k in ("status_code", "body", "headers", "trace", "pas_mode", "latency_ms")})


async def _do_deploy(db: AsyncSession, adapter_id: str) -> dict[str, Any]:
    b = await _get_build(db, adapter_id)
    if not b.test:
        raise HTTPException(409, "Test the adapter before deploying")
    s = await _get_spec(db, b.spec_id)
    _verify_spec(s)
    payloads = {op: await _example(db, b, op) for op in ("quote", "new_business")}
    d = await run_deployer(adapter_id=adapter_id, channel_code=b.channel_code, product_type=b.product_type, spec_id=b.spec_id,
                           rules_hash=s.rules_hash, confidence=b.confidence, smoke_payloads=payloads,
                           endpoints=build_entrypoints(b.channel_code, b.product_type))
    events = d.pop("integrity_events", [])
    resp = _json({**d, "agent_run": _public_run(d["agent_run"])})
    b.deployment, b.status = resp, d["status"]
    if d["status"] == "LIVE":
        others = (await db.execute(select(AdapterBuild).where(AdapterBuild.channel_code == b.channel_code, AdapterBuild.product_type == b.product_type,
                                                              AdapterBuild.adapter_id != adapter_id, AdapterBuild.status == "LIVE"))).scalars().all()
        for o in others:
            o.status = "TESTED"
    for e in events:
        _event(db, "Deployment_Agent", e["action"], adapter_id, s.rules_hash, e["outcome"], e.get("detail", ""))
    await _log_run(db, d["agent_run"], adapter_id, f"{d['status']} · gate {d['gate']['score']}/{d['gate']['threshold']}")
    await db.commit()
    return resp


@router.post("/api/adapter/builds/{adapter_id}/deploy")
async def deploy_adapter(adapter_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await _do_deploy(db, adapter_id)


@router.get("/api/adapter/builds")
async def list_builds(db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    rows = (await db.execute(select(AdapterBuild).order_by(desc(AdapterBuild.updated_at)))).scalars().all()
    return [_build_summary(b) for b in rows]


@router.get("/api/adapter/builds/{adapter_id}")
async def get_build(adapter_id: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    b = await _get_build(db, adapter_id)
    return {**_build_summary(b), "mapping": b.mapping, "files": b.files, "test": b.test, "deployment": b.deployment,
            "entrypoints": build_entrypoints(b.channel_code, b.product_type)}


class PipelineBody(BaseModel):
    spec_id: str
    channel_codes: list[str] = CHANNEL_ORDER
    deploy: bool = True


@router.post("/api/adapter/pipeline")
async def run_pipeline(body: PipelineBody, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    t0 = time.perf_counter()
    await _get_spec(db, body.spec_id)
    results, runs = [], []
    for code in body.channel_codes:
        item: dict[str, Any] = {"channel_code": code, "adapter_id": None, "status": "FAILED", "confidence": None, "coverage_pct": None,
                                "pass_rate": None, "deployed": False, "error": None}
        try:
            _, frun = await _channel_spec(db, code, refresh=True)
            if frun:
                runs.append(frun)
            m = await _do_mapping(db, body.spec_id, code)
            runs.append(m["agent_run"])
            item.update(adapter_id=m["adapter_id"], status="MAPPED", coverage_pct=m["stats"]["coverage_pct"])
            g = await _do_generate(db, m["adapter_id"], use_llm=False)
            runs.append(g["agent_run"])
            item["status"] = "GENERATED"
            t = await _do_test(db, m["adapter_id"])
            runs.append(t["agent_run"])
            item.update(status="TESTED", confidence=t["confidence"]["score"], pass_rate=t["summary"]["pass_rate"])
            if body.deploy:
                d = await _do_deploy(db, m["adapter_id"])
                runs.append(d["agent_run"])
                item.update(status=d["status"], deployed=d["status"] == "LIVE")
        except HTTPException as exc:
            item["error"] = str(exc.detail)
            await db.rollback()
        except Exception as exc:  # noqa: BLE001
            item["error"] = f"{type(exc).__name__}: {str(exc)[:160]}"
            await db.rollback()
        results.append(item)
    return {"spec_id": body.spec_id, "results": results, "elapsed_ms": int((time.perf_counter() - t0) * 1000), "agent_runs": runs}


# ----------------------------------------------------------------- Launcher

async def _gateway_registry() -> dict[str, dict[str, Any]]:
    try:
        async with httpx.AsyncClient(timeout=2) as c:
            r = await c.get(f"{launcher_url()}/registry")
            if r.status_code == 200:
                return {a["adapter_id"]: a for a in r.json().get("adapters", [])}
    except httpx.HTTPError:
        pass
    return {}


async def _integrity_counts(db: AsyncSession) -> dict[str, Any]:
    mismatches = (await db.execute(select(func.count()).select_from(AdapterIntegrityEvent).where(AdapterIntegrityEvent.outcome == "MISMATCH"))).scalar() or 0
    blocked = (await db.execute(select(func.count()).select_from(AdapterIntegrityEvent).where(AdapterIntegrityEvent.action == "WRITE_ATTEMPT_BLOCKED"))).scalar() or 0
    specs = (await db.execute(select(AdapterProductSpec))).scalars().all()
    drift = sum(1 for s in specs if compute_rules_hash(s.spec) != s.rules_hash)
    from datetime import datetime, timezone

    return {"rule_overwrites": int(mismatches) + drift, "write_attempts_blocked": int(blocked), "verified": (int(mismatches) + drift) == 0,
            "checked_at": datetime.now(timezone.utc).isoformat()}


@router.get("/api/launcher/overview")
async def launcher_overview(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    health = await gateway_health()
    greg = await _gateway_registry() if health else {}
    builds = (await db.execute(select(AdapterBuild).order_by(desc(AdapterBuild.updated_at)))).scalars().all()
    latest: dict[tuple[str, str], AdapterBuild] = {}
    for b in builds:
        key = (b.channel_code, b.product_type)
        if key not in latest or (b.status == "LIVE" and latest[key].status != "LIVE"):
            latest[key] = b
    tests = (await db.execute(select(AdapterTestRun).order_by(desc(AdapterTestRun.created_at)).limit(200))).scalars().all()
    last_case: dict[tuple[str, str], dict[str, Any]] = {}
    for t in tests:
        for c in t.cases or []:
            if c.get("category") == "happy_path":
                last_case.setdefault((t.adapter_id, c["operation"]), c)
    base = launcher_url()
    apis, matrix = [], []
    for pt in PRODUCT_TYPES:
        cells = []
        for code in CHANNEL_ORDER:
            b = latest.get((code, pt))
            loaded = bool(b and b.adapter_id in greg and greg[b.adapter_id].get("loaded"))
            for ep in build_entrypoints(code, pt):
                lc = last_case.get((b.adapter_id, ep["operation"])) if b else None
                apis.append({"channel_code": code, "channel_name": (channel(code) or {}).get("name", code), "product_type": pt,
                             "operation": ep["operation"], "method": "POST", "path": ep["path"], "url": f"{base}{ep['path']}",
                             "live": loaded, "last_status": int(lc["actual"]) if lc and str(lc.get("actual", "")).isdigit() else None,
                             "last_latency_ms": lc.get("latency_ms") if lc else None, "adapter_id": b.adapter_id if b else None})
            cells.append({"channel_code": code, "status": (b.status if b else "NOT_STARTED") if not (b and b.status == "LIVE" and not loaded) else "OFFLINE",
                          "confidence": b.confidence if b else None,
                          "pass_rate": (b.test or {}).get("summary", {}).get("pass_rate") if b and b.test else None,
                          "adapter_id": b.adapter_id if b else None})
        matrix.append({"product_type": pt, "cells": cells})
    integ = await _integrity_counts(db)
    live_builds = [b for b in latest.values() if b.status == "LIVE"]
    all_tests = (await db.execute(select(func.count(), func.avg(AdapterTestRun.pass_rate)).select_from(AdapterTestRun))).one()
    confs = [b.confidence for b in latest.values() if b.confidence is not None]
    return {
        "gateway": {"url": base, "docs_url": f"{base}/docs", "healthy": health is not None, "uptime_s": (health or {}).get("uptime_s"),
                    "adapters_loaded": (health or {}).get("adapters_loaded", 0)},
        "kpis": {"live_apis": sum(1 for a in apis if a["live"]), "total_apis": len(apis), "adapters_live": len(live_builds),
                 "tests_run": int(all_tests[0] or 0), "pass_rate": round(float(all_tests[1] or 0), 1),
                 "avg_confidence": round(sum(confs) / len(confs), 1) if confs else None, "rule_overwrites": integ["rule_overwrites"]},
        "apis": apis,
        "matrix": matrix,
        "latest_tests": [_test_summary(t) for t in tests[:10]],
        "integrity": integ,
    }


class SuiteBody(BaseModel):
    adapter_ids: list[str] | None = None


@router.post("/api/launcher/run-suite")
async def launcher_run_suite(body: SuiteBody | None = None, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    t0 = time.perf_counter()
    gw = await ensure_gateway(reload=False)
    if not gw["healthy"]:
        raise HTTPException(503, "Channel Gateway is not reachable")
    ids = (body.adapter_ids if body else None) or [k for k, v in read_registry().get("adapters", {}).items() if v.get("status") == "LIVE"]
    runs = []
    for aid in ids:
        b = await db.get(AdapterBuild, aid)
        if not b:
            continue
        s = await _get_spec(db, b.spec_id)
        cs, _ = await _channel_spec(db, b.channel_code)
        try:
            mod = load_adapter(aid, base_dir=DEPLOYED_DIR)
        except FileNotFoundError:
            mod = None
        res = await asyncio.to_thread(run_suite, spec=json.loads(json.dumps(s.spec)), channel_spec=cs, mapping=b.mapping,
                                      invoker=http_invoker(launcher_url(), b.channel_code, b.product_type), module=mod)
        sm = res["summary"]
        tr = AdapterTestRun(test_run_id="TR-" + uuid.uuid4().hex[:10].upper(), adapter_id=aid, channel_code=b.channel_code,
                            product_type=b.product_type, source="LAUNCHER", total=sm["total"], passed=sm["passed"], failed=sm["failed"],
                            pass_rate=sm["pass_rate"], cases=_json(res["cases"]))
        db.add(tr)
        for e in res["integrity_events"]:
            _event(db, "Channel_Launcher", e["action"], aid, s.rules_hash, e["outcome"], e.get("detail", ""))
        await db.flush()
        runs.append({**_test_summary(tr), "cases": tr.cases, "confidence": res["confidence"]})
    await db.commit()
    return {"runs": runs, "elapsed_ms": int((time.perf_counter() - t0) * 1000)}


class InvokeBody(BaseModel):
    channel_code: str
    product_type: str
    operation: str = "quote"
    payload: dict[str, Any] = {}


@router.post("/api/launcher/invoke")
async def launcher_invoke(body: InvokeBody) -> dict[str, Any]:
    route = {"quote": "quote", "new_business": "new-business"}.get(body.operation)
    if not route:
        raise HTTPException(400, "operation must be quote or new_business")
    url = f"{launcher_url()}/channels/{body.channel_code}/{body.product_type.lower()}/{route}"
    t = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.post(url, json=body.payload)
    except httpx.HTTPError as exc:
        raise HTTPException(503, "Channel Gateway is not reachable") from exc
    try:
        rb = r.json()
    except ValueError:
        rb = {"raw": r.text[:500]}
    keep = {k: v for k, v in r.headers.items() if k.lower().startswith("x-") or k.lower() == "content-type"}
    curl = f"curl -X POST {shlex.quote(url)} -H 'Content-Type: application/json' -d {shlex.quote(json.dumps(body.payload))}"
    return {"url": url, "status_code": r.status_code, "body": rb, "headers": keep, "latency_ms": round((time.perf_counter() - t) * 1000, 1),
            "pas_mode": r.headers.get("X-PAS-Mode"), "curl": curl}


@router.get("/api/launcher/example")
async def launcher_example(channel_code: str, product_type: str, operation: str = "quote", db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    rows = (await db.execute(select(AdapterBuild).where(AdapterBuild.channel_code == channel_code, AdapterBuild.product_type == product_type.upper())
                             .order_by(desc(AdapterBuild.updated_at)))).scalars().all()
    if not rows:
        raise HTTPException(404, "No adapter built for this channel and product yet")
    b = next((x for x in rows if x.status == "LIVE"), rows[0])
    return {"payload": await _example(db, b, operation), "adapter_id": b.adapter_id}


@router.get("/api/launcher/test-runs")
async def launcher_test_runs(limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    rows = (await db.execute(select(AdapterTestRun).order_by(desc(AdapterTestRun.created_at)).limit(limit))).scalars().all()
    return [_test_summary(t, with_cases=True) for t in rows]


@router.get("/api/launcher/integrity")
async def launcher_integrity(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    greg = await _gateway_registry()
    specs = (await db.execute(select(AdapterProductSpec).order_by(desc(AdapterProductSpec.created_at)))).scalars().all()
    builds = (await db.execute(select(AdapterBuild))).scalars().all()
    by_spec: dict[str, list[AdapterBuild]] = {}
    for b in builds:
        by_spec.setdefault(b.spec_id, []).append(b)
    products = []
    for s in specs:
        if s.spec_id not in by_spec:
            continue
        spec_hash = compute_rules_hash(s.spec)
        adapters = []
        for b in by_spec[s.spec_id]:
            lock_file = GENERATED_DIR / b.adapter_id / "rules.lock.json"
            adapter_hash = sha256(json.loads(lock_file.read_text(encoding="utf-8"))["rules"]) if lock_file.exists() else None
            deployed_hash = (greg.get(b.adapter_id) or {}).get("deployed_hash")
            match = adapter_hash == spec_hash and (deployed_hash is None or deployed_hash == spec_hash)
            adapters.append({"adapter_id": b.adapter_id, "channel_code": b.channel_code, "status": b.status, "adapter_hash": adapter_hash,
                             "deployed_hash": deployed_hash, "match": match})
        products.append({"spec_id": s.spec_id, "product_type": s.product_type, "product_name": s.product_name, "spec_hash": spec_hash,
                         "locked_hash": s.rules_hash, "adapters": adapters})
    events = (await db.execute(select(AdapterIntegrityEvent).order_by(desc(AdapterIntegrityEvent.created_at)).limit(150))).scalars().all()
    integ = await _integrity_counts(db)
    mismatch = any(not a["match"] for p in products for a in p["adapters"])
    return {
        "verified": integ["verified"] and not mismatch, "rule_overwrites": integ["rule_overwrites"] + int(mismatch),
        "write_attempts_blocked": integ["write_attempts_blocked"], "checked_at": integ["checked_at"],
        "products": products,
        "ledger": [{"at": _iso(e.created_at), "agent": e.agent, "display_name": AGENT_DISPLAY.get(e.agent, e.agent), "action": e.action,
                    "target": e.target, "rules_hash": e.rules_hash, "outcome": e.outcome, "detail": e.detail} for e in events],
    }
