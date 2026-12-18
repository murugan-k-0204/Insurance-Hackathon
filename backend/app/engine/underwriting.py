from __future__ import annotations

from typing import Any


# Indian Life Insurance Financial Underwriting Sum Assured Income Multipliers
INCOME_MULTIPLIER_BY_AGE: list[tuple[int, int, int]] = [
    (18, 35, 25),
    (36, 45, 20),
    (46, 50, 15),
    (51, 55, 12),
    (56, 85, 10),
]

HAZARDOUS_OCCUPATIONS = {
    "mining": 50.0,
    "offshore_oil_gas": 50.0,
    "commercial_pilot": 25.0,
    "high_voltage_lineman": 40.0,
    "merchant_navy": 25.0,
    "armed_forces_combat": 50.0,
}


def get_max_income_multiplier(age: int) -> int:
    for low, high, mult in INCOME_MULTIPLIER_BY_AGE:
        if low <= age <= high:
            return mult
    return 10


def evaluate_underwriting(
    *,
    category: str,
    age: int,
    gender: str,
    smoker: bool,
    height_cm: float = 172.0,
    weight_kg: float = 70.0,
    annual_income: float = 1_500_000.0,
    sum_assured: float = 10_000_000.0,
    occupation: str = "salaried_professional",
    pre_existing_conditions: list[str] | None = None,
    family_cardiac_cancer_history: bool = False,
) -> dict[str, Any]:
    """
    Deterministic + Explainable Indian Life/Health Underwriting Engine (TCS BaNCS New Business Grid).
    Evaluates age limits, financial suitability (Income Multiple), BMI, tobacco, occupation,
    medical history, EMR mortality loading, and Tele-MER / Diagnostic Medical Grid triggers.
    """
    conditions = [c.strip().lower() for c in (pre_existing_conditions or []) if c.strip()]
    cat = category.upper()
    height_m = max(1.20, height_cm / 100.0)
    bmi = round(weight_kg / (height_m * height_m), 1)

    emr_loading_pct = 0.0
    reasons: list[str] = []
    medical_requirements: list[str] = []
    knockouts: list[str] = []

    # 1. Entry Age Boundaries
    max_entry_age = 65 if cat in {"TERM", "CRITICAL_ILLNESS", "ULIP"} else 60
    if age < 18 or age > max_entry_age:
        knockouts.append(f"Entry age {age} outside IRDAI filed product corridor (18–{max_entry_age} years).")

    # 2. Financial Underwriting (Sum Assured vs Verified Income)
    max_mult = get_max_income_multiplier(age)
    max_eligible_sa = annual_income * max_mult
    if cat in {"TERM", "CRITICAL_ILLNESS"} and sum_assured > max_eligible_sa:
        knockouts.append(
            f"Financial Underwriting Breach: Requested Sum Assured ₹{sum_assured:,.0f} exceeds {max_mult}× Annual Income cap (₹{max_eligible_sa:,.0f}) for age {age}."
        )
    elif sum_assured >= 10_000_000:
        medical_requirements.append("3-Year ITR / Form-16 or EPFO Verified Income Trail")

    # 3. Build / BMI Grid
    if bmi < 16.0 or bmi > 38.0:
        knockouts.append(f"Build BMI {bmi} outside acceptable insurability corridor (16.0–38.0).")
    elif bmi > 32.0:
        emr_loading_pct += 50.0
        reasons.append(f"BMI {bmi} (Class I/II Obesity): +50% EMR loading")
        medical_requirements.extend(["HbA1c & Fasting Lipid Profile", "2D Echo / Resting ECG"])
    elif bmi > 28.5:
        emr_loading_pct += 25.0
        reasons.append(f"BMI {bmi} (Overweight metabolic tier): +25% EMR loading")
        medical_requirements.append("HbA1c & Fasting Blood Sugar")
    elif bmi < 18.0:
        emr_loading_pct += 15.0
        reasons.append(f"BMI {bmi} (Underweight build): +15% EMR loading")

    # 4. Tobacco / Nicotine Disclosure
    if smoker:
        reasons.append("Tobacco/Nicotine user: Smoker mortality table applied (+52% base qx)")
        if sum_assured >= 5_000_000:
            medical_requirements.append("Urine Cotinine Verification Test")

    # 5. Occupation Hazard Grid
    occ_key = occupation.strip().lower().replace(" ", "_")
    if occ_key in HAZARDOUS_OCCUPATIONS:
        occ_load = HAZARDOUS_OCCUPATIONS[occ_key]
        emr_loading_pct += occ_load
        reasons.append(f"Hazardous occupation ({occupation}): +{occ_load:.0f}% EMR loading")

    # 6. Medical & Pre-Existing Conditions Grid
    severe_knockout_terms = {"active_cancer", "metastatic_cancer", "end_stage_renal", "cirrhosis", "stroke_history", "myocardial_infarction"}
    for cond in conditions:
        norm = cond.replace(" ", "_").replace("-", "_")
        if any(k in norm for k in severe_knockout_terms):
            knockouts.append(f"Uninsurable clinical disclosure under standard automated intake: '{cond}'.")
        elif "diabetes" in norm:
            if cat == "CRITICAL_ILLNESS":
                knockouts.append("Standalone Critical Illness knockout: Pre-existing Type-1/Type-2 Diabetes Mellitus.")
            else:
                emr_loading_pct += 50.0
                reasons.append("Controlled Type-2 Diabetes disclosure: +50% EMR loading")
                medical_requirements.extend(["HbA1c, Serum Creatinine & Urine Microalbumin", "Video-MER with Chief Medical Officer"])
        elif "hypertension" in norm or "bp" in norm:
            emr_loading_pct += 25.0
            reasons.append("Controlled Essential Hypertension: +25% EMR loading")
            medical_requirements.append("Resting ECG & Physician BP Log")
        elif "asthma" in norm or "thyroid" in norm:
            emr_loading_pct += 15.0
            reasons.append(f"Mild chronic disclosure ({cond}): +15% EMR loading")

    if family_cardiac_cancer_history:
        emr_loading_pct += 20.0
        reasons.append("Adverse family history (<60 yrs cardiac/oncology): +20% EMR loading")

    # 7. Non-Medical Limit (NML) & Tele-MER Grid
    if sum_assured >= 20_000_000 or age >= 50:
        medical_requirements.append("Comprehensive Diagnostic Pack (CBC, LFT, RFT, Lipid, Treadmill Stress Test)")
    elif sum_assured >= 7_500_000 or age >= 45 or emr_loading_pct > 0:
        medical_requirements.append("Scheduled 15-min Video Tele-MER (Medical Examination Report)")

    # Deduplicate medical requirements preserving order
    dedup_meds = list(dict.fromkeys(medical_requirements))

    if knockouts:
        decision = "DECLINED_OR_POSTPONED"
        stp_eligible = False
    elif emr_loading_pct > 100.0:
        decision = "MANUAL_UNDERWRITER_REFERRAL"
        stp_eligible = False
    elif emr_loading_pct > 0.0:
        decision = "RATED_UP_REVISED_OFFER"
        stp_eligible = emr_loading_pct <= 50.0 and sum_assured <= 15_000_000
    else:
        decision = "AUTO_APPROVED_STP"
        stp_eligible = True

    if not reasons and not knockouts:
        reasons.append("Preferred Standard Risk: Clean build, verified income multiple, zero adverse disclosures.")

    return {
        "decision": decision,
        "stp_eligible": stp_eligible,
        "bmi": bmi,
        "max_income_multiplier": max_mult,
        "max_financial_sum_assured": round(max_eligible_sa, 2),
        "emr_loading_pct": round(emr_loading_pct, 1),
        "medical_requirements": dedup_meds,
        "underwriting_reasons": reasons,
        "knockout_reasons": knockouts,
    }
