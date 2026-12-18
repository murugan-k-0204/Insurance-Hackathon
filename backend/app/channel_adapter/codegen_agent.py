"""Adapter Coding Agent — turns a validated mapping into a standalone FastAPI adapter module.

Generated code is deterministic (one explicit line per mapped field), embeds the product rules as a
deep-frozen constant with its sha256, and delegates validation / PAS calls to `runtime`. Claude Opus 5.5
writes a short review note when configured; code generation itself never waits on an LLM.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import ModuleType
from typing import Any

from app.channel_adapter import llm
from app.channel_adapter.canonical import NB_REQUIRED_EXTRA, REQUIRED_BY_PRODUCT
from app.channel_adapter.integrity import canonical_json, rules_hash, rules_payload, sha256
from app.channel_adapter.settings import GENERATED_DIR

OP_ROUTE = {"quote": "quote", "new_business": "new-business"}
OP_LABEL = {"quote": "Quote", "new_business": "New Business"}


def entrypoints(channel: str, product_type: str) -> list[dict[str, str]]:
    base = f"/channels/{channel}/{product_type.lower()}"
    return [{"operation": op, "method": "POST", "path": f"{base}/{OP_ROUTE[op]}"} for op in ("quote", "new_business")]


def _in_expr(row: dict[str, Any]) -> str:
    src = f"rt.get_path(payload, {row['channel_field']!r})"
    t, d = row.get("transform"), row.get("transform_detail")
    if t == "iso_date":
        return f"rt.to_iso_date({src})"
    if t == "date_format":
        return f"rt.to_iso_date({src}, {d!r})"
    if t == "enum_map":
        return f"rt.enum_map({src}, {d!r})"
    if t == "number":
        return f"rt.to_number({src})"
    if t == "integer":
        return f"rt.to_int({src})"
    if t == "boolean" or (t == "identity" and row.get("channel_type") == "boolean"):
        return f"rt.to_bool({src})"
    return src


def _out_expr(row: dict[str, Any]) -> str:
    src = f"pas.get({row['canonical_field']!r})"
    t, d = row.get("transform"), row.get("transform_detail")
    if t == "date_format":
        return f"rt.from_iso_date({src}, {d!r})"
    if t in ("enum_map", "status_code"):
        return f"rt.enum_map({src}, {d!r})"
    if t == "number":
        return f"rt.to_number({src})"
    if t == "integer":
        return f"rt.to_int({src})"
    return src


def _inbound_fn(op: str, rows: list[dict[str, Any]]) -> list[str]:
    lines = [f"def inbound_{op}(payload: dict[str, Any]) -> dict[str, Any]:",
             f'    """{OP_LABEL[op]}: channel request → canonical PAS request."""',
             "    c: dict[str, Any] = {}"]
    passthrough = []
    for r in rows:
        if r.get("canonical_field"):
            if r["canonical_field"] == "product_type":
                lines.append(f"    # {r['channel_field']} is pinned to the locked product type")
                continue
            note = f"  # rule: {r['rule_binding']}" if r.get("rule_binding") else ""
            lines.append(f"    c[{r['canonical_field']!r}] = {_in_expr(r)}{note}")
        else:
            passthrough.append(r["channel_field"])
    lines.append("    c[\"product_type\"] = PRODUCT_TYPE")
    if passthrough:
        items = ", ".join(f"{p!r}: rt.get_path(payload, {p!r})" for p in passthrough)
        lines.append(f"    c[\"channel_metadata\"] = rt.compact({{{items}}})")
    lines.append("    return c")
    return lines


def _outbound_fn(op: str, rows: list[dict[str, Any]]) -> list[str]:
    lines = [f"def outbound_{op}(pas: dict[str, Any]) -> dict[str, Any]:",
             f'    """{OP_LABEL[op]}: canonical PAS response → channel response contract."""',
             "    out: dict[str, Any] = {}"]
    for r in rows:
        if r.get("canonical_field"):
            lines.append(f"    rt.set_path(out, {r['channel_field']!r}, {_out_expr(r)})")
    lines.append("    return out")
    return lines


def render_adapter(*, adapter_id: str, spec: dict[str, Any], channel_spec: dict[str, Any], mapping: dict[str, Any]) -> str:
    pt = spec["product"]["product_type"]
    code = channel_spec["channel_code"]
    name = channel_spec.get("channel_name", code)
    rules = rules_payload(spec)
    rh = rules_hash(spec)
    required = {"quote": REQUIRED_BY_PRODUCT[pt], "new_business": REQUIRED_BY_PRODUCT[pt] + NB_REQUIRED_EXTRA}
    eps = entrypoints(code, pt)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rules_literal = json.dumps(rules, indent=4, ensure_ascii=False, default=str).replace("null", "None").replace("true", "True").replace("false", "False")

    L: list[str] = [
        f'"""{name} × {spec["product"].get("product_name") or pt} channel adapter.',
        "",
        f"Adapter   : {adapter_id}",
        f"Spec      : {spec.get('spec_id')} (rules sha256 {rh})",
        f"Partner   : {channel_spec.get('title', name)} v{channel_spec.get('version', '')} (spec sha256 {str(channel_spec.get('spec_hash', ''))[:16]})",
        f"Generated : {stamp} by Adapter Coding Agent",
        "",
        "Generated code — regenerate from the Workbench instead of editing. Product rules are embedded",
        "read-only; every request is validated against them before the PAS is called.",
        '"""',
        "from __future__ import annotations",
        "",
        "from typing import Any",
        "",
        "from fastapi import APIRouter, Request",
        "from fastapi.responses import JSONResponse",
        "",
        "from app.channel_adapter import runtime as rt",
        "from app.channel_adapter.integrity import rules_hash as _rehash",
        "",
        f"ADAPTER_ID = {adapter_id!r}",
        f"CHANNEL = {code!r}",
        f"CHANNEL_NAME = {name!r}",
        f"PRODUCT_TYPE = {pt!r}",
        f"SPEC_ID = {spec.get('spec_id')!r}",
        f"RULES_HASH = {rh!r}",
        f"REQUIRED = {required!r}",
        f"ENDPOINTS = {eps!r}",
        "",
        "# Locked product rules (deep-frozen: MappingProxyType / tuples — writes raise TypeError)",
        f"PRODUCT_RULES = rt.freeze({rules_literal})",
        "",
        "",
    ]
    ops = mapping["operations"]
    for op in ("quote", "new_business"):
        if op not in ops:
            continue
        L += _inbound_fn(op, ops[op]["request"]) + ["", ""]
        L += _outbound_fn(op, ops[op]["response"]) + ["", ""]
    L += [
        "HANDLERS = {",
        *[f"    {op!r}: (inbound_{op}, outbound_{op})," for op in ("quote", "new_business") if op in ops],
        "}",
        "",
        "",
        "def verify_rules() -> bool:",
        '    """Re-hashes the embedded rules; must equal RULES_HASH."""',
        "    return _rehash(rt.thaw(PRODUCT_RULES)) == RULES_HASH",
        "",
        "",
        "def handle(operation: str, payload: dict[str, Any]) -> dict[str, Any]:",
        "    inbound, outbound = HANDLERS[operation]",
        "    return rt.run_operation(operation=operation, payload=payload, inbound=inbound, outbound=outbound,",
        "                            rules=PRODUCT_RULES, required=REQUIRED[operation], product_type=PRODUCT_TYPE,",
        "                            channel=CHANNEL, adapter_id=ADAPTER_ID, rules_hash=RULES_HASH)",
        "",
        "",
        f"router = APIRouter(prefix={f'/channels/{code}/{pt.lower()}'!r}, tags=[{f'{name} · {pt.title() if pt != 'ULIP' else pt}'!r}])",
        "",
        "",
        "async def _serve(operation: str, request: Request) -> JSONResponse:",
        "    try:",
        "        payload = await request.json()",
        "    except Exception:  # noqa: BLE001",
        "        payload = None",
        "    if not isinstance(payload, dict):",
        '        return JSONResponse({"error": "INVALID_PAYLOAD", "message": "JSON object body required"}, status_code=400,',
        '                            headers={"X-ClauseCraft-Adapter": ADAPTER_ID, "X-Rules-Hash": RULES_HASH, "X-PAS-Mode": "NOT_CALLED"})',
        "    res = handle(operation, payload)",
        '    return JSONResponse(res["body"], status_code=res["status_code"], headers=res["headers"])',
        "",
        "",
        f'@router.post("/quote", summary={f"{name} · {pt} quote"!r})',
        "async def quote(request: Request) -> JSONResponse:",
        '    return await _serve("quote", request)',
        "",
        "",
        f'@router.post("/new-business", summary={f"{name} · {pt} new business"!r})',
        "async def new_business(request: Request) -> JSONResponse:",
        '    return await _serve("new_business", request)',
        "",
        "",
        '@router.get("/health", summary="Adapter health and rule integrity")',
        "async def health() -> dict[str, Any]:",
        '    return {"adapter_id": ADAPTER_ID, "channel": CHANNEL, "product_type": PRODUCT_TYPE, "status": "UP",',
        '            "rules_hash": RULES_HASH, "rules_verified": verify_rules()}',
        "",
    ]
    return "\n".join(L)


