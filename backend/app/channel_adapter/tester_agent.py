"""Tester Agent — derives a test suite from the locked product rules and the partner contract, runs it
against the adapter (in-process or over HTTP on the deployed gateway) and computes an integration
confidence score."""
from __future__ import annotations

import copy
import time
import uuid
from datetime import date, timedelta
from typing import Any, Callable

from app.channel_adapter import llm
from app.channel_adapter.integrity import probe_write_protection, rules_hash

Invoker = Callable[[str, dict[str, Any]], tuple[int, dict[str, Any], dict[str, str], float]]

NULLABLE_OUT = {"policy_number", "issue_date", "maturity_value_4pct", "maturity_value_8pct", "annual_pension", "message"}
WEIGHTS = [("coverage", "Mapping coverage", 0.25), ("mapping_confidence", "Mapping confidence", 0.20),
           ("pass_rate", "Test pass rate", 0.30), ("contract", "Contract conformance", 0.15), ("integrity", "Rule integrity", 0.10)]


def _clamp(v: float, lo: Any, hi: Any) -> float:
    if lo is not None:
        v = max(v, lo)
    if hi is not None:
        v = min(v, hi)
    return v


def _dob_for_age(age: int, days_after_birthday: int = 120) -> str:
    today = date.today()
    try:
        bday = today.replace(year=today.year - age)
    except ValueError:
        bday = today.replace(year=today.year - age, day=28)
    return (bday - timedelta(days=days_after_birthday)).isoformat()


def base_canonical(spec: dict[str, Any], operation: str, age: int | None = None) -> dict[str, Any]:
    pt = spec["product"]["product_type"]
    el, cov, prem, ts = spec.get("eligibility", {}), spec.get("coverage", {}), spec.get("premium", {}), spec.get("type_specific", {}) or {}
    ea = el.get("entry_age") or {}
    age = int(age if age is not None else _clamp(35, ea.get("min"), ea.get("max")))
    mat_max = (el.get("maturity_age") or {}).get("max")
    pterm = cov.get("policy_term") or {}
    modes = cov.get("premium_payment_modes") or ["ANNUAL"]
    genders = el.get("genders") or ["M"]
    c: dict[str, Any] = {
        "channel_reference": "LEAD-" + uuid.uuid4().hex[:8].upper(),
        "date_of_birth": _dob_for_age(age),
        "gender": "M" if "M" in genders else genders[0],
        "smoker": False,
        "annual_income": 1_800_000,
        "premium_mode": "ANNUAL" if "ANNUAL" in modes else modes[0],
    }
    term = int(_clamp(20, pterm.get("min"), pterm.get("max")))
    if mat_max:
        term = int(max(pterm.get("min") or 1, min(term, mat_max - age)))
    min_ap = float(prem.get("min_annual_premium") or 0)
    if pt == "TERM":
        sa = float(_clamp(10_000_000, (cov.get("sum_assured") or {}).get("min"), (cov.get("sum_assured") or {}).get("max")))
        c.update({"sum_assured": sa, "policy_term": term, "premium_payment_term": term})
    elif pt == "ULIP":
        ap = max(min_ap, 60_000.0)
        sa = float(_clamp(ap * 10, (cov.get("sum_assured") or {}).get("min"), (cov.get("sum_assured") or {}).get("max")))
        term = int(_clamp(15, pterm.get("min"), pterm.get("max")))
        if mat_max:
            term = int(max(pterm.get("min") or 1, min(term, mat_max - age)))
        c.update({"annual_premium": ap, "sum_assured": sa, "policy_term": term, "premium_payment_term": term})
        funds = ts.get("funds") or []
        if funds:
            c["fund_option"] = funds[0]
    else:
        va = ts.get("vesting_age") or {}
        vest = int(_clamp(60, va.get("min"), va.get("max")))
        if vest <= age:
            vest = int(_clamp(age + 10, va.get("min"), va.get("max")))
        ap = max(min_ap, 50_000.0)
        term = int(_clamp(max(1, vest - age), pterm.get("min"), pterm.get("max")))
        c.update({"annual_premium": ap, "vesting_age": vest, "policy_term": term, "premium_payment_term": term})
        opts = ts.get("annuity_options") or []
        if opts:
            c["annuity_option"] = opts[0]
    if operation == "new_business":
        c.update({
            "quote_id": "QT-" + uuid.uuid4().hex[:10].upper(), "proposer_name": "Aarav Sharma", "mobile": "9876543210",
            "email": "aarav.sharma@example.in", "pan": "ABCPS1234K", "nominee_name": "Diya Sharma", "nominee_relationship": "SPOUSE",
            "payment_reference": "PAY-" + uuid.uuid4().hex[:10].upper(), "payment_amount": 25_000.0,
            "consent_id": "CNS-" + uuid.uuid4().hex[:8].upper(), "kyc_reference": "CKYC" + uuid.uuid4().hex[:10].upper(),
        })
    return c


