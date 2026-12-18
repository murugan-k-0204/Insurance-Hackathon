"""Specs Creator Agent — PyMuPDF extraction of a product brochure / filing into the canonical
ClauseCraft product-rule JSON (common across TERM, ULIP and RETIREMENT)."""
from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import sys
import time
from typing import Any

from app.channel_adapter import llm
from app.channel_adapter.integrity import rules_hash, sha256

if sys.platform == "win32":  # VC++ runtime ships inside the venv (msvc-runtime wheel)
    for _p in {sys.prefix, os.path.join(sys.prefix, "Scripts")}:
        try:
            os.add_dll_directory(_p)
        except (FileNotFoundError, OSError):
            pass

import pymupdf  # noqa: E402

SCHEMA_VERSION = "clausecraft.product-rule/1.0"
GUIDELINE_PACK = "IRDAI-PPHI-2024 · GST 16/2025-CTR"

GUIDELINES: dict[str, Any] = {
    "eligibility.genders": ["M", "F", "T"],
    "premium.gst_rate_pct": 0.0,
    "regulatory.free_look_days": 30,
    "regulatory.grace_period_days": 30,
    "regulatory.suicide_exclusion_months": 12,
    "coverage.premium_payment_modes": ["ANNUAL", "HALF_YEARLY", "QUARTERLY", "MONTHLY"],
}
GUIDELINES_BY_TYPE: dict[str, dict[str, Any]] = {
    "TERM": {"type_specific.death_benefit_options": ["LUMP_SUM"]},
    "ULIP": {"type_specific.fmc_max_pct": 1.35, "type_specific.lock_in_years": 5,
             "type_specific.funds": ["Equity Growth Fund", "Balanced Fund", "Bond Fund"]},
    "RETIREMENT": {"type_specific.commutation_max_pct": 60, "type_specific.vesting_age": {"min": 45, "max": 75},
                   "type_specific.annuity_options": ["LIFE_ANNUITY", "LIFE_ANNUITY_WITH_ROP", "JOINT_LIFE_LAST_SURVIVOR"]},
}

# Paths counted for completeness per product type
TRACKED_COMMON = [
    "product.product_name", "product.uin", "product.insurer",
    "eligibility.entry_age.min", "eligibility.entry_age.max", "eligibility.maturity_age.max", "eligibility.genders",
    "coverage.sum_assured.min", "coverage.sum_assured.max", "coverage.policy_term.min", "coverage.policy_term.max",
    "coverage.premium_payment_term.options", "coverage.premium_payment_modes",
    "premium.min_annual_premium", "premium.gst_rate_pct",
    "benefits.death_benefit", "regulatory.free_look_days", "regulatory.grace_period_days", "regulatory.suicide_exclusion_months",
]
TRACKED_TYPE = {
    "TERM": ["type_specific.death_benefit_options", "benefits.riders"],
    "ULIP": ["type_specific.funds", "type_specific.fmc_max_pct", "type_specific.lock_in_years", "benefits.maturity_benefit"],
    "RETIREMENT": ["type_specific.vesting_age", "type_specific.annuity_options", "type_specific.commutation_max_pct", "benefits.maturity_benefit"],
}


def empty_spec(product_type: str) -> dict[str, Any]:
    ts: dict[str, Any]
    if product_type == "ULIP":
        ts = {"funds": None, "fmc_max_pct": None, "lock_in_years": None, "charges": {}}
    elif product_type == "RETIREMENT":
        ts = {"vesting_age": None, "annuity_options": None, "commutation_max_pct": None}
    else:
        ts = {"death_benefit_options": None}
    return {
        "schema_version": SCHEMA_VERSION,
        "spec_id": None,
        "product": {"product_type": product_type, "product_name": None, "uin": None, "insurer": None},
        "eligibility": {"entry_age": {"min": None, "max": None}, "maturity_age": {"min": None, "max": None}, "genders": None},
        "coverage": {
            "sum_assured": {"min": None, "max": None},
            "policy_term": {"min": None, "max": None, "options": []},
            "premium_payment_term": {"options": None, "regular_pay": None},
            "premium_payment_modes": None,
        },
        "premium": {"min_annual_premium": None, "max_annual_premium": None, "gst_rate_pct": None},
        "benefits": {"death_benefit": None, "maturity_benefit": None, "riders": None},
        "type_specific": ts,
        "regulatory": {"free_look_days": None, "grace_period_days": None, "suicide_exclusion_months": None},
        "provenance": {},
        "integrity": {},
    }


