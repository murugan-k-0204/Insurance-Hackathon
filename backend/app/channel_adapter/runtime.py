"""Runtime helpers imported by generated channel adapters (transforms, rule guard, PAS call)."""
from __future__ import annotations

import time
from datetime import date, datetime
from typing import Any, Callable

from app.channel_adapter.integrity import freeze, thaw  # noqa: F401  (re-exported for generated code)

MISSING = object()


def get_path(obj: Any, path: str, default: Any = None) -> Any:
    node = obj
    for p in path.split("."):
        if not isinstance(node, dict) or p not in node:
            return default
        node = node[p]
    return node


def set_path(obj: dict[str, Any], path: str, value: Any) -> None:
    if value is None:
        return
    parts = path.split(".")
    node = obj
    for p in parts[:-1]:
        node = node.setdefault(p, {})
    node[parts[-1]] = value


_PY_FMT = {"YYYY-MM-DD": "%Y-%m-%d", "DD/MM/YYYY": "%d/%m/%Y", "DD-MM-YYYY": "%d-%m-%Y", "MM/DD/YYYY": "%m/%d/%Y", "YYYYMMDD": "%Y%m%d"}


def to_iso_date(value: Any, fmt: str = "YYYY-MM-DD") -> str | None:
    if value in (None, ""):
        return None
    if isinstance(value, (date, datetime)):
        return value.strftime("%Y-%m-%d")
    s = str(value).strip()[:10]
    for f in [_PY_FMT.get(fmt, "%Y-%m-%d"), *_PY_FMT.values()]:
        try:
            return datetime.strptime(s, f).strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise ValueError(f"Unrecognised date '{value}' (expected {fmt})")


def from_iso_date(value: Any, fmt: str = "YYYY-MM-DD") -> str | None:
    if value in (None, ""):
        return None
    d = datetime.strptime(str(value)[:10], "%Y-%m-%d")
    return d.strftime(_PY_FMT.get(fmt, "%Y-%m-%d"))


def enum_map(value: Any, table: dict[str, Any], strict: bool = False) -> Any:
    if value is None:
        return None
    key = str(value).lower() if isinstance(value, bool) else str(value)
    if key in table:
        return table[key]
    low = {str(k).lower(): v for k, v in table.items()}
    if key.lower() in low:
        return low[key.lower()]
    if strict:
        raise ValueError(f"Value '{value}' not in {list(table)}")
    return value


def to_number(value: Any) -> float | None:
    if value in (None, ""):
        return None
    return float(str(value).replace(",", ""))


def to_int(value: Any) -> int | None:
    if value in (None, ""):
        return None
    return int(float(str(value).replace(",", "")))


def to_bool(value: Any) -> bool | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in ("y", "yes", "true", "1")


def compact(d: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in d.items() if v not in (None, "", {})}


def age_on(dob_iso: str, on: date | None = None) -> int:
    d = datetime.strptime(dob_iso, "%Y-%m-%d").date()
    on = on or date.today()
    return on.year - d.year - ((on.month, on.day) < (d.month, d.day))


class RuleViolation(Exception):
    def __init__(self, violations: list[dict[str, Any]], code: str = "PRODUCT_RULE_VIOLATION"):
        super().__init__(code)
        self.violations = violations
        self.code = code


def _in_range(v: float | None, node: Any) -> bool:
    if v is None or not node:
        return True
    lo, hi = node.get("min"), node.get("max")
    return (lo is None or v >= lo) and (hi is None or v <= hi)