def _set(obj: dict[str, Any], path: str, value: Any) -> None:
    parts = path.split(".")
    node = obj
    for p in parts[:-1]:
        node = node.setdefault(p, {})
    node[parts[-1]] = value


def _delete(obj: dict[str, Any], path: str) -> None:
    parts = path.split(".")
    node: Any = obj
    for p in parts[:-1]:
        node = node.get(p) if isinstance(node, dict) else None
        if node is None:
            return
    if isinstance(node, dict):
        node.pop(parts[-1], None)


def _to_channel(row: dict[str, Any], value: Any) -> Any:
    from app.channel_adapter.runtime import from_iso_date

    if value is None:
        return None
    t, d = row.get("transform"), row.get("transform_detail")
    if t == "date_format":
        return from_iso_date(value, d)
    if t == "enum_map" and isinstance(d, dict):
        for ch, canon in d.items():
            if canon == value or str(canon).lower() == str(value).lower():
                return {"true": True, "false": False}.get(ch, ch) if isinstance(value, bool) and row.get("channel_type") == "boolean" else ch
        return value
    if row.get("channel_type") == "string" and isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(int(value)) if float(value).is_integer() else str(value)
    if row.get("channel_type") == "integer" and isinstance(value, float):
        return int(value)
    return value


def channel_payload(mapping: dict[str, Any], channel_spec: dict[str, Any], operation: str, canonical: dict[str, Any]) -> dict[str, Any]:
    """Renders a canonical request in the partner's own request shape using the mapping."""
    rows = mapping["operations"][operation]["request"]
    example = copy.deepcopy(channel_spec["operations"].get(operation, {}).get("request_example") or {})
    out: dict[str, Any] = {}
    product_value = canonical.get("product_type")
    for r in rows:
        cf = r.get("canonical_field")
        if cf == "product_type":
            v = _to_channel(r, product_value) if product_value else None
            if v is None:
                from app.channel_adapter.runtime import get_path

                v = get_path(example, r["channel_field"])
            if v is not None:
                _set(out, r["channel_field"], v)
            continue
        if cf:
            v = _to_channel(r, canonical.get(cf))
            if v is not None:
                _set(out, r["channel_field"], v)
        else:
            from app.channel_adapter.runtime import get_path

            v = get_path(example, r["channel_field"])
            if v is not None:
                _set(out, r["channel_field"], v)
    return out


def _row_for(mapping: dict[str, Any], operation: str, canonical_field: str) -> dict[str, Any] | None:
    return next((r for r in mapping["operations"][operation]["request"] if r.get("canonical_field") == canonical_field), None)


