"""Mapping Agent — aligns a partner's API contract with the canonical PAS contract and binds every
field to the locked product rules. Graph + text embeddings with Hungarian assignment; an
open-source LLM (OpenAI-compatible URL) reviews only low-confidence pairs."""
from __future__ import annotations

import json
import re
from typing import Any

import numpy as np
from scipy.optimize import linear_sum_assignment

from app.channel_adapter import llm
from app.channel_adapter.canonical import CONTRACT, RULE_BINDINGS, describe_constraint, irrelevant_for
from app.channel_adapter.embeddings import KnowledgeGraph, TextSpace, cosine, field_doc, pca_2d, tokens, type_compat
from app.channel_adapter.settings import section

VALUE_SYNONYMS: dict[str, dict[str, list[str]]] = {
    "gender": {"M": ["m", "male", "man"], "F": ["f", "female", "woman"], "T": ["t", "other", "x", "o", "transgender", "third"]},
    "premium_mode": {"ANNUAL": ["a", "annual", "yearly", "y", "annually"], "HALF_YEARLY": ["h", "half_yearly", "semi_annual", "s", "halfyearly"],
                     "QUARTERLY": ["q", "quarterly"], "MONTHLY": ["m", "monthly"]},
    "product_type": {"TERM": ["t", "term", "term_life", "termlife"], "ULIP": ["u", "ulip", "unit_linked"], "RETIREMENT": ["p", "pension", "retirement", "r"]},
}
BOOL_TRUE = {"y", "yes", "true", "1"}
BOOL_FALSE = {"n", "no", "false", "0"}


def _weights() -> tuple[float, float, float, float, float]:
    e = section("embedding")
    return (float(e.get("weight_graph", 0.5)), float(e.get("weight_text", 0.3)), float(e.get("weight_type", 0.2)),
            float(e.get("accept_threshold", 0.45)), float(e.get("llm_review_below", 0.62)))


def _norm_name(s: str) -> str:
    return "".join(tokens(s))


ROLE_PREFIXES = ("applicant", "insured", "customer", "member", "proposer", "policyholder", "life", "la", "cust")


def _leaf_variants(path: str) -> set[str]:
    """Normalised leaf plus the leaf with a party-role prefix stripped (applicant_dob → dob)."""
    leaf = path.split(".")[-1]
    toks = tokens(leaf)
    out = {"".join(toks)}
    if len(toks) > 1 and toks[0] in ROLE_PREFIXES:
        out.add("".join(toks[1:]))
    return out


def derive_transform(canonical_name: str, canonical: dict[str, Any], field: dict[str, Any], direction: str) -> tuple[str, Any]:
    """Returns (transform, detail). direction 'in' = channel→canonical, 'out' = canonical→channel."""
    ct = canonical["type"]
    enum = field.get("enum")
    if ct == "date":
        fmt = field.get("date_format")
        ex = str(field.get("example") or "")
        if not fmt and re.match(r"^\d{2}/\d{2}/\d{4}$", ex):
            fmt = "DD/MM/YYYY"
        return ("date_format" if fmt and fmt != "YYYY-MM-DD" else "iso_date"), (fmt or "YYYY-MM-DD")
    if ct == "boolean":
        if field.get("type") == "boolean":
            return "identity", None
        if enum:
            m = {}
            for v in enum:
                lv = str(v).lower()
                if lv in BOOL_TRUE:
                    m[str(v)] = True
                elif lv in BOOL_FALSE:
                    m[str(v)] = False
            if direction == "out":
                return "enum_map", {("true" if b else "false"): k for k, b in m.items()}
            return "enum_map", m
        return "boolean", None
    if ct == "enum" and enum:
        table = VALUE_SYNONYMS.get(canonical_name, {})
        m: dict[str, str] = {}
        for v in enum:
            lv = str(v).lower()
            for canon, syns in table.items():
                if lv == canon.lower() or lv in syns:
                    m[str(v)] = canon
                    break
        if direction == "out":
            return "enum_map", {c: ch for ch, c in m.items()}
        return "enum_map", m
    if ct == "number":
        return "number", None
    if ct == "integer":
        return "integer", None
    if canonical_name == "status" and re.match(r"^\d+$", str(field.get("example") or "")):
        return "status_code", {"SUCCESS": str(field.get("example")), "DECLINED": "99", "REFERRED": "10"}
    return "identity", None


