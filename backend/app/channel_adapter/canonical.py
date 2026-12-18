"""Canonical PAS (TCS BaNCS) contract that every channel adapter maps onto, plus the binding of
canonical fields to product rules. Synonyms seed the knowledge graph used by the Mapper."""
from __future__ import annotations

from typing import Any

# field -> (type, description, synonyms, enum_values)
F = dict[str, Any]


def _f(type_: str, desc: str, syn: list[str], enum: list[str] | None = None, fmt: str | None = None) -> F:
    return {"type": type_, "description": desc, "synonyms": syn, "enum": enum, "format": fmt}


QUOTE_FIELDS: dict[str, F] = {
    "product_type": _f("enum", "Product category plan type", ["product", "product category", "plan type", "prod cd", "category"], ["TERM", "ULIP", "RETIREMENT"]),
    "channel_reference": _f("string", "Partner lead request reference identifier", ["lead id", "request id", "client request id", "branch ref", "branch ref no", "reference", "transaction reference", "ref no"]),
    "date_of_birth": _f("date", "Life assured date of birth", ["dob", "birth date", "date of birth", "birthdate", "born"], fmt="date"),
    "gender": _f("enum", "Life assured gender sex", ["gender", "sex"], ["M", "F", "T"]),
    "smoker": _f("boolean", "Tobacco smoker nicotine user status", ["smoker", "tobacco", "smoking", "nicotine", "uses tobacco"]),
    "annual_income": _f("number", "Gross annual income yearly earnings salary", ["income", "annual income", "salary", "earnings", "yearly earnings"]),
    "sum_assured": _f("number", "Sum assured life cover amount protection", ["sum assured", "cover amount", "sum insured", "life cover", "protection amount", "coverage amount"]),
    "policy_term": _f("integer", "Policy term tenure duration in years", ["policy term", "term years", "tenure", "duration years", "cover years", "policy tenure"]),
    "premium_payment_term": _f("integer", "Premium payment term paying years", ["premium payment term", "ppt", "pay term", "paying years", "prem pay term"]),
    "premium_mode": _f("enum", "Premium payment frequency mode billing cycle", ["premium mode", "payment frequency", "frequency", "billing cycle", "prem mode"], ["ANNUAL", "HALF_YEARLY", "QUARTERLY", "MONTHLY"]),
    "annual_premium": _f("number", "Annual premium investment contribution amount", ["annual premium", "investment amount", "contribution", "premium amount", "annual amount"]),
    "fund_option": _f("string", "ULIP investment fund choice strategy", ["fund", "fund option", "fund choice", "fund strategy", "fund code", "portfolio"]),
    "vesting_age": _f("integer", "Retirement vesting pension start age", ["vesting age", "retirement age", "pension start age"]),
    "annuity_option": _f("string", "Annuity pension payout option type", ["annuity option", "annuity type", "payout type", "annuity plan", "pension option"]),
}

NB_EXTRA_FIELDS: dict[str, F] = {
    "quote_id": _f("string", "Quote reference offer identifier", ["quote id", "quote ref", "offer id", "quote reference"]),
    "proposer_name": _f("string", "Proposer policy holder full name", ["proposer name", "full name", "applicant name", "holder name", "name"]),
    "mobile": _f("string", "Proposer mobile phone number", ["mobile", "phone", "mobile number", "contact number"]),
    "email": _f("string", "Proposer email address", ["email", "email id", "mail"]),
    "pan": _f("string", "Permanent account number PAN tax identifier", ["pan", "pan number", "tax id"]),
    "nominee_name": _f("string", "Nominee beneficiary name", ["nominee name", "beneficiary name", "nominee"]),
    "nominee_relationship": _f("string", "Nominee beneficiary relationship to proposer", ["nominee relationship", "relation", "relationship"]),
    "payment_reference": _f("string", "Payment transaction reference debit id", ["payment reference", "transaction id", "payment ref", "debit txn ref"]),
    "payment_amount": _f("number", "Premium amount paid collected by partner", ["payment amount", "amount paid", "paid amount", "debit amount"]),
    "consent_id": _f("string", "Customer DPDP consent artefact identifier", ["consent id", "consent artefact", "consent token", "consent ref"]),
    "kyc_reference": _f("string", "CKYC KYC identifier reference number", ["kyc", "ckyc", "kyc id", "ckyc number"]),
}

NB_FIELDS: dict[str, F] = {**{k: v for k, v in QUOTE_FIELDS.items()}, **NB_EXTRA_FIELDS}

QUOTE_RESPONSE: dict[str, F] = {
    "quote_id": _f("string", "Quote reference identifier", ["quote id", "quote ref", "offer id", "quote ref no"]),
    "plan_code": _f("string", "Insurer plan product code UIN", ["plan code", "product code", "plan cd"]),
    "base_premium": _f("number", "Base premium before tax net premium", ["base premium", "net premium", "premium base", "base prem"]),
    "gst_amount": _f("number", "GST tax amount on premium", ["gst", "gst amount", "tax amount", "tax"]),
    "total_premium": _f("number", "Total premium payable including GST gross premium", ["total premium", "gross premium", "premium total", "total prem"]),
    "premium_mode": _f("enum", "Premium payment frequency", ["premium mode", "payment frequency", "billing cycle", "frequency"], ["ANNUAL", "HALF_YEARLY", "QUARTERLY", "MONTHLY"]),
    "sum_assured": _f("number", "Sum assured cover amount", ["sum assured", "cover amount", "sum insured", "protection amount"]),
    "policy_term": _f("integer", "Policy term years", ["policy term", "term years", "tenure", "duration years"]),
    "premium_payment_term": _f("integer", "Premium payment term years", ["premium payment term", "pay term", "paying years"]),
    "maturity_value_4pct": _f("number", "Projected maturity value at 4% assumed return low scenario", ["maturity 4", "maturity at 4", "low return", "maturity value 4 percent"]),
    "maturity_value_8pct": _f("number", "Projected maturity value at 8% assumed return high scenario", ["maturity 8", "maturity at 8", "high return", "maturity value 8 percent"]),
    "annual_pension": _f("number", "Projected annual pension annuity payout yearly", ["annual pension", "annuity", "yearly pension", "annual annuity"]),
    "valid_until": _f("date", "Quote validity expiry date", ["valid until", "validity", "expires", "valid till", "expiry"], fmt="date"),
    "status": _f("string", "Quote status state response code", ["status", "state", "quote status", "resp code"]),
    "message": _f("string", "Remarks message note", ["message", "remarks", "note", "resp msg"]),
}