def build_cases(spec: dict[str, Any], channel_spec: dict[str, Any], mapping: dict[str, Any]) -> list[dict[str, Any]]:
    pt = spec["product"]["product_type"]
    el, cov, prem = spec.get("eligibility", {}), spec.get("coverage", {}), spec.get("premium", {})
    ea = el.get("entry_age") or {}
    modes = cov.get("premium_payment_modes") or []
    cases: list[dict[str, Any]] = []

    def add(cid: str, op: str, cat: str, name: str, expected: int, canonical: dict[str, Any] | None = None,
            payload: dict[str, Any] | None = None) -> None:
        if payload is None:
            payload = channel_payload(mapping, channel_spec, op, canonical or base_canonical(spec, op))
        cases.append({"id": cid, "operation": op, "category": cat, "name": name, "expected": str(expected), "request": payload})

    p = "Q"
    add(f"{p}-HAPPY-01", "quote", "happy_path", f"{pt.title()} quote · standard life", 200)
    alt = base_canonical(spec, "quote")
    alt["gender"] = "F" if "F" in (el.get("genders") or ["F"]) else alt["gender"]
    alt_mode = next((m for m in ("MONTHLY", "HALF_YEARLY", "QUARTERLY") if m in modes), None)
    mode_row = _row_for(mapping, "quote", "premium_mode")
    if alt_mode and mode_row and isinstance(mode_row.get("transform_detail"), dict) and alt_mode in mode_row["transform_detail"].values():
        alt["premium_mode"] = alt_mode
    add(f"{p}-HAPPY-02", "quote", "happy_path", f"Quote · female life · {alt['premium_mode'].replace('_', '-').lower()} mode", 200, alt)

    if ea.get("min") is not None:
        add(f"{p}-BND-01", "quote", "boundary", f"Minimum entry age {ea['min']}", 200, base_canonical(spec, "quote", age=int(ea["min"])))
    if ea.get("max") is not None:
        c = base_canonical(spec, "quote", age=int(ea["max"]))
        mat = (el.get("maturity_age") or {}).get("max")
        pmin = (cov.get("policy_term") or {}).get("min") or 1
        ok = not (mat and mat - int(ea["max"]) < pmin)
        if pt == "RETIREMENT":
            va = (spec.get("type_specific") or {}).get("vesting_age") or {}
            ok = ok and (va.get("max") is None or va["max"] > int(ea["max"]))
        if ok:
            add(f"{p}-BND-02", "quote", "boundary", f"Maximum entry age {ea['max']}", 200, c)
    sa_min = (cov.get("sum_assured") or {}).get("min")
    if pt == "TERM" and sa_min:
        c = base_canonical(spec, "quote")
        c["sum_assured"] = float(sa_min)
        add(f"{p}-BND-03", "quote", "boundary", f"Sum assured at filed minimum {sa_min:,.0f}", 200, c)

    if ea.get("max") is not None:
        c = base_canonical(spec, "quote")
        c["date_of_birth"] = _dob_for_age(int(ea["max"]) + 1)
        add(f"{p}-NEG-01", "quote", "negative", f"Entry age {int(ea['max']) + 1} above filed maximum", 422, c)
    dob_row = _row_for(mapping, "quote", "date_of_birth")
    if dob_row:
        payload = channel_payload(mapping, channel_spec, "quote", base_canonical(spec, "quote"))
        _delete(payload, dob_row["channel_field"])
        add(f"{p}-NEG-02", "quote", "negative", f"Missing required {dob_row['channel_field']}", 422, payload=payload)
        payload = channel_payload(mapping, channel_spec, "quote", base_canonical(spec, "quote"))
        _set(payload, dob_row["channel_field"], "31-02-19X0")
        add(f"{p}-NEG-03", "quote", "negative", "Malformed date of birth", 400, payload=payload)
    if pt == "TERM" and sa_min:
        c = base_canonical(spec, "quote")
        c["sum_assured"] = float(sa_min) * 0.5
        add(f"{p}-NEG-04", "quote", "negative", "Sum assured below filed minimum", 422, c)
    elif prem.get("min_annual_premium"):
        c = base_canonical(spec, "quote")
        c["annual_premium"] = float(prem["min_annual_premium"]) * 0.5
        add(f"{p}-NEG-04", "quote", "negative", "Annual premium below filed minimum", 422, c)
    if mode_row and modes:
        payload = channel_payload(mapping, channel_spec, "quote", base_canonical(spec, "quote"))
        _set(payload, mode_row["channel_field"], "WEEKLY")
        add(f"{p}-NEG-05", "quote", "negative", "Premium mode not in filing", 422, payload=payload)

    add("NB-HAPPY-01", "new_business", "happy_path", "New business proposal · full KYC", 200)
    pan_row = _row_for(mapping, "new_business", "pan")
    if pan_row:
        payload = channel_payload(mapping, channel_spec, "new_business", base_canonical(spec, "new_business"))
        _delete(payload, pan_row["channel_field"])
        add("NB-NEG-01", "new_business", "negative", f"Missing required {pan_row['channel_field']}", 422, payload=payload)
    if ea.get("max") is not None:
        c = base_canonical(spec, "new_business")
        c["date_of_birth"] = _dob_for_age(int(ea["max"]) + 2)
        add("NB-NEG-02", "new_business", "negative", "Proposal outside entry-age corridor", 422, c)
    return cases


def _leaf_paths(obj: Any, prefix: str = "") -> list[str]:
    if isinstance(obj, dict):
        out: list[str] = []
        for k, v in obj.items():
            out.extend(_leaf_paths(v, f"{prefix}.{k}" if prefix else k))
        return out
    return [prefix]