def match_fields(channel_fields: list[dict[str, Any]], canonical: dict[str, dict[str, Any]], key_prefix: str,
                 embeds: dict[str, np.ndarray], text: TextSpace) -> list[dict[str, Any]]:
    wg, wt, wty, accept, review = _weights()
    can_names = list(canonical.keys())
    n, m = len(channel_fields), len(can_names)
    score = np.zeros((n, m))
    parts: dict[tuple[int, int], dict[str, float]] = {}
    exact: set[tuple[int, int]] = set()
    for i, f in enumerate(channel_fields):
        fnode = f"ch:{key_prefix}:{f['path']}"
        leaf_vars = _leaf_variants(f["path"])
        path_norm = _norm_name(f["path"])
        for j, cname in enumerate(can_names):
            c = canonical[cname]
            g = cosine(embeds.get(fnode), embeds.get(f"can:{cname}"))
            t = text.sim(fnode, f"can:{cname}")
            ty = type_compat(c, f)
            s = wg * g + wt * t + wty * ty
            names = {_norm_name(cname)} | {_norm_name(x) for x in c.get("synonyms", [])}
            if (leaf_vars & names or path_norm in names) and ty >= 0.5:
                s = max(s, 0.9 + 0.1 * ty)
                exact.add((i, j))
            score[i, j] = s
            parts[(i, j)] = {"graph": round(g, 3), "text": round(t, 3), "type": round(ty, 3)}
    rows: list[dict[str, Any]] = []
    assigned: dict[int, int] = {}
    if n and m:
        r_idx, c_idx = linear_sum_assignment(-score)
        assigned = {int(r): int(c) for r, c in zip(r_idx, c_idx)}
    for i, f in enumerate(channel_fields):
        j = assigned.get(i)
        s = float(score[i, j]) if j is not None else 0.0
        row = {
            "channel_field": f["path"], "channel_type": f.get("type"), "channel_enum": f.get("enum"), "required": bool(f.get("required")),
            "description": f.get("description", ""), "example": f.get("example"),
            "canonical_field": None, "confidence": round(s, 3), "scores": parts.get((i, j), {}) if j is not None else {},
            "method": "passthrough", "transform": "passthrough", "transform_detail": None, "rule_binding": None, "status": "passthrough",
            "_field": f,
        }
        if j is not None and s >= accept:
            cname = can_names[j]
            row.update({
                "canonical_field": cname,
                "method": "exact" if (i, j) in exact else "embedding",
                "rule_binding": RULE_BINDINGS.get(cname),
                "status": "mapped" if s >= review or (i, j) in exact else "low_confidence",
            })
        elif j is not None:
            row["candidate"] = can_names[j]
        rows.append(row)
    return rows