def validate(canonical: dict[str, Any], rules: Any, required: list[str]) -> list[dict[str, Any]]:
    """Read-only evaluation of a canonical request against the frozen product rules."""
    v: list[dict[str, Any]] = []
    missing = [f for f in required if canonical.get(f) in (None, "")]
    for f in missing:
        v.append({"field": f, "rule": "required", "message": f"{f} is required"})
    if missing:
        return v
    elig = rules.get("eligibility", {})
    cov = rules.get("coverage", {})
    prem = rules.get("premium", {})
    ts = rules.get("type_specific", {})
    age = age_on(canonical["date_of_birth"]) if canonical.get("date_of_birth") else None
    if age is not None and not _in_range(age, elig.get("entry_age")):
        ea = elig.get("entry_age") or {}
        v.append({"field": "date_of_birth", "rule": "eligibility.entry_age", "message": f"Entry age {age} outside {ea.get('min')}–{ea.get('max')}"})
    term = canonical.get("policy_term")
    mat = (elig.get("maturity_age") or {}).get("max")
    if age is not None and term and mat and age + term > mat:
        v.append({"field": "policy_term", "rule": "eligibility.maturity_age", "message": f"Maturity age {age + term} exceeds {mat}"})
    pt = cov.get("policy_term") or {}
    if term is not None and not _in_range(term, pt):
        v.append({"field": "policy_term", "rule": "coverage.policy_term", "message": f"Policy term {term} outside {pt.get('min')}–{pt.get('max')}"})
    sa = canonical.get("sum_assured")
    if sa is not None and not _in_range(sa, cov.get("sum_assured")):
        s = cov.get("sum_assured") or {}
        v.append({"field": "sum_assured", "rule": "coverage.sum_assured", "message": f"Sum assured {sa:,.0f} outside {s.get('min')}–{s.get('max')}"})
    modes = cov.get("premium_payment_modes") or ()
    if canonical.get("premium_mode") and modes and canonical["premium_mode"] not in modes:
        v.append({"field": "premium_mode", "rule": "coverage.premium_payment_modes", "message": f"Mode {canonical['premium_mode']} not filed ({', '.join(modes)})"})
    genders = elig.get("genders") or ()
    if canonical.get("gender") and genders and canonical["gender"] not in genders:
        v.append({"field": "gender", "rule": "eligibility.genders", "message": f"Gender {canonical['gender']} not eligible"})
    ap = canonical.get("annual_premium")
    if ap is not None and prem.get("min_annual_premium") and ap < prem["min_annual_premium"]:
        v.append({"field": "annual_premium", "rule": "premium.min_annual_premium", "message": f"Annual premium {ap:,.0f} below minimum {prem['min_annual_premium']:,.0f}"})
    if ap is not None and prem.get("max_annual_premium") and ap > prem["max_annual_premium"]:
        v.append({"field": "annual_premium", "rule": "premium.max_annual_premium", "message": "Annual premium above maximum"})
    funds = ts.get("funds") or ()
    if canonical.get("fund_option") and funds and not any(str(canonical["fund_option"]).lower() in f.lower() or f.lower() in str(canonical["fund_option"]).lower() for f in funds):
        v.append({"field": "fund_option", "rule": "type_specific.funds", "message": f"Fund '{canonical['fund_option']}' not offered"})
    va = canonical.get("vesting_age")
    if va is not None and ts.get("vesting_age") and not _in_range(va, ts.get("vesting_age")):
        r = ts["vesting_age"]
        v.append({"field": "vesting_age", "rule": "type_specific.vesting_age", "message": f"Vesting age {va} outside {r.get('min')}–{r.get('max')}"})
    if va is not None and age is not None and va <= age:
        v.append({"field": "vesting_age", "rule": "type_specific.vesting_age", "message": "Vesting age must exceed current age"})
    ao = canonical.get("annuity_option")
    opts = ts.get("annuity_options") or ()
    if ao and opts and str(ao).upper() not in opts:
        v.append({"field": "annuity_option", "rule": "type_specific.annuity_options", "message": f"Annuity option '{ao}' not offered"})
    return v


def run_operation(
    *,
    operation: str,
    payload: dict[str, Any],
    inbound: Callable[[dict[str, Any]], dict[str, Any]],
    outbound: Callable[[dict[str, Any]], dict[str, Any]],
    rules: Any,
    required: list[str],
    product_type: str,
    channel: str,
    adapter_id: str,
    rules_hash: str,
) -> dict[str, Any]:
    """Executes inbound transform → rule guard → PAS → outbound transform with a step trace."""
    from app.channel_adapter.pas import call_pas_sync

    trace: list[dict[str, Any]] = []
    t0 = time.perf_counter()
    headers = {"X-ClauseCraft-Adapter": adapter_id, "X-Rules-Hash": rules_hash, "X-PAS-Mode": "NOT_CALLED"}

    def step(name: str, detail: str, ok: bool, started: float) -> None:
        trace.append({"step": name, "detail": detail, "ms": round((time.perf_counter() - started) * 1000, 2), "ok": ok})

    s = time.perf_counter()
    try:
        canonical = inbound(payload or {})
    except (ValueError, TypeError) as exc:
        step("inbound_transform", f"Payload rejected: {exc}", False, s)
        return {"status_code": 400, "body": {"error": "INVALID_PAYLOAD", "message": str(exc)}, "headers": headers, "trace": trace,
                "pas_mode": "NOT_CALLED", "canonical": None, "latency_ms": round((time.perf_counter() - t0) * 1000, 2)}
    step("inbound_transform", f"{len([k for k, v in canonical.items() if v not in (None, '', {})])} canonical fields from {channel} payload", True, s)

    s = time.perf_counter()
    violations = validate(canonical, rules, required)
    if violations:
        code = "MISSING_REQUIRED" if all(x["rule"] == "required" for x in violations) else "PRODUCT_RULE_VIOLATION"
        step("rule_validation", f"{len(violations)} violation(s) against locked rules", False, s)
        return {"status_code": 422, "body": {"error": code, "violations": violations, "rules_hash": rules_hash}, "headers": headers,
                "trace": trace, "pas_mode": "NOT_CALLED", "canonical": canonical, "latency_ms": round((time.perf_counter() - t0) * 1000, 2)}
    step("rule_validation", f"Passed locked {product_type} rules · sha256 {rules_hash[:10]}", True, s)

    s = time.perf_counter()
    pas_resp, mode = call_pas_sync(operation, canonical, thaw(rules), channel=channel)
    headers["X-PAS-Mode"] = mode
    step("pas_call", f"PAS {operation} · {mode}", pas_resp.get("status") not in ("ERROR",), s)

    s = time.perf_counter()
    body = outbound(pas_resp)
    step("outbound_transform", f"{channel} response contract · {len(body)} top-level fields", True, s)
    return {"status_code": 200, "body": body, "headers": headers, "trace": trace, "pas_mode": mode, "canonical": canonical,
            "pas_response": pas_resp, "latency_ms": round((time.perf_counter() - t0) * 1000, 2)}