def get_path(obj: dict[str, Any], path: str) -> Any:
    node: Any = obj
    for p in path.split("."):
        if not isinstance(node, dict):
            return None
        node = node.get(p)
    return node


def set_path(obj: dict[str, Any], path: str, value: Any) -> None:
    parts = path.split(".")
    node = obj
    for p in parts[:-1]:
        node = node.setdefault(p, {})
    node[parts[-1]] = value


def _is_empty(v: Any) -> bool:
    return v is None or v == [] or v == ""


# ----------------------------- parsing helpers -----------------------------

AMOUNT_RE = re.compile(
    r"(no\s*limit|unlimited)|(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(crores?|cr\b|lakhs?|lacs?|l\b|k\b)?",
    re.I,
)


def parse_amount(text: str, require_unit: bool = False) -> tuple[float | None, bool]:
    """Returns (amount, no_limit). Skips multipliers like '10x'."""
    for m in AMOUNT_RE.finditer(text):
        if m.group(1):
            return None, True
        raw = m.group(2)
        if not raw:
            continue
        after = text[m.end(): m.end() + 2].lower()
        if after.startswith("x") or after.startswith("%"):
            continue
        has_currency = bool(re.match(r"\s*(rs|inr|₹)", m.group(0), re.I))
        unit = (m.group(3) or "").lower()
        try:
            val = float(raw.replace(",", ""))
        except ValueError:
            continue
        if unit.startswith("cr"):
            val *= 10_000_000
        elif unit.startswith(("lakh", "lac")) or unit == "l":
            val *= 100_000
        elif unit == "k":
            val *= 1000
        if require_unit and not (unit or has_currency or val >= 10_000):
            continue
        if val < 500 and not unit:
            continue
        return val, False
    return None, False


def parse_ages(text: str, limit: int = 2) -> list[int]:
    out: list[int] = []
    for m in re.finditer(r"(\d{1,3})\s*(?:years?|yrs?)?", text, re.I):
        nxt = text[m.end(): m.end() + 6].lower()
        if "day" in nxt or "%" in nxt or "month" in nxt:
            continue
        v = int(m.group(1))
        if 0 < v <= 100:
            out.append(v)
        if len(out) >= limit:
            break
    return out


def _window(full: str, pattern: str, size: int = 220) -> tuple[str, int] | None:
    m = re.search(pattern, full, re.I)
    if not m:
        return None
    return full[m.end(): m.end() + size], m.start()


class Extractor:
    def __init__(self, pages: list[str]):
        self.pages = pages
        self.full = "\n".join(pages)
        self.offsets: list[int] = []
        pos = 0
        for p in pages:
            self.offsets.append(pos)
            pos += len(p) + 1
        self.evidence: list[dict[str, Any]] = []

    def page_of(self, offset: int) -> int:
        page = 1
        for i, o in enumerate(self.offsets):
            if offset >= o:
                page = i + 1
        return page

    def snippet(self, offset: int) -> str:
        s = self.full[max(0, offset): offset + 140]
        return re.sub(r"\s+", " ", s).strip()

    def record(self, spec: dict[str, Any], path: str, value: Any, offset: int | None) -> None:
        if _is_empty(value):
            return
        set_path(spec, path, value)
        self.evidence.append({
            "path": path, "value": value, "page": self.page_of(offset) if offset is not None else None,
            "snippet": self.snippet(offset) if offset is not None else "", "source": "pdf",
        })

    def find(self, pattern: str, size: int = 220) -> tuple[str, int] | None:
        return _window(self.full, pattern, size)


