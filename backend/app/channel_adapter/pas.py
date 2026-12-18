"""PAS (TCS BaNCS) connector used by every generated adapter.

If `[pas]` URLs are configured in config/connections.toml and reachable, the canonical request is
forwarded (mode LIVE). Otherwise — or on any failure — a deterministic simulator built on the
platform's actuarial and underwriting engines answers (mode SIMULATED). Stateless by design.
"""
from __future__ import annotations

import hashlib
import json
from datetime import date, timedelta
from typing import Any

from app.channel_adapter.settings import section

ENGINE_CHANNEL = {"policybazaar": "aggregator", "acko": "aggregator", "bancassurance": "bancassurance", "d2c": "d2c"}
MODAL_FACTOR = {"ANNUAL": 1.0, "HALF_YEARLY": 0.51, "QUARTERLY": 0.26, "MONTHLY": 0.0875}
MODES_PER_YEAR = {"ANNUAL": 1, "HALF_YEARLY": 2, "QUARTERLY": 4, "MONTHLY": 12}


def _ref(prefix: str, payload: dict[str, Any]) -> str:
    h = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()[:10].upper()
    return f"{prefix}-{h}"


def _age(dob: str | None) -> int:
    if not dob:
        return 35
    from app.channel_adapter.runtime import age_on

    return age_on(dob)


def _uw_category(pt: str) -> str:
    return {"TERM": "TERM", "ULIP": "ULIP", "RETIREMENT": "SAVINGS"}.get(pt, "TERM")


def _retirement_projection(age: int, vesting: int, annual_premium: float, rules: dict[str, Any]) -> dict[str, float]:
    years = max(1, vesting - age)
    out: dict[str, float] = {}
    for rate, key in ((0.04, "4"), (0.08, "8")):
        fv = 0.0
        for _ in range(years):
            fv = (fv + annual_premium * 0.97) * (1 + rate) * (1 - 0.0135)
        out[key] = round(fv, 2)
    comm = float((rules.get("type_specific") or {}).get("commutation_max_pct") or 60)
    annuitised = out["8"] * (1 - comm / 100.0) if comm < 100 else out["8"] * 0.4
    out["pension"] = round(annuitised * 0.065, 2)
    return out


def simulate_quote(canonical: dict[str, Any], rules: dict[str, Any], channel: str) -> dict[str, Any]:
    from app.engine.actuarial import generate_benefit_illustration

    pt = (canonical.get("product_type") or rules.get("product", {}).get("product_type") or "TERM").upper()
    prod = rules.get("product", {})
    age = _age(canonical.get("date_of_birth"))
    gender = canonical.get("gender") or "M"
    smoker = bool(canonical.get("smoker"))
    mode = canonical.get("premium_mode") or "ANNUAL"
    term = int(canonical.get("policy_term") or (rules.get("coverage", {}).get("policy_term") or {}).get("min") or 20)
    ppt = int(canonical.get("premium_payment_term") or term)
    sa = float(canonical.get("sum_assured") or 0)
    ap = float(canonical.get("annual_premium") or 0) or None
    resp: dict[str, Any] = {"maturity_value_4pct": None, "maturity_value_8pct": None, "annual_pension": None}

    if pt == "RETIREMENT":
        vesting = int(canonical.get("vesting_age") or 60)
        term = max(1, vesting - age)
        ppt = min(ppt, term) if canonical.get("premium_payment_term") else term
        base = float(ap or (rules.get("premium") or {}).get("min_annual_premium") or 24000)
        proj = _retirement_projection(age, vesting, base, rules)
        sa = sa or round(base * 1.05 * ppt, 2)
        gst = 0.0
        resp.update({"maturity_value_4pct": proj["4"], "maturity_value_8pct": proj["8"], "annual_pension": proj["pension"]})
    else:
        bi = generate_benefit_illustration(
            uin=prod.get("uin") or "SIM", product_name=prod.get("product_name") or pt, category=pt, age=age, gender=gender,
            smoker=smoker, sum_assured=sa or 10_000_000.0, annual_premium=ap, policy_term_years=term, ppt_years=ppt,
            channel_code=ENGINE_CHANNEL.get(channel, "d2c"),
        )
        base = float(bi["base_annual_premium"])
        gst = float(bi["gst_amount"])
        sa = float(bi["sum_assured"])
        if pt == "ULIP":
            resp.update({"maturity_value_4pct": bi.get("maturity_benefit_4pct"), "maturity_value_8pct": bi.get("maturity_benefit_8pct")})

    factor = MODAL_FACTOR.get(mode, 1.0)
    modal_base = round(base * factor, 2)
    modal_gst = round(gst * factor, 2)
    resp.update({
        "quote_id": _ref("QT", {**canonical, "channel": channel}),
        "plan_code": prod.get("uin") or f"SIM-{pt}",
        "base_premium": modal_base,
        "gst_amount": modal_gst,
        "total_premium": round(modal_base + modal_gst, 2),
        "premium_mode": mode,
        "sum_assured": round(sa, 2),
        "policy_term": term,
        "premium_payment_term": ppt,
        "valid_until": (date.today() + timedelta(days=30)).isoformat(),
        "status": "SUCCESS",
        "message": f"{prod.get('product_name') or pt} quote generated",
    })
    return resp