NB_RESPONSE: dict[str, F] = {
    "proposal_number": _f("string", "Proposal application number", ["proposal number", "application number", "application id", "proposal no"]),
    "policy_number": _f("string", "Issued policy number", ["policy number", "policy no", "policy id"]),
    "policy_status": _f("string", "Policy issuance status state", ["policy status", "status", "policy state"]),
    "underwriting_decision": _f("string", "Underwriting risk decision", ["underwriting decision", "uw decision", "risk decision", "decision"]),
    "premium_collected": _f("number", "Premium collected received amount", ["premium collected", "premium received", "amount collected", "premium paid"]),
    "issue_date": _f("date", "Policy issue effective date", ["issue date", "issuance date", "effective date", "issue dt"], fmt="date"),
    "message": _f("string", "Remarks message note", ["message", "remarks", "note", "resp msg"]),
}

CONTRACT: dict[str, dict[str, dict[str, F]]] = {
    "quote": {"request": QUOTE_FIELDS, "response": QUOTE_RESPONSE},
    "new_business": {"request": NB_FIELDS, "response": NB_RESPONSE},
}

# Canonical field -> product rule path it is validated against
RULE_BINDINGS: dict[str, str] = {
    "date_of_birth": "eligibility.entry_age",
    "gender": "eligibility.genders",
    "sum_assured": "coverage.sum_assured",
    "policy_term": "coverage.policy_term",
    "premium_payment_term": "coverage.premium_payment_term",
    "premium_mode": "coverage.premium_payment_modes",
    "annual_premium": "premium.min_annual_premium",
    "fund_option": "type_specific.funds",
    "vesting_age": "type_specific.vesting_age",
    "annuity_option": "type_specific.annuity_options",
    "product_type": "product.product_type",
}

REQUIRED_BY_PRODUCT: dict[str, list[str]] = {
    "TERM": ["date_of_birth", "gender", "sum_assured", "policy_term"],
    "ULIP": ["date_of_birth", "gender", "annual_premium", "policy_term"],
    "RETIREMENT": ["date_of_birth", "gender", "annual_premium", "vesting_age"],
}
NB_REQUIRED_EXTRA = ["proposer_name", "mobile", "pan", "payment_reference"]

RELEVANT_BY_PRODUCT: dict[str, set[str]] = {
    "TERM": {"fund_option", "vesting_age", "annuity_option", "maturity_value_4pct", "maturity_value_8pct", "annual_pension"},
    "ULIP": {"vesting_age", "annuity_option", "annual_pension"},
    "RETIREMENT": {"fund_option"},
}


def irrelevant_for(product_type: str) -> set[str]:
    """Canonical fields that do not apply to a product type (mapped but not exercised)."""
    return RELEVANT_BY_PRODUCT.get(product_type, set())


def describe_constraint(field: str, rules: dict[str, Any]) -> str:
    def rng(node: dict[str, Any] | None, unit: str = "") -> str:
        node = node or {}
        lo, hi = node.get("min"), node.get("max")
        if lo is None and hi is None:
            return "as filed"
        return f"{_fmt(lo)}–{_fmt(hi) if hi is not None else 'no limit'}{unit}"

    if field == "date_of_birth":
        return f"entry age {rng(rules.get('eligibility', {}).get('entry_age'), ' yrs')}"
    if field == "sum_assured":
        return f"SA {rng(rules.get('coverage', {}).get('sum_assured'))}"
    if field == "policy_term":
        return f"term {rng(rules.get('coverage', {}).get('policy_term'), ' yrs')}"
    if field == "premium_mode":
        return ", ".join(rules.get("coverage", {}).get("premium_payment_modes", []) or []) or "as filed"
    if field == "premium_payment_term":
        return ", ".join(rules.get("coverage", {}).get("premium_payment_term", {}).get("options", []) or []) or "as filed"
    if field == "annual_premium":
        return f"min ₹{_fmt(rules.get('premium', {}).get('min_annual_premium'))}"
    if field == "fund_option":
        return f"{len(rules.get('type_specific', {}).get('funds', []) or [])} funds"
    if field == "vesting_age":
        return f"vesting {rng(rules.get('type_specific', {}).get('vesting_age'), ' yrs')}"
    if field == "annuity_option":
        return f"{len(rules.get('type_specific', {}).get('annuity_options', []) or [])} annuity options"
    if field == "gender":
        return ", ".join(rules.get("eligibility", {}).get("genders", []) or [])
    if field == "product_type":
        return rules.get("product", {}).get("product_type", "")
    return ""


def _fmt(v: Any) -> str:
    if v is None:
        return "—"
    if isinstance(v, (int, float)):
        if v >= 10_000_000:
            return f"{v / 10_000_000:g} Cr"
        if v >= 100_000:
            return f"{v / 100_000:g} L"
        return f"{v:,.0f}" if isinstance(v, float) else str(v)
    return str(v)