async def llm_review(rows: list[dict[str, Any]], canonical: dict[str, dict[str, Any]], channel_name: str, run: dict[str, Any]) -> tuple[int, str]:
    targets = [r for r in rows if r["status"] == "low_confidence" or (r["status"] == "passthrough" and r.get("candidate") and r["required"])]
    if not targets:
        return 0, "not_needed"
    st = llm.provider_status("open_source")
    if st["status"] != "ready":
        for r in targets:
            if r["status"] == "low_confidence":
                r["method"] = "embedding"
        return 0, "embedding_only"
    items = [{"field": r["channel_field"], "description": r["description"], "type": r["channel_type"], "proposed": r["canonical_field"] or r.get("candidate")} for r in targets]
    system = ("You map insurance partner API fields to a canonical policy-admin contract. For each item answer with the best canonical field "
              "name from the allowed list, or null if none applies. Reply ONLY JSON: {\"<field>\": \"<canonical or null>\"}.")
    user = json.dumps({"partner": channel_name, "allowed": list(canonical.keys()), "items": items})
    res = await llm.complete("open_source", system=system, user=user, agent_name="Mapping_Agent", timeout=12)
    if not res.get("ok") or res.get("served_by") != "open_source":
        return 0, "unavailable"
    from app.engine.harness_orchestrator import _extract_json_object

    verdict = _extract_json_object(res["text"])
    used = {r["canonical_field"] for r in rows if r["canonical_field"] and r not in targets}
    changed = 0
    for r in targets:
        v = verdict.get(r["channel_field"])
        if v in canonical and v not in used:
            r.update({"canonical_field": v, "method": "llm", "status": "mapped", "rule_binding": RULE_BINDINGS.get(v),
                      "confidence": max(r["confidence"], 0.7)})
            used.add(v)
            changed += 1
        elif v is None and r["status"] == "low_confidence":
            r.update({"canonical_field": None, "method": "llm", "status": "passthrough"})
            changed += 1
    run["steps"].append(f"Open-source LLM reviewed {len(targets)} low-confidence pairs")
    return changed, "reviewed"