def _module_name(adapter_id: str) -> str:
    return "clausecraft_adapter_" + adapter_id.replace("-", "_").lower()


def load_adapter(adapter_id: str, base_dir: Path | None = None) -> ModuleType:
    path = (base_dir or GENERATED_DIR) / adapter_id / "adapter.py"
    name = _module_name(adapter_id)
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise FileNotFoundError(path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


async def run_codegen(*, adapter_id: str, spec: dict[str, Any], channel_spec: dict[str, Any], mapping: dict[str, Any],
                      use_llm: bool = True) -> dict[str, Any]:
    run = llm.new_run("Adapter_Coding_Agent", "Adapter Coder", "claude_opus_5_5")
    pt = spec["product"]["product_type"]
    code = channel_spec["channel_code"]
    src = render_adapter(adapter_id=adapter_id, spec=spec, channel_spec=channel_spec, mapping=mapping)
    compile(src, f"{adapter_id}/adapter.py", "exec")  # syntax gate before anything is written
    rh = rules_hash(spec)
    mapping_doc = {"adapter_id": adapter_id, "channel_code": code, "product_type": pt, "spec_id": spec.get("spec_id"),
                   "operations": mapping["operations"], "rule_bindings": mapping.get("rule_bindings", []), "stats": mapping.get("stats", {})}
    lock = {"spec_id": spec.get("spec_id"), "rules_hash": rh, "algorithm": "sha256(canonical_json(rules))", "locked": True,
            "rules": rules_payload(spec), "generated_at": datetime.now(timezone.utc).isoformat()}

    out_dir = GENERATED_DIR / adapter_id
    out_dir.mkdir(parents=True, exist_ok=True)
    files = []
    for fname, lang, content in (("adapter.py", "python", src),
                                 ("mapping.json", "json", json.dumps(mapping_doc, indent=2, ensure_ascii=False, default=str)),
                                 ("rules.lock.json", "json", json.dumps(lock, indent=2, ensure_ascii=False, default=str))):
        (out_dir / fname).write_text(content, encoding="utf-8")
        files.append({"name": fname, "language": lang, "lines": content.count("\n") + 1, "content": content})
    mapped = sum(1 for o in mapping["operations"].values() for d in o.values() for r in d if r.get("canonical_field"))
    run["steps"].append(f"Generated adapter.py · {files[0]['lines']} lines · {mapped} field transforms")
    run["steps"].append(f"Embedded locked rules (sha256 {rh[:12]}) as deep-frozen constant")

    mod = load_adapter(adapter_id)
    verified = mod.verify_rules()
    run["steps"].append("Module compiled and imported · rule hash " + ("verified" if verified else "MISMATCH"))

    if use_llm and llm.provider_status("claude_opus_5_5")["status"] == "ready":
        res = await llm.complete("claude_opus_5_5", system="You review generated insurance channel adapters. Reply with at most 3 short bullet findings.",
                                 user=src[:6000], agent_name="Adapter_Coding_Agent", timeout=15)
        if res.get("ok"):
            review = res["text"].strip()
            (out_dir / "REVIEW.md").write_text(review, encoding="utf-8")
            files.append({"name": "REVIEW.md", "language": "markdown", "lines": review.count("\n") + 1, "content": review})
            run["steps"].append(f"Code review by {llm.display_name(res['served_by'])}")
    llm.finish_run(run)
    return {"adapter_id": adapter_id, "files": files, "entrypoints": entrypoints(code, pt), "rules_hash": rh,
            "rules_verified": verified, "source_sha256": sha256(src.encode()), "agent_run": run}


__all__ = ["run_codegen", "load_adapter", "entrypoints", "render_adapter", "canonical_json"]
