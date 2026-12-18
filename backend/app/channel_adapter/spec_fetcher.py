"""Consent-based retrieval of partner OpenAPI contracts and flattening into field catalogues."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx

from app.channel_adapter import partner_sandbox
from app.channel_adapter.integrity import sha256
from app.channel_adapter.settings import channel


async def request_consent(code: str, consent_url: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            r = await client.post(consent_url, json={"requested_by": "ClauseCraft Adapter Workbench", "purpose": "adapter-build"})
            r.raise_for_status()
            return r.json()
    except httpx.HTTPError:
        if code in partner_sandbox.PARTNERS:  # same-process portal (e.g. during hot reload)
            return await partner_sandbox.grant_consent(code, {"requested_by": "ClauseCraft Adapter Workbench"})
        raise


async def download_spec(code: str, spec_url: str, token: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.get(spec_url, headers={"X-Consent-Token": token, "Accept": "application/json"})
            r.raise_for_status()
            return r.json()
    except httpx.HTTPError:
        if code in partner_sandbox.PARTNERS and "partner-sandbox" in spec_url:
            return partner_sandbox.build_openapi(code)
        raise


def _resolve(node: dict[str, Any], root: dict[str, Any]) -> dict[str, Any]:
    seen = 0
    while isinstance(node, dict) and "$ref" in node and seen < 10:
        ref = node["$ref"]
        target: Any = root
        for part in ref.lstrip("#/").split("/"):
            target = target.get(part, {})
        node = target
        seen += 1
    return node or {}


def flatten_schema(schema: dict[str, Any], root: dict[str, Any], prefix: str = "", required: bool = True) -> list[dict[str, Any]]:
    schema = _resolve(schema, root)
    out: list[dict[str, Any]] = []
    if schema.get("type") == "object" or "properties" in schema:
        req = set(schema.get("required", []))
        for name, sub in (schema.get("properties") or {}).items():
            path = f"{prefix}.{name}" if prefix else name
            out.extend(flatten_schema(sub, root, path, required and name in req))
        return out
    out.append({
        "path": prefix,
        "name": prefix.split(".")[-1],
        "type": schema.get("type", "string"),
        "format": schema.get("format"),
        "enum": schema.get("enum"),
        "required": bool(required),
        "description": schema.get("description", ""),
        "example": schema.get("example"),
        "date_format": schema.get("x-date-format"),
    })
    return out


def _classify(path: str, op: dict[str, Any]) -> str | None:
    tag = op.get("x-clausecraft-operation")
    if tag in ("quote", "new_business"):
        return tag
    p = path.lower() + " " + (op.get("operationId") or "").lower()
    if any(k in p for k in ("quote", "offer", "premium")):
        return "quote"
    if any(k in p for k in ("proposal", "application", "polic", "issue", "new-business", "newbusiness")):
        return "new_business"
    return None


def parse_openapi(spec: dict[str, Any]) -> dict[str, Any]:
    ops: dict[str, Any] = {}
    for path, item in (spec.get("paths") or {}).items():
        for method, op in (item or {}).items():
            if method.lower() not in ("post", "put"):
                continue
            kind = _classify(path, op)
            if not kind or kind in ops:
                continue
            content = ((op.get("requestBody") or {}).get("content") or {}).get("application/json", {})
            resp = (((op.get("responses") or {}).get("200") or (op.get("responses") or {}).get("201") or {}).get("content") or {}).get("application/json", {})
            ops[kind] = {
                "method": method.upper(),
                "path": path,
                "summary": op.get("summary", ""),
                "request_fields": flatten_schema(content.get("schema", {}), spec),
                "response_fields": flatten_schema(resp.get("schema", {}), spec),
                "request_example": content.get("example") or {},
                "response_example": resp.get("example") or {},
            }
    return ops


async def fetch_channel_spec(code: str, spec_url: str | None = None) -> dict[str, Any]:
    ch = channel(code)
    if not ch:
        raise ValueError(f"Unknown channel {code}")
    url = spec_url or ch["spec_url"]
    consent = await request_consent(code, ch["consent_url"])
    raw = await download_spec(code, url, consent.get("token", ""))
    operations = parse_openapi(raw)
    public_consent = {k: v for k, v in consent.items() if k != "token"}
    return {
        "channel_code": code,
        "channel_name": ch["name"],
        "spec_url": url,
        "spec_hash": sha256(raw),
        "openapi_version": raw.get("openapi", ""),
        "title": (raw.get("info") or {}).get("title", ""),
        "version": (raw.get("info") or {}).get("version", ""),
        "consent": public_consent,
        "operations": operations,
        "raw": raw,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }
