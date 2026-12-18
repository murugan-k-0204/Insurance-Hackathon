"""Consent-gated partner developer portals (PolicyBazaar, Bancassurance, D2C, Acko).

Each partner publishes its own OpenAPI 3.1 contract with its own field vocabulary. The Workbench
fetches these over HTTP only after a consent handshake, exactly as it would from a live partner."""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Header, HTTPException

router = APIRouter(prefix="/partner-sandbox", tags=["partner-sandbox"])

# (path, type, format, enum, required, description, example)
Fld = tuple[str, str, str | None, list[Any] | None, bool, str, Any]

PB_COMMON: list[Fld] = [
    ("insured.dateOfBirth", "string", "date", None, True, "Date of birth of the person to be insured", "1990-04-12"),
    ("insured.gender", "string", None, ["MALE", "FEMALE", "OTHER"], True, "Gender of the insured", "MALE"),
    ("insured.tobaccoUser", "boolean", None, None, True, "Whether the insured consumes tobacco or nicotine", False),
    ("insured.annualIncome", "number", None, None, False, "Annual income of the insured in INR", 1800000),
    ("planDetails.coverAmount", "number", None, None, False, "Life cover amount in INR", 10000000),
    ("planDetails.policyTermYears", "integer", None, None, True, "Policy term in years", 30),
    ("planDetails.payTermYears", "integer", None, None, False, "Premium paying term in years", 30),
    ("planDetails.paymentFrequency", "string", None, ["YEARLY", "HALF_YEARLY", "QUARTERLY", "MONTHLY"], True, "Premium payment frequency", "YEARLY"),
    ("planDetails.investmentAmount", "number", None, None, False, "Annual investment / premium amount for ULIP and pension plans", 120000),
    ("investment.fundStrategy", "string", None, None, False, "ULIP fund chosen by the customer", "Bluechip Equity Fund"),
    ("pension.vestingAge", "integer", None, None, False, "Age at which pension starts (vesting age)", 60),
    ("pension.annuityType", "string", None, None, False, "Annuity payout option chosen at vesting", "LIFE_ANNUITY"),
]
PB = {
    "title": "PolicyBazaar Partner Insurance API", "version": "2.4.0", "server": "https://partner-api.policybazaar.com",
    "quote": {
        "path": "/v2/life/quotes", "summary": "Fetch a premium quote for a life product",
        "request": [("productCategory", "string", None, ["TERM", "ULIP", "PENSION"], True, "Product category requested", "TERM"),
                    ("leadId", "string", None, None, True, "PolicyBazaar lead identifier", "PB-LD-77812"),
                    *PB_COMMON, ("insured.pincode", "string", None, None, False, "Residential pincode", "560034")],
        "response": [("quoteRefNo", "string", None, None, True, "Insurer quote reference number", "Q-12345"),
                     ("planCode", "string", None, None, True, "Insurer plan code", "122N153V02"),
                     ("premium.basePremium", "number", None, None, True, "Premium before taxes", 12500),
                     ("premium.gstAmount", "number", None, None, True, "GST on premium", 0),
                     ("premium.totalPremium", "number", None, None, True, "Total premium payable including taxes", 12500),
                     ("premium.paymentFrequency", "string", None, ["YEARLY", "HALF_YEARLY", "QUARTERLY", "MONTHLY"], True, "Premium payment frequency", "YEARLY"),
                     ("coverAmount", "number", None, None, False, "Life cover amount", 10000000),
                     ("policyTermYears", "integer", None, None, False, "Policy term in years", 30),
                     ("payTermYears", "integer", None, None, False, "Premium paying term", 30),
                     ("projections.maturityAt4", "number", None, None, False, "Projected maturity value at 4% assumed return", None),
                     ("projections.maturityAt8", "number", None, None, False, "Projected maturity value at 8% assumed return", None),
                     ("projections.annualPension", "number", None, None, False, "Projected annual pension at vesting", None),
                     ("validTill", "string", "date", None, False, "Quote validity date", "2026-12-31"),
                     ("quoteStatus", "string", None, None, True, "Quote status", "SUCCESS"),
                     ("remarks", "string", None, None, False, "Remarks", "")],
    },
    "new_business": {
        "path": "/v2/life/proposals", "summary": "Submit a proposal (new business) against a quote",
        "request": [("quoteRefNo", "string", None, None, True, "Quote reference returned by the quote API", "Q-12345"),
                    ("leadId", "string", None, None, True, "PolicyBazaar lead identifier", "PB-LD-77812"),
                    ("proposer.fullName", "string", None, None, True, "Proposer full name", "Ananya Rao"),
                    ("proposer.mobileNumber", "string", None, None, True, "Proposer mobile number", "9876543210"),
                    ("proposer.emailId", "string", "email", None, False, "Proposer email", "ananya@example.com"),
                    ("proposer.panNumber", "string", None, None, True, "PAN of proposer", "ABCPR1234K"),
                    ("nominee.name", "string", None, None, False, "Nominee name", "Vikram Rao"),
                    ("nominee.relation", "string", None, None, False, "Nominee relation", "SPOUSE"),
                    ("payment.transactionId", "string", None, None, True, "Payment gateway transaction id", "PAY-99812"),
                    ("payment.amountPaid", "number", None, None, True, "Amount paid by customer", 12500),
                    ("consentArtefactId", "string", None, None, True, "DPDP consent artefact id", "CNS-PB-1"),
                    ("ckycNumber", "string", None, None, False, "Central KYC number", "CKYC-50012345"),
                    *PB_COMMON],
        "response": [("applicationNo", "string", None, None, True, "Insurer application number", "APP-1"),
                     ("policyNo", "string", None, None, False, "Issued policy number", "POL-1"),
                     ("policyStatus", "string", None, None, True, "Policy status", "ISSUED"),
                     ("uwDecision", "string", None, None, True, "Underwriting decision", "STANDARD"),
                     ("premiumReceived", "number", None, None, False, "Premium received", 12500),
                     ("issuanceDate", "string", "date", None, False, "Policy issuance date", "2026-12-17"),
                     ("remarks", "string", None, None, False, "Remarks", "")],
    },
}

BA_COMMON: list[Fld] = [
    ("applicant_dob", "string", "date", None, True, "Applicant DOB in DD/MM/YYYY", "12/04/1990"),
    ("applicant_gender", "string", None, ["M", "F", "T"], True, "Applicant gender code", "M"),
    ("smoker_flag", "string", None, ["Y", "N"], True, "Smoker flag", "N"),
    ("gross_annual_income", "number", None, None, False, "Gross annual income", 1800000),
    ("sum_insured", "number", None, None, False, "Sum insured", 10000000),
    ("policy_tenure", "integer", None, None, True, "Policy tenure in years", 30),
    ("prem_pay_term", "integer", None, None, False, "Premium paying term in years", 30),
    ("premium_mode", "string", None, ["A", "H", "Q", "M"], True, "Premium mode A=Annual H=Half-yearly Q=Quarterly M=Monthly", "A"),
    ("premium_amt", "number", None, None, False, "Annual premium amount", 120000),
    ("fund_code", "string", None, None, False, "ULIP fund code / name", "Bluechip Equity Fund"),
    ("retirement_age", "integer", None, None, False, "Retirement / vesting age", 60),
    ("annuity_plan", "string", None, None, False, "Annuity plan option", "LIFE_ANNUITY"),
]
BA = {
    "title": "Bancassurance CBS Insurance Gateway", "version": "1.9.3", "server": "https://cbs-bancagw.partnerbank.co.in",
    "quote": {
        "path": "/ins/life/quote", "summary": "Quote generation from branch / net-banking",
        "request": [("prod_cd", "string", None, ["T", "U", "P"], True, "Product code T=Term U=ULIP P=Pension", "T"),
                    ("branch_ref_no", "string", None, None, True, "Branch reference number", "BR-0042-7781"),
                    *BA_COMMON,
                    ("branch_code", "string", None, None, False, "Branch code", "0042"),
                    ("customer_cif", "string", None, None, False, "Bank customer CIF", "CIF88123")],
        "response": [("quote_ref", "string", None, None, True, "Quote reference", "Q-1"),
                     ("plan_cd", "string", None, None, True, "Plan code", "122N153V02"),
                     ("base_prem", "number", None, None, True, "Base premium", 12500),
                     ("gst_amt", "number", None, None, True, "GST amount", 0),
                     ("total_prem", "number", None, None, True, "Total premium", 12500),
                     ("prem_mode", "string", None, ["A", "H", "Q", "M"], True, "Premium mode", "A"),
                     ("sum_insured", "number", None, None, False, "Sum insured", 10000000),
                     ("policy_tenure", "integer", None, None, False, "Policy tenure", 30),
                     ("prem_pay_term", "integer", None, None, False, "Premium paying term", 30),
                     ("maturity_val_4", "number", None, None, False, "Maturity value at 4% return", None),
                     ("maturity_val_8", "number", None, None, False, "Maturity value at 8% return", None),
                     ("annual_annuity", "number", None, None, False, "Annual annuity amount", None),
                     ("quote_validity", "string", "date", None, False, "Quote validity date DD/MM/YYYY", "31/12/2026"),
                     ("resp_code", "string", None, None, True, "Response code 00=success", "00"),
                     ("resp_msg", "string", None, None, False, "Response message", "SUCCESS")],
    },
    "new_business": {
        "path": "/ins/life/proposal", "summary": "Proposal submission with account debit",
        "request": [("quote_ref", "string", None, None, True, "Quote reference", "Q-1"),
                    ("branch_ref_no", "string", None, None, True, "Branch reference number", "BR-0042-7781"),
                    ("applicant_name", "string", None, None, True, "Applicant name", "Ananya Rao"),
                    ("mobile_no", "string", None, None, True, "Mobile number", "9876543210"),
                    ("email_id", "string", None, None, False, "Email id", "ananya@example.com"),
                    ("pan_no", "string", None, None, True, "PAN number", "ABCPR1234K"),
                    ("nominee_nm", "string", None, None, False, "Nominee name", "Vikram Rao"),
                    ("nominee_rel", "string", None, None, False, "Nominee relationship", "SPOUSE"),
                    ("debit_txn_ref", "string", None, None, True, "Account debit transaction reference", "DBT-7781"),
                    ("debit_amount", "number", None, None, True, "Debited amount", 12500),
                    ("consent_ref", "string", None, None, True, "Customer consent reference", "CNS-BA-1"),
                    ("ckyc_no", "string", None, None, False, "CKYC number", "CKYC-50012345"),
                    ("account_no", "string", None, None, False, "Debit account number", "XXXX1234"),
                    *BA_COMMON],
        "response": [("proposal_no", "string", None, None, True, "Proposal number", "PRP-1"),
                     ("policy_no", "string", None, None, False, "Policy number", "POL-1"),
                     ("policy_status", "string", None, None, True, "Policy status", "ISSUED"),
                     ("uw_decision", "string", None, None, True, "Underwriting decision", "STANDARD"),
                     ("prem_collected", "number", None, None, False, "Premium collected", 12500),
                     ("issue_dt", "string", "date", None, False, "Issue date DD/MM/YYYY", "17/12/2026"),
                     ("resp_msg", "string", None, None, False, "Response message", "SUCCESS")],
    },
}

D2C_COMMON: list[Fld] = [
    ("customer.dob", "string", "date", None, True, "Customer date of birth", "1990-04-12"),
    ("customer.gender", "string", None, ["male", "female", "other"], True, "Customer gender", "male"),
    ("customer.smoker", "boolean", None, None, True, "Customer smokes or chews tobacco", False),
    ("customer.annual_income", "number", None, None, False, "Customer annual income", 1800000),
    ("cover.sum_assured", "number", None, None, False, "Sum assured", 10000000),
    ("cover.policy_term", "integer", None, None, True, "Policy term years", 30),
    ("cover.premium_payment_term", "integer", None, None, False, "Premium payment term years", 30),
    ("cover.premium_frequency", "string", None, ["annual", "half_yearly", "quarterly", "monthly"], True, "Premium frequency", "annual"),
    ("cover.annual_premium", "number", None, None, False, "Annual premium for investment and pension plans", 120000),
    ("investment.fund", "string", None, None, False, "Selected ULIP fund", "Bluechip Equity Fund"),
    ("retirement.vesting_age", "integer", None, None, False, "Vesting age", 60),
    ("retirement.annuity_option", "string", None, None, False, "Annuity option", "LIFE_ANNUITY"),
]
D2C = {
    "title": "ClauseCraft Direct Digital API", "version": "3.0.0", "server": "https://api.direct.clausecraft.in",
    "quote": {
        "path": "/v3/quote", "summary": "Website / app quote",
        "request": [("product", "string", None, ["TERM", "ULIP", "RETIREMENT"], True, "Product", "TERM"),
                    ("request_id", "string", None, None, True, "Client request id", "WEB-REQ-1"),
                    *D2C_COMMON, ("utm.source", "string", None, None, False, "Marketing source", "google")],
        "response": [("quote_id", "string", None, None, True, "Quote id", "Q-1"),
                     ("plan_code", "string", None, None, True, "Plan code", "122N153V02"),
                     ("premium.base", "number", None, None, True, "Base premium", 12500),
                     ("premium.gst", "number", None, None, True, "GST", 0),
                     ("premium.total", "number", None, None, True, "Total premium", 12500),
                     ("premium.frequency", "string", None, ["annual", "half_yearly", "quarterly", "monthly"], True, "Premium frequency", "annual"),
                     ("cover.sum_assured", "number", None, None, False, "Sum assured", 10000000),
                     ("cover.policy_term", "integer", None, None, False, "Policy term", 30),
                     ("cover.premium_payment_term", "integer", None, None, False, "Premium payment term", 30),
                     ("illustration.maturity_4pct", "number", None, None, False, "Maturity at 4%", None),
                     ("illustration.maturity_8pct", "number", None, None, False, "Maturity at 8%", None),
                     ("illustration.annual_pension", "number", None, None, False, "Annual pension", None),
                     ("valid_until", "string", "date", None, False, "Valid until", "2026-12-31"),
                     ("status", "string", None, None, True, "Status", "SUCCESS"),
                     ("message", "string", None, None, False, "Message", "")],
    },
    "new_business": {
        "path": "/v3/policies", "summary": "Buy policy",
        "request": [("quote_id", "string", None, None, True, "Quote id", "Q-1"),
                    ("request_id", "string", None, None, True, "Client request id", "WEB-REQ-1"),
                    ("customer.full_name", "string", None, None, True, "Full name", "Ananya Rao"),
                    ("customer.mobile", "string", None, None, True, "Mobile", "9876543210"),
                    ("customer.email", "string", "email", None, False, "Email", "ananya@example.com"),
                    ("customer.pan", "string", None, None, True, "PAN", "ABCPR1234K"),
                    ("nominee.name", "string", None, None, False, "Nominee name", "Vikram Rao"),
                    ("nominee.relationship", "string", None, None, False, "Nominee relationship", "SPOUSE"),
                    ("payment.reference", "string", None, None, True, "Payment reference", "PAY-1"),
                    ("payment.amount", "number", None, None, True, "Payment amount", 12500),
                    ("consent.id", "string", None, None, True, "Consent id", "CNS-D2C-1"),
                    ("kyc.reference", "string", None, None, False, "KYC reference", "CKYC-50012345"),
                    *D2C_COMMON],
        "response": [("proposal_number", "string", None, None, True, "Proposal number", "PRP-1"),
                     ("policy_number", "string", None, None, False, "Policy number", "POL-1"),
                     ("status", "string", None, None, True, "Policy status", "ISSUED"),
                     ("underwriting.decision", "string", None, None, True, "Underwriting decision", "STANDARD"),
                     ("premium_paid", "number", None, None, False, "Premium paid", 12500),
                     ("issue_date", "string", "date", None, False, "Issue date", "2026-12-17"),
                     ("message", "string", None, None, False, "Message", "")],
    },
}