def simulate_new_business(canonical: dict[str, Any], rules: dict[str, Any], channel: str) -> dict[str, Any]:
    from app.engine.underwriting import evaluate_underwriting

    pt = (canonical.get("product_type") or rules.get("product", {}).get("product_type") or "TERM").upper()
    age = _age(canonical.get("date_of_birth"))
    sa = float(canonical.get("sum_assured") or 0) or float(canonical.get("annual_premium") or 0) * 10 or 1_000_000.0
    income = float(canonical.get("annual_income") or 0) or max(600_000.0, sa / 15)
    uw = evaluate_underwriting(category=_uw_category(pt), age=age, gender=canonical.get("gender") or "M",
                               smoker=bool(canonical.get("smoker")), annual_income=income, sum_assured=sa)
    decision = str(uw.get("decision") or "ACCEPT").upper()
    if "DECLINE" in decision or "REJECT" in decision:
        status = "DECLINED"
    elif "REFER" in decision or "POSTPONE" in decision or "MEDICAL" in decision:
        status = "REFERRED"
    else:
        status = "ISSUED"
    proposal = _ref("PRP", {**canonical, "channel": channel})
    return {
        "proposal_number": proposal,
        "policy_number": proposal.replace("PRP", "POL") if status == "ISSUED" else None,
        "policy_status": status,
        "underwriting_decision": decision,
        "premium_collected": float(canonical.get("payment_amount") or 0),
        "issue_date": date.today().isoformat() if status == "ISSUED" else None,
        "status": "SUCCESS" if status != "DECLINED" else "DECLINED",
        "message": {"ISSUED": "Policy issued", "REFERRED": "Proposal referred for underwriting requirements",
                    "DECLINED": "Proposal declined by underwriting"}[status],
    }


def _live(operation: str, canonical: dict[str, Any]) -> dict[str, Any] | None:
    cfg = section("pas")
    url = cfg.get("quote_url" if operation == "quote" else "new_business_url")
    if not url:
        return None
    import httpx

    headers = {"Content-Type": "application/json"}
    if cfg.get("api_key_env"):
        import os

        key = os.environ.get(cfg["api_key_env"])
        if key:
            headers["Authorization"] = f"Bearer {key}"
    try:
        r = httpx.post(url, json=canonical, headers=headers, timeout=float(cfg.get("timeout_seconds", 4)))
        if r.status_code < 300:
            return r.json()
    except Exception:  # noqa: BLE001 — any PAS failure falls back to the simulator
        return None
    return None


def call_pas_sync(operation: str, canonical: dict[str, Any], rules: dict[str, Any], channel: str = "d2c") -> tuple[dict[str, Any], str]:
    live = _live(operation, canonical)
    if live is not None:
        return live, "LIVE"
    if operation == "quote":
        return simulate_quote(canonical, rules, channel), "SIMULATED"
    return simulate_new_business(canonical, rules, channel), "SIMULATED"


def pas_status() -> dict[str, Any]:
    cfg = section("pas")
    configured = bool(cfg.get("quote_url") or cfg.get("new_business_url"))
    return {"configured": configured, "mode": "LIVE" if configured else "SIMULATED",
            "quote_url": cfg.get("quote_url") or None, "new_business_url": cfg.get("new_business_url") or None}
