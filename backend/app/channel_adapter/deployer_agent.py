"""Deployment Agent — gates on the integration confidence score, snapshots the adapter into
deployed_adapters/, registers it, starts (or hot-reloads) the Channel Gateway on :8100 and smoke-tests
every endpoint. Also re-verifies that the deployed rules hash equals the locked spec hash."""
from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx

from app.channel_adapter import llm
from app.channel_adapter.integrity import sha256
from app.channel_adapter.settings import BACKEND_DIR, DEPLOYED_DIR, GENERATED_DIR, LOG_DIR, deploy_threshold, launcher_url, section

REGISTRY_FILE = DEPLOYED_DIR / "registry.json"
_LOCK = asyncio.Lock()


def read_registry() -> dict[str, Any]:
    if not REGISTRY_FILE.exists():
        return {"adapters": {}}
    try:
        return json.loads(REGISTRY_FILE.read_text(encoding="utf-8"))
    except ValueError:
        return {"adapters": {}}


def write_registry(reg: dict[str, Any]) -> None:
    tmp = REGISTRY_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(reg, indent=2), encoding="utf-8")
    tmp.replace(REGISTRY_FILE)


async def gateway_health(timeout: float = 1.5) -> dict[str, Any] | None:
    try:
        async with httpx.AsyncClient(timeout=timeout) as c:
            r = await c.get(f"{launcher_url()}/health")
            if r.status_code == 200:
                return r.json()
    except httpx.HTTPError:
        return None
    return None


def _spawn_gateway() -> None:
    l = section("launcher")
    log = open(LOG_DIR / "gateway.log", "ab")  # noqa: SIM115 — handle owned by the child process
    flags = 0
    if sys.platform == "win32":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP  # type: ignore[attr-defined]
    subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.channel_adapter.gateway_app:app", "--host", str(l.get("host", "127.0.0.1")),
         "--port", str(int(l.get("port", 8100)))],
        cwd=str(BACKEND_DIR), stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, creationflags=flags, close_fds=True,
    )


async def ensure_gateway(reload: bool = True) -> dict[str, Any]:
    """Returns {started, healthy, health}. Starts the gateway if needed, otherwise hot-reloads it."""
    h = await gateway_health()
    started = False
    if h is None:
        _spawn_gateway()
        started = True
        for _ in range(40):
            await asyncio.sleep(0.4)
            h = await gateway_health()
            if h is not None:
                break
    elif reload:
        try:
            async with httpx.AsyncClient(timeout=10) as c:
                r = await c.post(f"{launcher_url()}/admin/reload")
                h = r.json() if r.status_code == 200 else h
        except httpx.HTTPError:
            pass
    return {"started": started, "healthy": h is not None, "health": h}


async def run_deployer(*, adapter_id: str, channel_code: str, product_type: str, spec_id: str, rules_hash: str,
                       confidence: float | None, smoke_payloads: dict[str, dict[str, Any]],
                       endpoints: list[dict[str, str]]) -> dict[str, Any]:
    run = llm.new_run("Deployment_Agent", "Deployer", "claude_opus_5_5")
    threshold = deploy_threshold()
    score = float(confidence or 0)
    gate = {"threshold": threshold, "score": score, "passed": score >= threshold}
    base = launcher_url()
    events: list[dict[str, Any]] = []
    run["steps"].append(f"Release gate: confidence {score} vs threshold {threshold} → {'PASS' if gate['passed'] else 'BLOCK'}")
    result: dict[str, Any] = {
        "deployment_id": "DEP-" + uuid.uuid4().hex[:10].upper(), "adapter_id": adapter_id, "status": "BLOCKED", "gate": gate,
        "gateway": {"url": base, "docs_url": f"{base}/docs", "started": False, "healthy": False},
        "endpoints": [{**e, "url": f"{base}{e['path']}"} for e in endpoints], "smoke": [], "rules_hash": rules_hash,
        "deployed_at": None, "integrity_events": events,
    }
    if not gate["passed"]:
        h = await gateway_health()
        result["gateway"]["healthy"] = h is not None
        llm.finish_run(run, "BLOCKED")
        result["agent_run"] = run
        return result

    async with _LOCK:
        src, dst = GENERATED_DIR / adapter_id, DEPLOYED_DIR / adapter_id
        if dst.exists():
            shutil.rmtree(dst, ignore_errors=True)
        shutil.copytree(src, dst)
        lock = json.loads((dst / "rules.lock.json").read_text(encoding="utf-8"))
        deployed_hash = sha256(lock["rules"])
        ok = deployed_hash == rules_hash == lock.get("rules_hash")
        events.append({"action": "DEPLOY_HASH_CHECK", "outcome": "OK" if ok else "MISMATCH", "detail": f"snapshot {deployed_hash[:12]}"})
        run["steps"].append(f"Snapshot deployed_adapters/{adapter_id} · rules hash {'verified' if ok else 'MISMATCH'}")
        if not ok:
            llm.finish_run(run, "BLOCKED")
            result["agent_run"] = run
            return result

        reg = read_registry()
        adapters = reg.setdefault("adapters", {})
        for other in [k for k, v in adapters.items() if v.get("channel_code") == channel_code and v.get("product_type") == product_type and k != adapter_id]:
            adapters[other]["status"] = "SUPERSEDED"
            adapters[other]["superseded_by"] = adapter_id
        now = datetime.now(timezone.utc).isoformat()
        adapters[adapter_id] = {"channel_code": channel_code, "product_type": product_type, "spec_id": spec_id, "rules_hash": rules_hash,
                                "status": "LIVE", "deployed_at": now, "deployment_id": result["deployment_id"], "confidence": score,
                                "endpoints": endpoints}
        write_registry(reg)
        gw = await ensure_gateway(reload=True)
        result["gateway"].update({"started": gw["started"], "healthy": gw["healthy"]})
        run["steps"].append(("Started" if gw["started"] else "Hot-reloaded") + f" Channel Gateway at {base}")

    smoke = []
    if gw["healthy"]:
        async with httpx.AsyncClient(timeout=10) as c:
            for e in endpoints:
                t = time.perf_counter()
                try:
                    r = await c.post(f"{base}{e['path']}", json=smoke_payloads.get(e["operation"], {}))
                    code = r.status_code
                    mode = r.headers.get("X-PAS-Mode")
                    served_hash = r.headers.get("X-Rules-Hash")
                except httpx.HTTPError:
                    code, mode, served_hash = 0, None, None
                smoke.append({"operation": e["operation"], "status_code": code, "ok": code == 200, "pas_mode": mode,
                              "latency_ms": round((time.perf_counter() - t) * 1000, 1)})
                if served_hash:
                    events.append({"action": "DEPLOY_HASH_CHECK", "outcome": "OK" if served_hash == rules_hash else "MISMATCH",
                                   "detail": f"served {e['operation']} header"})
    result["smoke"] = smoke
    live = gw["healthy"] and smoke and all(s["ok"] for s in smoke)
    result["status"] = "LIVE" if live else "BLOCKED"
    result["deployed_at"] = datetime.now(timezone.utc).isoformat() if live else None
    if not live:
        reg = read_registry()
        if adapter_id in reg.get("adapters", {}):
            reg["adapters"][adapter_id]["status"] = "FAILED_SMOKE"
            write_registry(reg)
    run["steps"].append(f"Smoke tests {sum(s['ok'] for s in smoke)}/{len(smoke)} green · status {result['status']}")
    llm.finish_run(run, "COMPLETED" if live else "BLOCKED")
    result["agent_run"] = run
    return result