ACKO_COMMON: list[Fld] = [
    ("member.birthDate", "string", "date", None, True, "Member birth date", "1990-04-12"),
    ("member.sex", "string", None, ["M", "F", "X"], True, "Member sex", "M"),
    ("member.usesTobacco", "boolean", None, None, True, "Member uses tobacco", False),
    ("member.yearlyEarnings", "number", None, None, False, "Member yearly earnings", 1800000),
    ("protection.amount", "number", None, None, False, "Protection (life cover) amount", 10000000),
    ("protection.durationYears", "integer", None, None, True, "Protection duration in years", 30),
    ("protection.payingYears", "integer", None, None, False, "Number of paying years", 30),
    ("billingCycle", "string", None, ["ANNUAL", "SEMI_ANNUAL", "QUARTERLY", "MONTHLY"], True, "Billing cycle", "ANNUAL"),
    ("contribution.annualAmount", "number", None, None, False, "Annual contribution for investment or pension", 120000),
    ("contribution.fundChoice", "string", None, None, False, "Fund choice for unit-linked plans", "Bluechip Equity Fund"),
    ("retirement.pensionStartAge", "integer", None, None, False, "Pension start age", 60),
    ("retirement.payoutType", "string", None, None, False, "Pension payout type", "LIFE_ANNUITY"),
]
ACKO = {
    "title": "Acko Life Partner Platform API", "version": "1.2.0", "server": "https://partners.acko.com/life",
    "quote": {
        "path": "/offers", "summary": "Create a priced offer",
        "request": [("planType", "string", None, ["TERM_LIFE", "ULIP", "PENSION"], True, "Plan type", "TERM_LIFE"),
                    ("clientRequestId", "string", None, None, True, "Client request id", "ACK-REQ-1"),
                    *ACKO_COMMON, ("device.platform", "string", None, None, False, "Device platform", "android")],
        "response": [("offerId", "string", None, None, True, "Offer id", "OF-1"),
                     ("productCode", "string", None, None, True, "Insurer product code", "122N153V02"),
                     ("pricing.netPremium", "number", None, None, True, "Net premium before tax", 12500),
                     ("pricing.taxAmount", "number", None, None, True, "Tax amount", 0),
                     ("pricing.grossPremium", "number", None, None, True, "Gross premium including tax", 12500),
                     ("billingCycle", "string", None, ["ANNUAL", "SEMI_ANNUAL", "QUARTERLY", "MONTHLY"], True, "Billing cycle", "ANNUAL"),
                     ("protection.amount", "number", None, None, False, "Protection amount", 10000000),
                     ("protection.durationYears", "integer", None, None, False, "Duration years", 30),
                     ("protection.payingYears", "integer", None, None, False, "Paying years", 30),
                     ("benefitProjection.lowReturn", "number", None, None, False, "Projected maturity value at 4% assumed return", None),
                     ("benefitProjection.highReturn", "number", None, None, False, "Projected maturity value at 8% assumed return", None),
                     ("benefitProjection.yearlyPension", "number", None, None, False, "Projected yearly pension", None),
                     ("offerExpiresAt", "string", "date", None, False, "Offer expiry", "2026-12-31"),
                     ("state", "string", None, None, True, "Offer state", "PRICED"),
                     ("note", "string", None, None, False, "Note", "")],
    },
    "new_business": {
        "path": "/applications", "summary": "Convert offer to application",
        "request": [("offerId", "string", None, None, True, "Offer id", "OF-1"),
                    ("clientRequestId", "string", None, None, True, "Client request id", "ACK-REQ-1"),
                    ("holder.name", "string", None, None, True, "Policy holder name", "Ananya Rao"),
                    ("holder.phone", "string", None, None, True, "Holder phone", "9876543210"),
                    ("holder.email", "string", "email", None, False, "Holder email", "ananya@example.com"),
                    ("holder.taxId", "string", None, None, True, "Holder PAN tax id", "ABCPR1234K"),
                    ("beneficiary.name", "string", None, None, False, "Beneficiary name", "Vikram Rao"),
                    ("beneficiary.relationship", "string", None, None, False, "Beneficiary relationship", "SPOUSE"),
                    ("paymentRef", "string", None, None, True, "Payment reference", "PAY-1"),
                    ("paidAmount", "number", None, None, True, "Paid amount", 12500),
                    ("consentToken", "string", None, None, True, "Consent token", "CNS-ACK-1"),
                    ("kycId", "string", None, None, False, "KYC id", "CKYC-50012345"),
                    *ACKO_COMMON],
        "response": [("applicationId", "string", None, None, True, "Application id", "APP-1"),
                     ("policyId", "string", None, None, False, "Policy id", "POL-1"),
                     ("policyState", "string", None, None, True, "Policy state", "ISSUED"),
                     ("riskDecision", "string", None, None, True, "Risk decision", "STANDARD"),
                     ("amountCollected", "number", None, None, False, "Amount collected", 12500),
                     ("effectiveDate", "string", "date", None, False, "Effective date", "2026-12-17"),
                     ("note", "string", None, None, False, "Note", "")],
    },
}