def contract_check(channel_spec: dict[str, Any], mapping: dict[str, Any], operation: str, body: dict[str, Any]) -> tuple[bool, str]:
    fields = channel_spec["operations"][operation]["response_fields"]
    allowed = {f["path"] for f in fields}
    nullable_paths = {r["channel_field"] for r in mapping["operations"][operation]["response"] if r.get("canonical_field") in NULLABLE_OUT}
    required = {f["path"] for f in fields if f.get("required")} - nullable_paths
    got = set(_leaf_paths(body))
    extra = sorted(got - allowed)
    missing = sorted(required - got)
    ok = not extra and not missing
    detail = f"{len(got)} fields conform to {channel_spec.get('channel_name')} schema" if ok else \
        f"unexpected: {', '.join(extra[:4]) or '—'} · missing: {', '.join(missing[:4]) or '—'}"
    return ok, detail


def execute_cases(cases: list[dict[str, Any]], invoker: Invoker) -> list[dict[str, Any]]:
    results = []
    for c in cases:
        try:
            status, body, headers, ms = invoker(c["operation"], copy.deepcopy(c["request"]))
        except Exception as exc:  # noqa: BLE001
            status, body, headers, ms = 0, {"error": type(exc).__name__, "message": str(exc)[:200]}, {}, 0.0
        passed = str(status) == c["expected"]
        if isinstance(body, dict) and body.get("violations"):
            detail = "; ".join(v.get("message", "") for v in body["violations"][:3])
        elif isinstance(body, dict) and body.get("error"):
            detail = f"{body.get('error')}: {body.get('message', '')}"
        else:
            detail = f"HTTP {status}"
        results.append({**c, "actual": str(status), "passed": passed, "latency_ms": round(ms, 2),
                        "pas_mode": headers.get("X-PAS-Mode") or headers.get("x-pas-mode") or "NOT_CALLED", "detail": detail,
                        "rules_hash_header": headers.get("X-Rules-Hash") or headers.get("x-rules-hash"),
                        "response": body})
    return results


