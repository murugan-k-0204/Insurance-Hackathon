"""Tiered LLM gateway: Gemini 4 Carbon (Vertex), Claude Opus 5.5 (Anthropic), open-source LLM
(any OpenAI-compatible URL). Every call is bounded by a timeout and degrades gracefully."""
from __future__ import annotations

import asyncio
import os
import time
import uuid
from typing import Any

import httpx

from app.channel_adapter.settings import section

TIER_OF = {"gemini_4_carbon": "standard", "claude_opus_5_5": "critical", "open_source": "open"}


def _cfg(key: str) -> dict[str, Any]:
    return section("llm", key)


def display_name(key: str) -> str:
    return _cfg(key).get("display_name", {"gemini_4_carbon": "Gemini 4 Carbon", "claude_opus_5_5": "Claude Opus 5.5", "open_source": "Open-source LLM"}.get(key, key))


def provider_status(key: str) -> dict[str, Any]:
    c = _cfg(key)
    enabled = str(c.get("enabled", True)).lower() not in ("false", "0", "no")
    provider = c.get("provider", "")
    status = "ready"
    endpoint = c.get("base_url", "")
    if not enabled:
        status = "disabled"
    elif provider == "vertex":
        endpoint = "Google Cloud (ADC)"
    elif provider == "anthropic":
        if not os.environ.get(c.get("api_key_env", "ANTHROPIC_API_KEY")):
            status = "fallback"
    elif provider == "openai_compatible":
        local = any(h in endpoint for h in ("127.0.0.1", "localhost"))
        if not local and not os.environ.get(c.get("api_key_env", "OPEN_LLM_API_KEY")):
            status = "unconfigured"
    return {
        "key": key,
        "display_name": display_name(key),
        "tier": TIER_OF.get(key, "standard"),
        "provider": provider,
        "status": status,
        "endpoint": endpoint,
        "fallback": c.get("fallback"),
        "role": c.get("role", ""),
    }


def all_status() -> list[dict[str, Any]]:
    return [provider_status(k) for k in ("gemini_4_carbon", "claude_opus_5_5", "open_source")]


async def _vertex(system: str, user: str, agent_name: str, timeout: float) -> dict[str, Any]:
    from app.engine.harness_orchestrator import harness_runtime

    meta = await asyncio.wait_for(
        harness_runtime.execute_agent(agent_name=agent_name, system_prompt=system, user_prompt=user, max_turns=1),
        timeout=timeout,
    )
    ok = meta.get("status") == "COMPLETED" and bool(meta.get("final_text"))
    return {"text": meta.get("final_text", ""), "ok": ok, "tokens": int(meta.get("prompt_tokens", 0)) + int(meta.get("completion_tokens", 0))}


async def _anthropic(c: dict[str, Any], system: str, user: str, timeout: float) -> dict[str, Any]:
    key = os.environ.get(c.get("api_key_env", "ANTHROPIC_API_KEY"))
    if not key:
        raise RuntimeError("no_key")
    async with httpx.AsyncClient(timeout=timeout) as client:
        r = await client.post(
            f"{c.get('base_url', 'https://api.anthropic.com/v1').rstrip('/')}/messages",
            headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
            json={"model": c.get("model"), "max_tokens": 1500, "system": system, "messages": [{"role": "user", "content": user}]},
        )
        r.raise_for_status()
        data = r.json()
    text = "".join(b.get("text", "") for b in data.get("content", []) if isinstance(b, dict))
    usage = data.get("usage") or {}
    return {"text": text, "ok": bool(text), "tokens": int(usage.get("input_tokens", 0)) + int(usage.get("output_tokens", 0))}


async def _openai_compatible(c: dict[str, Any], system: str, user: str, timeout: float) -> dict[str, Any]:
    key = os.environ.get(c.get("api_key_env", "OPEN_LLM_API_KEY"), "")
    headers = {"content-type": "application/json"}
    if key:
        headers["authorization"] = f"Bearer {key}"
    async with httpx.AsyncClient(timeout=timeout) as client:
        r = await client.post(
            f"{c.get('base_url', '').rstrip('/')}/chat/completions",
            headers=headers,
            json={"model": c.get("model"), "temperature": 0, "max_tokens": 800,
                  "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]},
        )
        r.raise_for_status()
        data = r.json()
    text = ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
    usage = data.get("usage") or {}
    return {"text": text, "ok": bool(text), "tokens": int(usage.get("total_tokens", 0))}


async def complete(key: str, *, system: str, user: str, agent_name: str, timeout: float | None = None) -> dict[str, Any]:
    """Returns {text, ok, served_by (config key), status, latency_ms, tokens, note}."""
    started = time.perf_counter()
    st = provider_status(key)
    c = _cfg(key)
    t = float(timeout or c.get("timeout_seconds", 20))
    result: dict[str, Any] = {"text": "", "ok": False, "tokens": 0}
    served_by = key
    note = ""
    try:
        if st["status"] in ("disabled", "unconfigured"):
            raise RuntimeError(st["status"])
        if c.get("provider") == "vertex":
            result = await _vertex(system, user, agent_name, t)
        elif c.get("provider") == "anthropic":
            result = await _anthropic(c, system, user, t)
        elif c.get("provider") == "openai_compatible":
            result = await _openai_compatible(c, system, user, t)
    except Exception as exc:  # noqa: BLE001
        note = f"{display_name(key)} unavailable ({type(exc).__name__ if not str(exc) else str(exc)[:40]})"
        fb = c.get("fallback")
        if fb and fb in TIER_OF and fb != key:
            try:
                remaining = max(5.0, t)
                result = await _vertex(system, user, agent_name, remaining) if _cfg(fb).get("provider") == "vertex" else {"text": "", "ok": False, "tokens": 0}
                served_by = fb
                note += f" · failover to {display_name(fb)}"
            except Exception:  # noqa: BLE001
                result = {"text": "", "ok": False, "tokens": 0}
    return {
        **result,
        "served_by": served_by,
        "status": "COMPLETED" if result.get("ok") else ("FALLBACK" if note else "EMPTY"),
        "latency_ms": int((time.perf_counter() - started) * 1000),
        "note": note,
    }


def new_run(agent: str, display: str, model_key: str) -> dict[str, Any]:
    return {
        "run_id": f"AGT-{uuid.uuid4().hex[:10].upper()}",
        "agent": agent,
        "display_name": display,
        "model_label": display_name(model_key),
        "tier": TIER_OF.get(model_key, "standard"),
        "status": "COMPLETED",
        "latency_ms": 0,
        "steps": [],
        "_t0": time.perf_counter(),
        "_tokens": 0,
    }


def finish_run(run: dict[str, Any], status: str | None = None) -> dict[str, Any]:
    run["latency_ms"] = int((time.perf_counter() - run.pop("_t0", time.perf_counter())) * 1000)
    if status:
        run["status"] = status
    return run