PARTNERS: dict[str, dict[str, Any]] = {"policybazaar": PB, "bancassurance": BA, "d2c": D2C, "acko": ACKO}
PARTNER_NAMES = {"policybazaar": "PolicyBazaar", "bancassurance": "Bancassurance", "d2c": "D2C", "acko": "Acko"}

_TOKENS: dict[str, dict[str, Any]] = {}


def _schema_from_fields(fields: list[Fld]) -> dict[str, Any]:
    root: dict[str, Any] = {"type": "object", "properties": {}, "required": []}
    for path, typ, fmt, enum, required, desc, example in fields:
        parts = path.split(".")
        node = root
        for p in parts[:-1]:
            child = node["properties"].setdefault(p, {"type": "object", "properties": {}, "required": []})
            if required and p not in node["required"]:
                node["required"].append(p)
            node = child
        leaf: dict[str, Any] = {"type": typ, "description": desc}
        if fmt:
            leaf["format"] = fmt
        if enum:
            leaf["enum"] = enum
        if example is not None:
            leaf["example"] = example
        if "DD/MM/YYYY" in desc:
            leaf["x-date-format"] = "DD/MM/YYYY"
        node["properties"][parts[-1]] = leaf
        if required:
            node["required"].append(parts[-1])
    return root


def _example(fields: list[Fld]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for path, _t, _f, _e, _r, _d, example in fields:
        if example is None:
            continue
        node = out
        parts = path.split(".")
        for p in parts[:-1]:
            node = node.setdefault(p, {})
        node[parts[-1]] = example
    return out


def build_openapi(code: str) -> dict[str, Any]:
    p = PARTNERS[code]
    paths: dict[str, Any] = {}
    schemas: dict[str, Any] = {}
    for op in ("quote", "new_business"):
        o = p[op]
        pref = "Quote" if op == "quote" else "Proposal"
        schemas[f"{pref}Request"] = _schema_from_fields(o["request"])
        schemas[f"{pref}Response"] = _schema_from_fields(o["response"])
        paths[o["path"]] = {
            "post": {
                "operationId": f"{code}_{op}",
                "summary": o["summary"],
                "x-clausecraft-operation": op,
                "requestBody": {"required": True, "content": {"application/json": {
                    "schema": {"$ref": f"#/components/schemas/{pref}Request"}, "example": _example(o["request"])}}},
                "responses": {"200": {"description": "OK", "content": {"application/json": {
                    "schema": {"$ref": f"#/components/schemas/{pref}Response"}, "example": _example(o["response"])}}}},
            }
        }
    return {
        "openapi": "3.1.0",
        "info": {"title": p["title"], "version": p["version"], "x-partner": PARTNER_NAMES[code]},
        "servers": [{"url": p["server"]}],
        "paths": paths,
        "components": {"schemas": schemas, "securitySchemes": {"consent": {"type": "apiKey", "in": "header", "name": "X-Consent-Token"}}},
        "security": [{"consent": []}],
    }


@router.post("/{code}/consent")
async def grant_consent(code: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    if code not in PARTNERS:
        raise HTTPException(404, "Unknown partner")
    token = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    rec = {
        "granted": True,
        "consent_id": f"CNS-{code[:3].upper()}-{hashlib.sha1(token.encode()).hexdigest()[:8].upper()}",
        "token": token,
        "token_hint": f"…{token[-4:]}",
        "scopes": ["openapi:read", "quote:invoke", "new_business:invoke"],
        "granted_at": now.isoformat(),
        "expires_at": (now + timedelta(days=90)).isoformat(),
        "partner": PARTNER_NAMES[code],
        "requested_by": (payload or {}).get("requested_by", "ClauseCraft Adapter Workbench"),
    }
    _TOKENS[token] = {"code": code, **rec}
    return rec


@router.get("/{code}/openapi.json")
async def partner_openapi(code: str, x_consent_token: str | None = Header(default=None)) -> dict[str, Any]:
    if code not in PARTNERS:
        raise HTTPException(404, "Unknown partner")
    rec = _TOKENS.get(x_consent_token or "")
    if not rec or rec["code"] != code:
        raise HTTPException(403, "Partner consent required: call /consent and send X-Consent-Token")
    return build_openapi(code)
