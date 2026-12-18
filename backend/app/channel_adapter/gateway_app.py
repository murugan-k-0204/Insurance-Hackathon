"""ClauseCraft Channel Gateway — the FastAPI app the Deployment Agent runs on :8100.

Serves every LIVE adapter listed in deployed_adapters/registry.json under
/channels/{channel}/{product}/{quote|new-business|health}. Hot-reloads on POST /admin/reload.
Run: uv run uvicorn app.channel_adapter.gateway_app:app --host 127.0.0.1 --port 8100
"""
from __future__ import annotations

import json
import os
import sys
import time
from typing import Any

for _d in (sys.prefix, os.path.join(sys.prefix, "Scripts")):
    if os.path.isdir(_d) and hasattr(os, "add_dll_directory"):
        try:
            os.add_dll_directory(_d)
        except OSError:
            pass

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from app.channel_adapter.codegen_agent import load_adapter  # noqa: E402
from app.channel_adapter.settings import DEPLOYED_DIR  # noqa: E402

REGISTRY_FILE = DEPLOYED_DIR / "registry.json"
STATE: dict[str, Any] = {"started": time.time(), "modules": {}, "errors": {}, "routes": [], "reloaded_at": None}

app = FastAPI(
    title="ClauseCraft Channel Gateway",
    version="1.0.0",
    description="Deployed distribution-channel adapters (PolicyBazaar, Bancassurance, D2C, Acko) for locked product rules.",
)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["X-PAS-Mode", "X-Rules-Hash", "X-ClauseCraft-Adapter"])


def read_registry() -> dict[str, Any]:
    if not REGISTRY_FILE.exists():
        return {"adapters": {}}
    try:
        return json.loads(REGISTRY_FILE.read_text(encoding="utf-8"))
    except ValueError:
        return {"adapters": {}}


def mount_adapters() -> None:
    added = set(id(r) for r in STATE["routes"])
    app.router.routes = [r for r in app.router.routes if id(r) not in added]
    STATE["routes"], STATE["modules"], STATE["errors"] = [], {}, {}
    for adapter_id, entry in read_registry().get("adapters", {}).items():
        if entry.get("status") != "LIVE":
            continue
        try:
            mod = load_adapter(adapter_id, base_dir=DEPLOYED_DIR)
            before = list(app.router.routes)
            app.include_router(mod.router)
            STATE["routes"].extend(r for r in app.router.routes if r not in before)
            STATE["modules"][adapter_id] = mod
        except Exception as exc:  # noqa: BLE001
            STATE["errors"][adapter_id] = f"{type(exc).__name__}: {exc}"[:300]
    app.openapi_schema = None
    STATE["reloaded_at"] = time.time()


@app.get("/health", tags=["Gateway"])
async def health() -> dict[str, Any]:
    return {"status": "UP", "service": "ClauseCraft Channel Gateway", "uptime_s": int(time.time() - STATE["started"]),
            "adapters_loaded": len(STATE["modules"]), "adapters": sorted(STATE["modules"]), "errors": STATE["errors"]}


@app.get("/registry", tags=["Gateway"])
async def registry() -> dict[str, Any]:
    reg = read_registry().get("adapters", {})
    out = []
    for adapter_id, entry in reg.items():
        mod = STATE["modules"].get(adapter_id)
        out.append({**entry, "adapter_id": adapter_id, "loaded": mod is not None,
                    "deployed_hash": getattr(mod, "RULES_HASH", None), "rules_verified": bool(mod and mod.verify_rules()),
                    "endpoints": getattr(mod, "ENDPOINTS", entry.get("endpoints", []))})
    return {"adapters": out, "count": len(out)}


@app.post("/admin/reload", tags=["Gateway"])
async def reload_adapters() -> dict[str, Any]:
    mount_adapters()
    return await health()


mount_adapters()
