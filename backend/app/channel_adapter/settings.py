"""Loads backend/config/connections.toml (the single source for LLM / PAS / channel connections)."""
from __future__ import annotations

import os
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[2]
CONFIG_DIR = BACKEND_DIR / "config"
CONFIG_FILE = CONFIG_DIR / "connections.toml"
# Build artefacts live outside backend/ so `uvicorn --reload` never restarts mid-pipeline when the
# Adapter Coder writes adapter.py files. Override with CLAUSECRAFT_RUNTIME_DIR.
RUNTIME_DIR = Path(os.environ.get("CLAUSECRAFT_RUNTIME_DIR") or (BACKEND_DIR.parent / "channel_runtime")).resolve()
GENERATED_DIR = RUNTIME_DIR / "generated_adapters"
DEPLOYED_DIR = RUNTIME_DIR / "deployed_adapters"
LOG_DIR = RUNTIME_DIR / "logs"

for _d in (GENERATED_DIR, DEPLOYED_DIR, LOG_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def _load_dotenv() -> None:
    """Make backend/.env keys (e.g. ANTHROPIC_API_KEY) visible to os.environ without overriding."""
    env_file = BACKEND_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        os.environ.setdefault(key.strip(), val.strip().strip('"').strip("'"))


def _apply_env_overrides(cfg: dict[str, Any]) -> None:
    prefix = "CLAUSECRAFT__"
    for key, val in os.environ.items():
        if not key.startswith(prefix):
            continue
        parts = [p.lower() for p in key[len(prefix):].split("__") if p]
        node = cfg
        for p in parts[:-1]:
            node = node.setdefault(p, {})
        if parts:
            node[parts[-1]] = val


@lru_cache(maxsize=1)
def get_config() -> dict[str, Any]:
    _load_dotenv()
    cfg: dict[str, Any] = {}
    if CONFIG_FILE.exists():
        with CONFIG_FILE.open("rb") as fh:
            cfg = tomllib.load(fh)
    _apply_env_overrides(cfg)
    return cfg


def section(*path: str) -> dict[str, Any]:
    node: Any = get_config()
    for p in path:
        node = (node or {}).get(p, {})
    return node if isinstance(node, dict) else {}


def app_meta() -> dict[str, str]:
    a = section("app")
    return {
        "app_name": a.get("name", "BaNCS Distribution Channel Adapter - Workbench"),
        "tagline": a.get("tagline", "Launch your product through channels"),
    }


def launcher_url() -> str:
    l = section("launcher")
    return f"http://{l.get('host', '127.0.0.1')}:{int(l.get('port', 8100))}"


def deploy_threshold() -> float:
    return float(section("launcher").get("deploy_threshold", 70))


CHANNEL_ORDER = ["policybazaar", "bancassurance", "d2c", "acko"]
PRODUCT_TYPES = ["TERM", "ULIP", "RETIREMENT"]
PRODUCT_LABELS = {"TERM": "Term", "ULIP": "ULIP", "RETIREMENT": "Retirement"}


def channels() -> list[dict[str, Any]]:
    ch = section("channels")
    base = ch.get("sandbox_base_url", "http://127.0.0.1:8000/partner-sandbox").rstrip("/")
    defaults = {
        "policybazaar": ("PolicyBazaar", "Aggregator"),
        "bancassurance": ("Bancassurance", "Bank partner"),
        "d2c": ("D2C", "Direct digital"),
        "acko": ("Acko", "Digital partner"),
    }
    out = []
    for code in CHANNEL_ORDER:
        c = ch.get(code, {}) if isinstance(ch.get(code), dict) else {}
        name, kind = defaults[code]
        out.append(
            {
                "code": code,
                "name": c.get("name", name),
                "kind": c.get("kind", kind),
                "spec_url": c.get("spec_url", f"{base}/{code}/openapi.json"),
                "consent_url": c.get("consent_url", f"{base}/{code}/consent"),
            }
        )
    return out


def channel(code: str) -> dict[str, Any] | None:
    return next((c for c in channels() if c["code"] == code), None)