def extract_rules(pages: list[str], product_type: str, file_name: str, metadata: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    spec = empty_spec(product_type)
    ex = Extractor(pages)
    full = ex.full

    # --- identity
    m = re.search(r"product\s*name\s*[:\-]\s*([^\n|]{4,120})", full, re.I)
    if m:
        ex.record(spec, "product.product_name", m.group(1).strip(" —-"), m.start())
    else:
        title = (metadata.get("title") or "").strip()
        bad_title = re.search(r"powerpoint|\.cdr|\.indd|untitled|microsoft|brochure_|^slide", title, re.I)
        cand = title if 4 < len(title) < 120 and not bad_title else None
        if not cand:
            for i, line in enumerate(full.splitlines()[:40]):
                if re.search(r"\b(plan|ulip|pension|term|retirement)\b", line, re.I) and 6 < len(line.strip()) < 90:
                    cand = line.strip()
                    break
        if cand:
            ex.record(spec, "product.product_name", cand, full.find(cand) if cand in full else 0)
    m = re.search(r"\b(1\d{2}[NLGB]\d{3}V\d{2})\b", full)
    if m:
        ex.record(spec, "product.uin", m.group(1), m.start())
    m = re.search(r"insurer\s*[:\-]\s*([^\n|]{0,40}(?:life|insurance|assurance)[^\n|]{0,50})", full, re.I) or re.search(
        r"([A-Z][A-Za-z&\.\- ]{3,60}Life Insurance (?:Company|Co\.)?[A-Za-z\.\- ]{0,20}(?:Limited|Ltd\.?))", full)
    if m:
        ex.record(spec, "product.insurer", m.group(1).strip(), m.start())

    # --- eligibility
    w = ex.find(r"(entry\s*age(?:\s*corridor)?|age\s*at\s*entry)", 160)
    if w:
        ages = parse_ages(w[0])
        if len(ages) >= 2 and ages[0] < ages[1]:
            ex.record(spec, "eligibility.entry_age.min", ages[0], w[1])
            ex.record(spec, "eligibility.entry_age.max", ages[1], w[1])
    if get_path(spec, "eligibility.entry_age.min") is None:
        for path, pat in (("eligibility.entry_age.min", r"minimum\s*(?:entry\s*)?age(?:\s*at\s*entry)?"), ("eligibility.entry_age.max", r"maximum\s*(?:entry\s*)?age(?:\s*at\s*entry)?")):
            w = ex.find(pat, 80)
            if w and (a := parse_ages(w[0], 1)):
                ex.record(spec, path, a[0], w[1])
    w = ex.find(r"maximum\s*maturity\s*age|maturity\s*age", 100)
    if w and (a := parse_ages(w[0], 1)):
        ex.record(spec, "eligibility.maturity_age.max", a[0], w[1])

    # --- sum assured
    w = ex.find(r"sum\s*assured\s*range[^:\n]*[:\-]?", 140)
    if w:
        parts = re.split(r"\bto\b|–|-(?=\s*rs)", w[0], maxsplit=1, flags=re.I)
        lo, _ = parse_amount(parts[0], True)
        hi, nolim = parse_amount(parts[1], True) if len(parts) > 1 else (None, False)
        if lo:
            ex.record(spec, "coverage.sum_assured.min", lo, w[1])
        if hi:
            ex.record(spec, "coverage.sum_assured.max", hi, w[1])
    if get_path(spec, "coverage.sum_assured.min") is None:
        w = ex.find(r"minimum\s*(?:basic\s*)?sum\s*assured(?:\s*\(rs\.?\))?", 120)
        if w:
            lo, _ = parse_amount(w[0], True)
            if lo:
                ex.record(spec, "coverage.sum_assured.min", lo, w[1])
    if get_path(spec, "coverage.sum_assured.max") is None:
        w = ex.find(r"maximum\s*(?:basic\s*)?sum\s*assured(?:\s*\(rs\.?\))?", 120)
        if w:
            hi, nolim = parse_amount(w[0], True)
            if hi:
                ex.record(spec, "coverage.sum_assured.max", hi, w[1])
            elif nolim:
                ex.evidence.append({"path": "coverage.sum_assured.max", "value": "No limit (BAUP)", "page": ex.page_of(w[1]), "snippet": ex.snippet(w[1]), "source": "pdf"})

    # --- policy term
    w = ex.find(r"(allowed\s*)?policy\s*terms?\s*\(years\)\s*[:\-]?", 120)
    if w:
        opts = [int(x) for x in re.findall(r"\b(\d{1,2})\b", w[0].split("\n")[0])]
        opts = [o for o in opts if 1 <= o <= 85]
        if opts:
            ex.record(spec, "coverage.policy_term.options", opts, w[1])
            ex.record(spec, "coverage.policy_term.min", min(opts), w[1])
            ex.record(spec, "coverage.policy_term.max", max(opts), w[1])
    if get_path(spec, "coverage.policy_term.min") is None:
        w = ex.find(r"minimum\s*policy\s*term", 60)
        if w and (a := parse_ages(w[0], 1)):
            ex.record(spec, "coverage.policy_term.min", a[0], w[1])
        w = ex.find(r"maximum\s*policy\s*term", 60)
        if w and (a := parse_ages(w[0], 1)):
            ex.record(spec, "coverage.policy_term.max", a[0], w[1])
        if get_path(spec, "coverage.policy_term.min") is None:
            w = ex.find(r"policy\s*term", 120)
            if w:
                mm = re.search(r"(\d{1,2})\s*(?:years?)?\s*(?:to|-|–)\s*(\d{1,2})\s*years", w[0], re.I)
                if mm and int(mm.group(1)) < int(mm.group(2)):
                    ex.record(spec, "coverage.policy_term.min", int(mm.group(1)), w[1])
                    ex.record(spec, "coverage.policy_term.max", int(mm.group(2)), w[1])

    # --- premium payment term
    w = ex.find(r"premium\s*pay(?:ing|ment)\s*terms?(?:\s*\((?:years|ppt)\))?\s*[:\-]?", 160)
    if w:
        line = w[0].split("\n")[0] or w[0][:80]
        opts = sorted({int(x) for x in re.findall(r"\b(\d{1,2})\b", line) if 1 <= int(x) <= 60})
        if opts:
            ex.record(spec, "coverage.premium_payment_term.options", [str(o) for o in opts], w[1])
        if re.search(r"same\s*as\s*(the\s*)?policy\s*term|regular", w[0][:120], re.I):
            ex.record(spec, "coverage.premium_payment_term.regular_pay", True, w[1])
            if not opts:
                ex.record(spec, "coverage.premium_payment_term.options", ["REGULAR"], w[1])
        if re.search(r"single", w[0][:120], re.I):
            cur = get_path(spec, "coverage.premium_payment_term.options") or []
            set_path(spec, "coverage.premium_payment_term.options", list(dict.fromkeys([*cur, "SINGLE"])))

    # --- premium modes
    w = ex.find(r"premium\s*(?:payment\s*)?(?:mode|frequency)s?", 120)
    if w:
        seg = w[0].lower()
        modes = []
        if re.search(r"annual|yearly", re.sub(r"half[\s-]*yearly|semi[\s-]*annual", "", seg)):
            modes.append("ANNUAL")
        if re.search(r"half[\s-]*yearly|semi[\s-]*annual", seg):
            modes.append("HALF_YEARLY")
        if "quarterly" in seg:
            modes.append("QUARTERLY")
        if "monthly" in seg:
            modes.append("MONTHLY")
        if "single" in seg:
            modes.append("SINGLE")
        if modes:
            ex.record(spec, "coverage.premium_payment_modes", modes, w[1])

    # --- premium limits
    w = ex.find(r"minimum\s*(?:annuali[sz]ed\s*|annual\s*|installment\s*)?premium", 120)
    if w:
        v, _ = parse_amount(w[0], True)
        if v:
            ex.record(spec, "premium.min_annual_premium", v, w[1])
    w = ex.find(r"maximum\s*(?:annuali[sz]ed\s*|annual\s*)?premium", 120)
    if w:
        v, _ = parse_amount(w[0], True)
        if v:
            ex.record(spec, "premium.max_annual_premium", v, w[1])
    m = re.search(r"(\d{1,2}(?:\.\d+)?)\s*%\s*gst|gst[^.\n%]{0,25}?(\d{1,2}(?:\.\d+)?)\s*%", full, re.I)
    if m and float(m.group(1) or m.group(2)) in (0.0, 4.5, 2.25, 18.0):
        ex.record(spec, "premium.gst_rate_pct", float(m.group(1) or m.group(2)), m.start())

    # --- regulatory
    for path, pat, unit in (
        ("regulatory.free_look_days", r"free[\s-]*look", "day"),
        ("regulatory.grace_period_days", r"grace\s*period", "day"),
        ("regulatory.suicide_exclusion_months", r"suicide", "month"),
    ):
        w = ex.find(pat, 160)
        if w:
            vals = [int(x) for x in re.findall(rf"(\d{{1,3}})\s*{unit}", w[0], re.I) if 0 < int(x) <= 60]
            if vals:
                ex.record(spec, path, max(vals), w[1])

    # --- benefits
    m = re.search(r"(death\s*benefit[^\n]{0,200})", full, re.I) or re.search(r"(100%\s*sum\s*assured[^\n]{0,160})", full, re.I)
    if m:
        ex.record(spec, "benefits.death_benefit", re.sub(r"\s+", " ", m.group(1)).strip()[:180], m.start())
    m = re.search(r"(maturity\s*benefit[^\n]{0,200})", full, re.I)
    if m:
        ex.record(spec, "benefits.maturity_benefit", re.sub(r"\s+", " ", m.group(1)).strip()[:180], m.start())
    riders = sorted({r.strip() for r in re.findall(r"([A-Z][A-Za-z ]{3,40}Rider)", full)})
    if riders:
        ex.record(spec, "benefits.riders", riders[:8], full.find(riders[0]))

    # --- type specific
    if product_type == "TERM":
        opts = []
        for key, label in ((r"lump\s*sum", "LUMP_SUM"), (r"family\s*income|monthly\s*income|income\s*payout", "LUMP_SUM_PLUS_INCOME"),
                           (r"increasing\s*cover|increasing\s*sum", "INCREASING_COVER"), (r"return\s*of\s*premium|rop\b", "RETURN_OF_PREMIUM"),
                           (r"terminal\s*illness|accelerat", "ACCELERATED_TERMINAL_ILLNESS")):
            mm = re.search(key, full, re.I)
            if mm:
                opts.append((label, mm.start()))
        if opts:
            ex.record(spec, "type_specific.death_benefit_options", [o[0] for o in opts], opts[0][1])
    elif product_type == "ULIP":
        funds = []
        for mm in re.finditer(r"([A-Z][A-Za-z&\-\. ]{2,50}?\bFunds?)\b", full):
            raw_name = re.sub(r"\s+", " ", mm.group(1)).strip()
            raw_name = re.sub(r"^(for|and|the|to)\s+", "", raw_name, flags=re.I)
            pieces = [raw_name]
            if "&" in raw_name and raw_name.endswith("Funds"):
                pieces = [p.strip() + " Fund" for p in raw_name[:-5].split("&")]
            for name in pieces:
                name = re.sub(r"Funds$", "Fund", name)
                if "discontinu" in name.lower() or len(name.split()) > 6 or len(name.split()) < 2:
                    continue
                funds.append((name, mm.start()))
        names = list(dict.fromkeys(f[0] for f in funds))
        if names:
            ex.record(spec, "type_specific.funds", names[:8], funds[0][1])
        mm = re.search(r"(?:fmc|fund\s*management\s*charge)[^%]{0,80}?(\d\.\d{1,2})\s*%", full, re.I)
        if mm:
            ex.record(spec, "type_specific.fmc_max_pct", float(mm.group(1)), mm.start())
        mm = re.search(r"(\d)[\s-]*year[^.\n]{0,30}lock[\s-]*in|lock[\s-]*in[^.\n]{0,40}?(\d)\s*years?", full, re.I)
        if mm:
            ex.record(spec, "type_specific.lock_in_years", int(mm.group(1) or mm.group(2)), mm.start())
        charges = {}
        for key, pat in (("premium_allocation", r"premium\s*allocation\s*charge"), ("policy_admin", r"policy\s*administration\s*charge"), ("mortality", r"mortality\s*charge")):
            w = ex.find(pat, 120)
            if w and re.search(r"\d", w[0][:60]) and re.search(r"%|rs\.?|₹", w[0][:60], re.I):
                charges[key] = re.sub(r"\s+", " ", w[0][:60]).strip(" :()-")
        if charges:
            set_path(spec, "type_specific.charges", charges)
    elif product_type == "RETIREMENT":
        w = ex.find(r"vesting\s*age", 120)
        if w:
            a = parse_ages(w[0])
            if len(a) >= 2 and a[0] < a[1]:
                ex.record(spec, "type_specific.vesting_age", {"min": a[0], "max": a[1]}, w[1])
        opts = []
        for key, label in ((r"life\s*annuity\s*with\s*return\s*of\s*purchase|return\s*of\s*purchase\s*price|\brop\b", "LIFE_ANNUITY_WITH_ROP"),
                           (r"joint\s*life", "JOINT_LIFE_LAST_SURVIVOR"), (r"increasing\s*annuity|escalat", "INCREASING_ANNUITY"),
                           (r"life\s*annuity(?!\s*with)", "LIFE_ANNUITY"), (r"annuity\s*certain|guaranteed\s*period", "ANNUITY_CERTAIN")):
            mm = re.search(key, full, re.I)
            if mm:
                opts.append((label, mm.start()))
        if opts:
            ex.record(spec, "type_specific.annuity_options", [o[0] for o in opts], opts[0][1])
        mm = re.search(r"commut[a-z]*[^%\n]{0,80}?(\d{1,2})\s*%", full, re.I)
        if mm:
            ex.record(spec, "type_specific.commutation_max_pct", int(mm.group(1)), mm.start())

    return spec, ex.evidence


def tracked_paths(product_type: str) -> list[str]:
    return TRACKED_COMMON + TRACKED_TYPE.get(product_type, [])


async def llm_gap_fill(spec: dict[str, Any], text: str, product_type: str, run: dict[str, Any]) -> list[str]:
    missing = [p for p in tracked_paths(product_type) if _is_empty(get_path(spec, p))]
    if not missing:
        return []
    system = (
        "You are the Specs Creator agent for an Indian life insurer. Extract product rule values from the brochure text. "
        "Return ONLY a JSON object mapping each requested dotted path to its value (numbers as numbers in INR/years, lists as JSON arrays, "
        "premium modes as ANNUAL/HALF_YEARLY/QUARTERLY/MONTHLY/SINGLE). Use null when the text does not state it. Never invent values."
    )
    user = f"Product type: {product_type}\nPaths: {json.dumps(missing)}\n\nBrochure text:\n{text[:9000]}"
    res = await llm.complete("gemini_4_carbon", system=system, user=user, agent_name="Specs_Creator_Agent", timeout=18)
    run["_tokens"] = run.get("_tokens", 0) + int(res.get("tokens", 0))
    if not res.get("ok"):
        run["steps"].append(f"Gemini 4 Carbon gap-fill skipped — {res.get('note') or 'no response'}")
        return []
    from app.engine.harness_orchestrator import _extract_json_object

    data = _extract_json_object(res["text"])
    filled = []
    for p in missing:
        v = data.get(p)
        if _is_empty(v):
            continue
        if p.endswith((".min", ".max", "_pct", "_days", "_months", "_years", "min_annual_premium")) and not isinstance(v, (int, float)):
            try:
                v = float(str(v).replace(",", ""))
            except ValueError:
                continue
        set_path(spec, p, v)
        filled.append(p)
    run["steps"].append(f"Gemini 4 Carbon filled {len(filled)} of {len(missing)} open fields")
    return filled


def apply_guidelines(spec: dict[str, Any], product_type: str) -> list[str]:
    applied = []
    for p, v in {**GUIDELINES, **GUIDELINES_BY_TYPE.get(product_type, {})}.items():
        if _is_empty(get_path(spec, p)):
            set_path(spec, p, copy.deepcopy(v))
            applied.append(p)
    return applied


def guideline_hash(product_type: str) -> str:
    return sha256({"pack": GUIDELINE_PACK, **GUIDELINES, **GUIDELINES_BY_TYPE.get(product_type, {})})


def read_pdf(data: bytes) -> tuple[list[str], dict[str, Any]]:
    doc = pymupdf.open(stream=data, filetype="pdf")
    try:
        pages = [p.get_text("text", sort=True) for p in doc]
        meta = dict(doc.metadata or {})
    finally:
        doc.close()
    return pages, meta


async def run_specs_agent(data: bytes, file_name: str, product_type: str, use_llm: bool = True) -> dict[str, Any]:
    started = time.perf_counter()
    run = llm.new_run("Specs_Creator_Agent", "Specs Creator", "gemini_4_carbon")
    pages, meta = read_pdf(data)
    chars = sum(len(p) for p in pages)
    run["steps"].append(f"PyMuPDF parsed {len(pages)} pages · {chars:,} chars")
    spec, evidence = extract_rules(pages, product_type, file_name, meta)
    from_pdf = {e["path"] for e in evidence}
    run["steps"].append(f"Rule extractor located {len(from_pdf)} fields with page evidence")

    llm_paths: list[str] = []
    if use_llm and chars > 200:
        llm_paths = await llm_gap_fill(spec, "\n".join(pages), product_type, run)
        for p in llm_paths:
            evidence.append({"path": p, "value": get_path(spec, p), "page": None, "snippet": "", "source": "llm"})
    defaults = apply_guidelines(spec, product_type)
    for p in defaults:
        evidence.append({"path": p, "value": get_path(spec, p), "page": None, "snippet": GUIDELINE_PACK, "source": "guideline"})
    if defaults:
        run["steps"].append(f"Applied {len(defaults)} IRDAI guideline defaults")

    if not get_path(spec, "product.product_name"):
        set_path(spec, "product.product_name", re.sub(r"[_\-]+", " ", file_name.rsplit(".", 1)[0]).strip().title()[:120])
    if get_path(spec, "coverage.policy_term.min") is None and get_path(spec, "coverage.policy_term.options"):
        opts = get_path(spec, "coverage.policy_term.options")
        set_path(spec, "coverage.policy_term.min", min(opts))
        set_path(spec, "coverage.policy_term.max", max(opts))

    pdf_sha = hashlib.sha256(data).hexdigest()
    spec_id = f"SPEC-{product_type}-{pdf_sha[:6].upper()}"
    spec["spec_id"] = spec_id
    spec["provenance"] = {
        "source_pdf": file_name, "pdf_sha256": pdf_sha, "pages": len(pages), "extractor": f"PyMuPDF {pymupdf.VersionBind}",
        "llm_enriched_paths": llm_paths, "guideline_defaults": defaults,
    }
    r_hash = rules_hash(spec)
    spec["integrity"] = {"rules_hash": r_hash, "locked": True, "guideline_pack": GUIDELINE_PACK, "guideline_hash": guideline_hash(product_type)}
    run["steps"].append(f"Rules sealed · sha256 {r_hash[:12]}")

    tracked = tracked_paths(product_type)
    filled = [p for p in tracked if not _is_empty(get_path(spec, p))]
    pdf_count = len([p for p in tracked if p in from_pdf])
    stats = {
        "pages": len(pages), "chars": chars, "fields_total": len(tracked),
        "fields_extracted": pdf_count, "fields_llm": len([p for p in llm_paths if p in tracked]),
        "fields_default": len([p for p in defaults if p in tracked]),
        "completeness_pct": round(100 * len(filled) / max(1, len(tracked)), 1),
        "elapsed_ms": int((time.perf_counter() - started) * 1000),
    }
    run["_tokens"] = run.get("_tokens", 0)
    llm.finish_run(run)
    return {"spec_id": spec_id, "rules_hash": r_hash, "spec": spec, "stats": stats, "evidence": evidence, "agent_run": run}