async def run_mapper(spec: dict[str, Any], channel_spec: dict[str, Any]) -> dict[str, Any]:
    run = llm.new_run("Mapping_Agent", "Mapper", "open_source")
    product_type = spec["product"]["product_type"]
    code = channel_spec["channel_code"]
    ops = channel_spec["operations"]
    e = section("embedding")

    kg = KnowledgeGraph()
    docs: dict[str, str] = {}
    all_canonical: dict[str, dict[str, Any]] = {}
    for op, dirs in CONTRACT.items():
        for d, fields in dirs.items():
            for name, c in fields.items():
                all_canonical.setdefault(name, c)
    for name, c in all_canonical.items():
        kg.add_doc_node(f"can:{name}", name, c["description"], c["synonyms"], kind="canonical")
        docs[f"can:{name}"] = field_doc(name, c["description"] + " " + " ".join(c["synonyms"]))
    for op in ("quote", "new_business"):
        if op not in ops:
            continue
        for d, key in (("request_fields", "req"), ("response_fields", "res")):
            for f in ops[op][d]:
                node = f"ch:{op}:{key}:{f['path']}"
                kg.add_doc_node(node, f["path"], f.get("description", ""), kind="channel")
                docs[node] = field_doc(f["path"], f.get("description", ""))
    rule_nodes = []
    for cname, rpath in RULE_BINDINGS.items():
        rnode = f"rule:{rpath}"
        kg.G.add_node(rnode, kind="rule")
        kg.G.add_edge(rnode, f"can:{cname}", weight=3.0)
        for t in tokens(rpath):
            kg.G.add_node(f"tok:{t}", kind="token")
            kg.G.add_edge(rnode, f"tok:{t}", weight=0.6)
        rule_nodes.append(rnode)
    kg.add_thesaurus()
    embeds = kg.embed(int(e.get("dimensions", 32)), int(e.get("window", 3)))
    text = TextSpace(docs)
    run["steps"].append(f"Knowledge graph: {kg.G.number_of_nodes()} nodes · {kg.G.number_of_edges()} edges · NetMF d={int(e.get('dimensions', 32))}")

    out_ops: dict[str, Any] = {}
    llm_changed = 0
    llm_status = "not_needed"
    irrelevant = irrelevant_for(product_type)
    for op in ("quote", "new_business"):
        if op not in ops:
            continue
        req_rows = match_fields(ops[op]["request_fields"], CONTRACT[op]["request"], f"{op}:req", embeds, text)
        res_rows = match_fields(ops[op]["response_fields"], CONTRACT[op]["response"], f"{op}:res", embeds, text)
        for rows, canon in ((req_rows, CONTRACT[op]["request"]), (res_rows, CONTRACT[op]["response"])):
            ch, st = await llm_review(rows, canon, channel_spec["channel_name"], run)
            llm_changed += ch
            if st in ("reviewed", "embedding_only", "unavailable") and llm_status in ("not_needed", "embedding_only"):
                llm_status = st
        for rows, canon, direction in ((req_rows, CONTRACT[op]["request"], "in"), (res_rows, CONTRACT[op]["response"], "out")):
            for r in rows:
                f = r.pop("_field")
                r.pop("candidate", None)
                if r["canonical_field"]:
                    t, detail = derive_transform(r["canonical_field"], canon[r["canonical_field"]], f, direction)
                    r["transform"], r["transform_detail"] = t, detail
                    r["date_format"] = f.get("date_format") or (detail if t == "date_format" else None)
                    r["applies_to_product"] = r["canonical_field"] not in irrelevant
        out_ops[op] = {"request": req_rows, "response": res_rows}

    all_rows = [r for o in out_ops.values() for d in o.values() for r in d]
    mapped = [r for r in all_rows if r["canonical_field"]]
    passthrough = [r for r in all_rows if not r["canonical_field"] and not r["required"]]
    unmapped = [r for r in all_rows if not r["canonical_field"] and r["required"]]
    for r in unmapped:
        r["status"] = "unmapped"
    coverage = 100 * (len(mapped) + len(passthrough)) / max(1, len(all_rows))
    mean_conf = float(np.mean([r["confidence"] for r in mapped])) if mapped else 0.0

    bindings = []
    seen = set()
    for op, o in out_ops.items():
        for r in o["request"]:
            c = r["canonical_field"]
            if c and c in RULE_BINDINGS and (op, c) not in seen:
                seen.add((op, c))
                bindings.append({"canonical": c, "channel_field": r["channel_field"], "rule_path": RULE_BINDINGS[c],
                                 "constraint": describe_constraint(c, spec), "operation": op,
                                 "applies_to_product": c not in irrelevant})

    # embedding scatter: canonical + this channel's quote request fields + rule nodes
    pick = [f"can:{n}" for n in all_canonical] + [f"ch:quote:req:{f['path']}" for f in ops.get("quote", {}).get("request_fields", [])] + rule_nodes
    pick = [p for p in pick if p in embeds]
    pts = pca_2d(np.array([embeds[p] for p in pick])) if pick else np.zeros((0, 2))
    points = []
    for p, (x, y) in zip(pick, pts):
        group = "canonical" if p.startswith("can:") else ("rule" if p.startswith("rule:") else "channel")
        label = p.split(":", 1)[1] if group != "channel" else p.split(":", 3)[3]
        points.append({"id": p, "label": label, "group": group, "x": round(float(x), 4), "y": round(float(y), 4)})

    run["steps"].append(f"Hungarian assignment mapped {len(mapped)} fields · {len(passthrough)} passthrough · {len(unmapped)} unmapped")
    run["steps"].append(f"Bound {len(bindings)} fields to locked product rules (read-only)")
    if llm_status == "embedding_only":
        run["steps"].append("Open-source LLM not configured — graph-embedding decision retained")
    llm.finish_run(run)
    return {
        "operations": out_ops,
        "rule_bindings": bindings,
        "embedding": {"method": e.get("method", "NetMF graph embedding + char-trigram TF-IDF"), "dimensions": int(e.get("dimensions", 32)),
                      "graph": {"nodes": kg.G.number_of_nodes(), "edges": kg.G.number_of_edges()}, "points": points},
        "stats": {"coverage_pct": round(coverage, 1), "mean_confidence": round(mean_conf, 3), "mapped": len(mapped),
                  "passthrough": len(passthrough), "unmapped": len(unmapped), "llm_reviewed": llm_changed, "llm_status": llm_status,
                  "total": len(all_rows)},
        "agent_run": run,
    }