def summarize(results: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(results)
    passed = sum(1 for r in results if r["passed"])
    by_cat: dict[str, dict[str, int]] = {}
    for r in results:
        b = by_cat.setdefault(r["category"], {"total": 0, "passed": 0})
        b["total"] += 1
        b["passed"] += int(r["passed"])
    return {"total": total, "passed": passed, "failed": total - passed, "pass_rate": round(100 * passed / max(1, total), 1), "by_category": by_cat}


def in_process_invoker(module: Any) -> Invoker:
    def call(op: str, payload: dict[str, Any]) -> tuple[int, dict[str, Any], dict[str, str], float]:
        t = time.perf_counter()
        res = module.handle(op, payload)
        return res["status_code"], res["body"], res["headers"], (time.perf_counter() - t) * 1000
    return call


def http_invoker(base_url: str, channel: str, product_type: str) -> Invoker:
    import httpx

    route = {"quote": "quote", "new_business": "new-business"}

    def call(op: str, payload: dict[str, Any]) -> tuple[int, dict[str, Any], dict[str, str], float]:
        url = f"{base_url}/channels/{channel}/{product_type.lower()}/{route[op]}"
        t = time.perf_counter()
        r = httpx.post(url, json=payload, timeout=10)
        try:
            body = r.json()
        except ValueError:
            body = {"raw": r.text[:300]}
        return r.status_code, body, dict(r.headers), (time.perf_counter() - t) * 1000
    return call


def grade(score: float) -> str:
    return "A" if score >= 85 else "B" if score >= 70 else "C" if score >= 55 else "D"


def run_suite(*, spec: dict[str, Any], channel_spec: dict[str, Any], mapping: dict[str, Any], invoker: Invoker,
              module: Any | None = None) -> dict[str, Any]:
    """Runs functional cases + contract + integrity; returns {cases, summary, confidence, integrity_events}."""
    cases = build_cases(spec, channel_spec, mapping)
    results = execute_cases(cases, invoker)

    contract_results = []
    for op in ("quote", "new_business"):
        happy = next((r for r in results if r["operation"] == op and r["category"] == "happy_path" and r["actual"] == "200"), None)
        cid = f"C-{'Q' if op == 'quote' else 'NB'}-SCHEMA"
        if happy is None:
            contract_results.append({"id": cid, "operation": op, "category": "contract", "name": f"{op} response matches partner schema",
                                     "expected": "conform", "actual": "no 200 response", "passed": False, "latency_ms": 0,
                                     "pas_mode": "NOT_CALLED", "detail": "happy path failed", "request": {}, "response": {}})
            continue
        ok, detail = contract_check(channel_spec, mapping, op, happy["response"])
        contract_results.append({"id": cid, "operation": op, "category": "contract", "name": f"{'Quote' if op == 'quote' else 'New business'} response matches partner schema",
                                 "expected": "conform", "actual": "conform" if ok else "deviation", "passed": ok, "latency_ms": 0,
                                 "pas_mode": happy["pas_mode"], "detail": detail, "request": {}, "response": happy["response"]})

    integrity_results = []
    events: list[dict[str, Any]] = []
    spec_hash = rules_hash(spec)
    if module is not None:
        probes = probe_write_protection(module.PRODUCT_RULES)
        blocked = all(p["blocked"] for p in probes)
        for pr in probes:
            events.append({"action": "WRITE_ATTEMPT_BLOCKED" if pr["blocked"] else "WRITE_ATTEMPT_ALLOWED", "outcome": "BLOCKED" if pr["blocked"] else "MISMATCH",
                           "detail": pr["attempt"]})
        integrity_results.append({"id": "I-RULES-RO", "operation": "quote", "category": "integrity", "name": "Embedded product rules are read-only",
                                  "expected": "4/4 blocked", "actual": f"{sum(p['blocked'] for p in probes)}/{len(probes)} blocked", "passed": blocked,
                                  "latency_ms": 0, "pas_mode": "NOT_CALLED", "detail": " · ".join(p["attempt"] for p in probes), "request": {}, "response": {}})
        verified = bool(module.verify_rules()) and module.RULES_HASH == spec_hash
    else:
        served = [r["rules_hash_header"] for r in results if r.get("rules_hash_header")]
        verified = bool(served) and all(h == spec_hash for h in served)
    hdr_hash = next((r for r in results if r["actual"] == "200"), None)
    integrity_results.append({"id": "I-RULES-HASH", "operation": "quote", "category": "integrity", "name": "Adapter rule hash equals locked spec hash",
                              "expected": spec_hash[:12], "actual": spec_hash[:12] if verified else "mismatch",
                              "passed": verified, "latency_ms": 0, "pas_mode": hdr_hash["pas_mode"] if hdr_hash else "NOT_CALLED",
                              "detail": "sha256 re-computed from embedded rules", "request": {}, "response": {}})
    events.append({"action": "VERIFY_HASH", "outcome": "OK" if verified else "MISMATCH", "detail": "adapter vs spec"})

    all_results = results + contract_results + integrity_results
    summary = summarize(all_results)
    stats = mapping.get("stats", {})
    func = summarize(results)
    contract_pct = 100 * sum(r["passed"] for r in contract_results) / max(1, len(contract_results))
    integrity_pct = 100 * sum(r["passed"] for r in integrity_results) / max(1, len(integrity_results))
    values = {"coverage": float(stats.get("coverage_pct", 0)), "mapping_confidence": 100 * float(stats.get("mean_confidence", 0)),
              "pass_rate": func["pass_rate"], "contract": contract_pct, "integrity": integrity_pct}
    score = round(sum(values[k] * w for k, _, w in WEIGHTS), 1)
    if integrity_pct < 100:
        score = min(score, 50.0)  # a rule-integrity failure can never deploy
    return {
        "cases": all_results,
        "summary": summary,
        "confidence": {"score": score, "grade": grade(score),
                       "components": [{"key": k, "label": lab, "value": round(values[k], 1), "weight": w} for k, lab, w in WEIGHTS]},
        "integrity_events": events,
    }


def run_tester(*, adapter_id: str, spec: dict[str, Any], channel_spec: dict[str, Any], mapping: dict[str, Any], module: Any) -> dict[str, Any]:
    run = llm.new_run("Tester_Agent", "Tester", "gemini_4_carbon")
    res = run_suite(spec=spec, channel_spec=channel_spec, mapping=mapping, invoker=in_process_invoker(module), module=module)
    s = res["summary"]
    run["steps"].append(f"Derived {s['total']} cases from locked rules + partner contract")
    run["steps"].append(f"{s['passed']}/{s['total']} passed · PAS {next((c['pas_mode'] for c in res['cases'] if c['pas_mode'] != 'NOT_CALLED'), 'SIMULATED')}")
    run["steps"].append(f"Integration confidence {res['confidence']['score']} ({res['confidence']['grade']})")
    llm.finish_run(run)
    return {"adapter_id": adapter_id, "test_run_id": "TR-" + uuid.uuid4().hex[:10].upper(), **res, "agent_run": run}
