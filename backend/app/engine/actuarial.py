from __future__ import annotations

import math
from typing import Any

# Authentic IALM (2012-14) Ultimate Mortality Rates (qx per 1,000 lives) benchmark anchor points
IALM_2012_14_ANCHORS: dict[int, float] = {
    18: 0.874,
    20: 0.924,
    25: 0.931,
    30: 0.977,
    35: 1.202,
    40: 1.680,
    45: 2.579,
    50: 4.436,
    55: 7.513,
    60: 11.162,
    65: 15.932,
    70: 24.058,
    75: 38.221,
    80: 61.985,
    85: 100.261,
}

# Critical Illness Morbidity Incidence Rates per 1,000 Sum Assured (49 CI Shield benchmark)
CI_MORBIDITY_ANCHORS: dict[int, float] = {
    18: 0.42,
    25: 0.58,
    30: 0.89,
    35: 1.48,
    40: 2.55,
    45: 4.35,
    50: 7.20,
    55: 11.40,
    60: 16.90,
    65: 24.10,
    70: 33.80,
}


def _interpolate_table(age: int, anchors: dict[int, float]) -> float:
    keys = sorted(anchors.keys())
    if age <= keys[0]:
        return anchors[keys[0]]
    if age >= keys[-1]:
        return anchors[keys[-1]]
    for i in range(len(keys) - 1):
        a0, a1 = keys[i], keys[i + 1]
        if a0 <= age <= a1:
            frac = (age - a0) / (a1 - a0)
            # Log-linear Gompertz-style interpolation between anchor ages
            return math.exp(math.log(anchors[a0]) * (1 - frac) + math.log(anchors[a1]) * frac)
    return anchors[keys[-1]]


def get_ialm_qx_per_1000(age: int, gender: str = "M", smoker: bool = False, emr_loading_pct: float = 0.0) -> float:
    """Return annual mortality rate per 1,000 Sum at Risk under IALM (2012-14) Ultimate."""
    # Standard Indian actuarial 3-year age setback for female lives (min age 18)
    effective_age = max(18, age - 3) if gender.upper().startswith("F") else max(18, age)
    base_qx = _interpolate_table(effective_age, IALM_2012_14_ANCHORS)
    smoker_mult = 1.52 if smoker else 1.0
    emr_mult = 1.0 + max(0.0, emr_loading_pct) / 100.0
    return round(base_qx * smoker_mult * emr_mult, 4)


def get_ci_rate_per_1000(age: int, gender: str = "M", smoker: bool = False, emr_loading_pct: float = 0.0) -> float:
    effective_age = max(18, age - 1) if gender.upper().startswith("F") else max(18, age)
    base_ci = _interpolate_table(effective_age, CI_MORBIDITY_ANCHORS)
    smoker_mult = 1.60 if smoker else 1.0
    emr_mult = 1.0 + max(0.0, emr_loading_pct) / 100.0
    return round(base_ci * smoker_mult * emr_mult, 4)


def determine_gst_rate(category: str, channel_code: str) -> dict[str, Any]:
    """
    Enforce 56th GST Council Notification No. 16/2025-CTR (effective Sept 22, 2025):
    - Individual Life & Health policies (Term, CI, ULIP, Individual Savings): 0% GST (Exempt)
    - Group policies (NBFC/Bank Group Credit Life Master Policy): 18% GST
    """
    cat = category.upper()
    if cat == "CREDIT_LIFE":
        return {
            "gst_rate_pct": 18.0,
            "regime_code": "GROUP_18_PCT",
            "statutory_basis": "56th GST Council / Group Master Policy — 18% Standard GST Applies",
        }
    return {
        "gst_rate_pct": 0.0,
        "regime_code": "EXEMPT_0_PCT",
        "statutory_basis": "Notification No. 16/2025-CTR (w.e.f. 22-Sep-2025) — Individual Life & Health 0% GST Exempt",
    }


def _max_ulip_discontinuance_charge(year: int, annual_premium: float, fund_value: float) -> float:
    """IRDAI Linked Insurance Products Discontinuance Charge cap during 5-year lock-in."""
    if year >= 5:
        return 0.0
    if annual_premium > 50_000:
        caps = {1: (0.06, 6000.0), 2: (0.04, 5000.0), 3: (0.03, 4000.0), 4: (0.02, 2000.0)}
    else:
        caps = {1: (0.20, 3000.0), 2: (0.15, 2000.0), 3: (0.10, 1500.0), 4: (0.05, 1000.0)}
    pct, max_rs = caps.get(year, (0.0, 0.0))
    return round(min(annual_premium * pct, fund_value * pct, max_rs), 2)


def generate_benefit_illustration(
    *,
    uin: str,
    product_name: str,
    category: str,
    age: int,
    gender: str,
    smoker: bool,
    sum_assured: float,
    annual_premium: float | None,
    policy_term_years: int,
    ppt_years: int,
    channel_code: str = "d2c",
    emr_loading_pct: float = 0.0,
    ulip_fmc_pct: float = 1.35,
    loan_interest_rate_pct: float = 10.5,
) -> dict[str, Any]:
    """
    Generate an authentic IRDAI-compliant year-by-year Benefit Illustration & Premium Quote
    across all 5 product archetypes (TERM, CRITICAL_ILLNESS, ULIP, SAVINGS, CREDIT_LIFE).
    """
    cat = category.upper()
    gst_info = determine_gst_rate(cat, channel_code)
    gst_rate = gst_info["gst_rate_pct"]
    is_direct = channel_code.lower() == "d2c"
    direct_rebate_pct = 6.0 if is_direct else 0.0

    rows: list[dict[str, Any]] = []
    warnings_and_disclosures: list[str] = [gst_info["statutory_basis"]]

    if cat == "ULIP":
        # IRDAI minimum Sum Assured multiple: 10x (<45 yrs) or 7x (>=45 yrs)
        min_mult = 10 if age < 45 else 7
        prem = annual_premium if annual_premium and annual_premium > 0 else max(50_000.0, round(sum_assured / min_mult, -2))
        enforced_sa = max(sum_assured, prem * min_mult)
        # Strict IRDAI cap: FMC <= 1.35% p.a.
        capped_fmc = min(max(0.50, ulip_fmc_pct), 1.35)
        if ulip_fmc_pct > 1.35:
            warnings_and_disclosures.append("IRDAI Cap Enforced: Fund Management Charge clamped to statutory 1.35% p.a. ceiling.")

        if prem > 250_000:
            warnings_and_disclosures.append(
                "Income Tax Section 10(10D) Alert: Annual ULIP premium exceeds ₹2,50,000 threshold (Finance Act 2021); maturity gains subject to Capital Gains Tax."
            )
        else:
            warnings_and_disclosures.append(
                "Income Tax Section 10(10D) Compliant: Annual ULIP premium ≤ ₹2,50,000; maturity & death proceeds tax-exempt."
            )
        warnings_and_disclosures.append(
            "IRDAI Benefit Illustration Standard: 4% p.a. and 8% p.a. gross investment returns are non-guaranteed illustrative scenarios; mandatory 5-year lock-in applies."
        )

        fund_4 = 0.0
        fund_8 = 0.0
        cum_prem = 0.0
        for yr in range(1, policy_term_years + 1):
            attained_age = age + yr - 1
            yr_prem = prem if yr <= ppt_years else 0.0
            cum_prem += yr_prem
            # Direct channel enjoys 0% PAC; assisted channels have 3% Y1, 2% Y2-5, 0% Y6+
            pac_rate = 0.0 if is_direct else (0.03 if yr == 1 else (0.02 if yr <= 5 else 0.0))
            pac_amt = round(yr_prem * pac_rate, 2)
            admin_charge = 0.0 if yr > 5 else round(min(4800.0, prem * 0.012), 2)

            qx = get_ialm_qx_per_1000(attained_age, gender, smoker, emr_loading_pct)

            # 4% Gross Scenario
            pre_growth_4 = max(0.0, fund_4 + yr_prem - pac_amt - admin_charge)
            sar_4 = max(0.0, enforced_sa - pre_growth_4)
            mort_4 = round((sar_4 / 1000.0) * qx, 2)
            after_mort_4 = max(0.0, pre_growth_4 - mort_4)
            gross_4 = after_mort_4 * 1.04
            fmc_4 = round(gross_4 * (capped_fmc / 100.0), 2)
            fund_4 = round(max(0.0, gross_4 - fmc_4), 2)
            disc_4 = _max_ulip_discontinuance_charge(yr, prem, fund_4)
            sv_4 = round(max(0.0, fund_4 - disc_4), 2)
            db_4 = round(max(enforced_sa, fund_4, 1.05 * cum_prem), 2)

            # 8% Gross Scenario
            pre_growth_8 = max(0.0, fund_8 + yr_prem - pac_amt - admin_charge)
            sar_8 = max(0.0, enforced_sa - pre_growth_8)
            mort_8 = round((sar_8 / 1000.0) * qx, 2)
            after_mort_8 = max(0.0, pre_growth_8 - mort_8)
            gross_8 = after_mort_8 * 1.08
            fmc_8 = round(gross_8 * (capped_fmc / 100.0), 2)
            fund_8 = round(max(0.0, gross_8 - fmc_8), 2)
            disc_8 = _max_ulip_discontinuance_charge(yr, prem, fund_8)
            sv_8 = round(max(0.0, fund_8 - disc_8), 2)
            db_8 = round(max(enforced_sa, fund_8, 1.05 * cum_prem), 2)

            rows.append(
                {
                    "policy_year": yr,
                    "attained_age": attained_age,
                    "annual_premium": round(yr_prem, 2),
                    "cumulative_premium": round(cum_prem, 2),
                    "allocation_and_admin_charges": round(pac_amt + admin_charge, 2),
                    "mortality_charge_4pct": mort_4,
                    "fmc_8pct": fmc_8,
                    "fund_value_4pct": fund_4,
                    "surrender_value_4pct": sv_4,
                    "death_benefit_4pct": db_4,
                    "fund_value_8pct": fund_8,
                    "surrender_value_8pct": sv_8,
                    "death_benefit_8pct": db_8,
                    "lock_in_status": "LOCKED (DPF @ 4%)" if yr < 5 else "LIQUID",
                }
            )

        base_annual_premium = round(prem, 2)
        gst_amt = round(base_annual_premium * (gst_rate / 100.0), 2)
        return {
            "uin": uin,
            "product_name": product_name,
            "category": cat,
            "channel_code": channel_code,
            "sum_assured": round(enforced_sa, 2),
            "base_annual_premium": base_annual_premium,
            "direct_channel_rebate_pct": direct_rebate_pct,
            "gst_rate_pct": gst_rate,
            "gst_amount": gst_amt,
            "total_first_year_payable": round(base_annual_premium + gst_amt, 2),
            "maturity_benefit_4pct": rows[-1]["fund_value_4pct"],
            "maturity_benefit_8pct": rows[-1]["fund_value_8pct"],
            "fmc_pct": capped_fmc,
            "section_10_10d_exempt": prem <= 250_000,
            "disclosures": warnings_and_disclosures,
            "schedule_rows": rows,
        }

    if cat == "SAVINGS":
        # Non-Linked Guaranteed Income & Savings — Compliant with IRDAI Oct 2024 Master Circular (Year-1 SSV!)
        prem = annual_premium if annual_premium and annual_premium > 0 else max(60_000.0, round(sum_assured / 11.0, -2))
        enforced_sa = max(sum_assured, prem * (10 if age < 45 else 7))
        rebate_mult = 1.0 + (0.03 if is_direct else 0.0)  # Higher guaranteed addition for D2C
        cum_prem = 0.0
        accrued_ga = 0.0
        # 10Y G-Sec (~6.85%) minus 50 bps = 6.35% IRDAI SSV discount rate floor
        ssv_discount_rate = 0.0635

        warnings_and_disclosures.append(
            "IRDAI (Insurance Products) Regulations 2024 Compliant: Policy acquires Special Surrender Value (SSV) after completion of Policy Year 1 (discounted at 6.35% floor)."
        )
        warnings_and_disclosures.append(
            "Compulsory Policy Loan Facility: Up to 80% of acquired Surrender Value available without terminating cover."
        )

        for yr in range(1, policy_term_years + 1):
            attained_age = age + yr - 1
            yr_prem = prem if yr <= ppt_years else 0.0
            cum_prem += yr_prem
            ga_this_year = round(yr_prem * 0.065 * rebate_mult, 2) if yr <= ppt_years else round(cum_prem * 0.025, 2)
            accrued_ga = round(accrued_ga + ga_this_year, 2)

            survival_income = round(prem * 0.12 * rebate_mult, 2) if yr > ppt_years and yr < policy_term_years else 0.0
            maturity_payout = round(cum_prem * 1.15 + accrued_ga, 2) if yr == policy_term_years else 0.0

            # GSV (from Year 2 per IRDAI floor: 30% Y2, 35% Y3, 50% Y4-7, grading to 90%)
            if yr < 2:
                gsv_factor = 0.0
            elif yr == 2:
                gsv_factor = 0.30
            elif yr == 3:
                gsv_factor = 0.35
            elif yr <= 7:
                gsv_factor = 0.50
            else:
                gsv_factor = min(0.90, 0.50 + 0.40 * ((yr - 7) / max(1, policy_term_years - 7)))
            gsv = round(cum_prem * gsv_factor + accrued_ga * 0.30, 2)

            # Year-1 SSV (Present Value of Paid-Up Maturity + Accrued GA at 6.35% discount rate)
            paid_up_ratio = min(1.0, yr / max(1, ppt_years))
            paid_up_maturity = (enforced_sa * paid_up_ratio) + accrued_ga
            rem_years = max(0, policy_term_years - yr)
            ssv = round(paid_up_maturity / ((1.0 + ssv_discount_rate) ** rem_years), 2)
            effective_sv = round(max(gsv, ssv), 2)
            loan_limit = round(effective_sv * 0.80, 2)
            death_benefit = round(max(enforced_sa + accrued_ga, 1.05 * cum_prem, 10 * prem), 2)

            rows.append(
                {
                    "policy_year": yr,
                    "attained_age": attained_age,
                    "annual_premium": round(yr_prem, 2),
                    "cumulative_premium": round(cum_prem, 2),
                    "guaranteed_addition": ga_this_year,
                    "survival_income": survival_income,
                    "gsv": gsv,
                    "ssv_irdai_2024": ssv,
                    "payable_surrender_value": effective_sv,
                    "policy_loan_limit_80pct": loan_limit,
                    "death_benefit": death_benefit,
                    "maturity_benefit": maturity_payout,
                }
            )

        base_annual_premium = round(prem, 2)
        gst_amt = round(base_annual_premium * (gst_rate / 100.0), 2)
        return {
            "uin": uin,
            "product_name": product_name,
            "category": cat,
            "channel_code": channel_code,
            "sum_assured": round(enforced_sa, 2),
            "base_annual_premium": base_annual_premium,
            "direct_channel_rebate_pct": direct_rebate_pct,
            "gst_rate_pct": gst_rate,
            "gst_amount": gst_amt,
            "total_first_year_payable": round(base_annual_premium + gst_amt, 2),
            "guaranteed_maturity_benefit": rows[-1]["maturity_benefit"],
            "year_1_ssv": rows[0]["ssv_irdai_2024"],
            "disclosures": warnings_and_disclosures,
            "schedule_rows": rows,
        }

    if cat == "CREDIT_LIFE":
        # Decreasing Term Life Insurance (DTLI) tied to NBFC/Bank Loan Amortization + 18% Group GST
        r_annual = max(0.01, loan_interest_rate_pct / 100.0)
        n = max(1, policy_term_years)
        # Level annual loan installment factor to project exact decreasing principal balance
        annuity_factor = (r_annual * ((1 + r_annual) ** n)) / (((1 + r_annual) ** n) - 1)
        annual_debt_service = sum_assured * annuity_factor

        # Calculate level annual/single equivalent group credit risk premium across decreasing balances
        pv_risk = 0.0
        balance = sum_assured
        temp_balances: list[float] = []
        for yr in range(1, n + 1):
            temp_balances.append(round(max(0.0, balance), 2))
            qx = get_ialm_qx_per_1000(age + yr - 1, gender, smoker, emr_loading_pct)
            pv_risk += (balance / 1000.0) * qx * (0.94 ** (yr - 1))
            interest_part = balance * r_annual
            principal_part = annual_debt_service - interest_part
            balance = max(0.0, balance - principal_part)

        # Spread across PPT (or Single Pay if ppt_years == 1)
        expense_loading = 1.22
        base_annual_premium = round(max(1200.0, (pv_risk * expense_loading) / max(1, ppt_years)), 2)
        gst_amt = round(base_annual_premium * (gst_rate / 100.0), 2)

        warnings_and_disclosures.append(
            f"Decreasing Term Cover Schedule synchronized with Loan Principal ₹{sum_assured:,.0f} @ {loan_interest_rate_pct}% ROI over {n} years."
        )
        warnings_and_disclosures.append(
            "IRDAI Group Insurance Mandate: Master Policyholder cannot force mandatory bundling; separate COI issued directly to borrower."
        )

        cum_prem = 0.0
        for yr in range(1, n + 1):
            attained_age = age + yr - 1
            yr_prem = base_annual_premium if yr <= ppt_years else 0.0
            cum_prem += yr_prem
            cover_amt = temp_balances[yr - 1]
            unexpired_surrender = (
                round(cum_prem * 0.60 * ((n - yr) / n) * (yr / max(1, ppt_years)), 2)
                if yr < n and ppt_years < n
                else 0.0
            )
            rows.append(
                {
                    "policy_year": yr,
                    "attained_age": attained_age,
                    "annual_premium_excl_gst": round(yr_prem, 2),
                    "gst_18pct": round(yr_prem * 0.18, 2),
                    "outstanding_loan_cover": cover_amt,
                    "unexpired_risk_surrender_value": unexpired_surrender,
                    "death_benefit_coi": cover_amt,
                }
            )

        return {
            "uin": uin,
            "product_name": product_name,
            "category": cat,
            "channel_code": channel_code,
            "sum_assured": round(sum_assured, 2),
            "base_annual_premium": base_annual_premium,
            "direct_channel_rebate_pct": 0.0,
            "gst_rate_pct": gst_rate,
            "gst_amount": gst_amt,
            "total_first_year_payable": round(base_annual_premium + gst_amt, 2),
            "loan_interest_rate_pct": loan_interest_rate_pct,
            "disclosures": warnings_and_disclosures,
            "schedule_rows": rows,
        }

    # TERM or CRITICAL_ILLNESS (Pure Risk / Health Protection)
    discount_rate = 0.062
    pv_expected_claims = 0.0
    pv_premium_annuity = 0.0
    survival_prob = 1.0

    for yr in range(1, policy_term_years + 1):
        attained_age = age + yr - 1
        if cat == "CRITICAL_ILLNESS":
            rate_per_1000 = get_ci_rate_per_1000(attained_age, gender, smoker, emr_loading_pct)
        else:
            # 3D Term includes 12% morbidity uplift for Terminal Illness + Accidental Permanent Disability
            rate_per_1000 = get_ialm_qx_per_1000(attained_age, gender, smoker, emr_loading_pct) * 1.12

        q = min(0.95, rate_per_1000 / 1000.0)
        df = 1.0 / ((1.0 + discount_rate) ** yr)
        pv_expected_claims += survival_prob * q * sum_assured * df
        if yr <= ppt_years:
            pv_premium_annuity += survival_prob * (1.0 / ((1.0 + discount_rate) ** (yr - 1)))
        survival_prob *= 1.0 - q

    net_level_prem = pv_expected_claims / max(0.5, pv_premium_annuity)
    # Large Sum Assured band discount (>= 1 Cr gets 8% band discount, >= 2 Cr gets 13%)
    sa_band_mult = 0.87 if sum_assured >= 20_000_000 else (0.92 if sum_assured >= 10_000_000 else 1.0)
    expense_and_margin_mult = 1.26 * (1.0 - direct_rebate_pct / 100.0) * sa_band_mult
    base_annual_premium = round(max(2400.0, net_level_prem * expense_and_margin_mult), 2)
    gst_amt = round(base_annual_premium * (gst_rate / 100.0), 2)

    if cat == "CRITICAL_ILLNESS":
        warnings_and_disclosures.append(
            "Statutory Waiting & Survival Clauses: 90-day initial waiting period from risk commencement; 30-day post-diagnosis survival period required (0 days for Accidental CI)."
        )
        warnings_and_disclosures.append(
            "Staged Payout Benefit: Early-Stage Cancer / Angioplasty pays 25% of Sum Assured upfront while waiving 3 future premiums; Major-Stage CI pays remaining 100%."
        )
    else:
        warnings_and_disclosures.append(
            "Pure Protection Plan (IALM 2012-14 Ultimate): Zero maturity value under Pure Risk variant; Limited-Pay policies acquire Unexpired Risk Value upon exit after PPT."
        )

    cum_prem = 0.0
    for yr in range(1, policy_term_years + 1):
        attained_age = age + yr - 1
        yr_prem = base_annual_premium if yr <= ppt_years else 0.0
        cum_prem += yr_prem
        unexpired_exit_val = (
            round(0.50 * cum_prem * ((policy_term_years - yr) / policy_term_years), 2)
            if ppt_years < policy_term_years and yr > ppt_years and yr < policy_term_years
            else 0.0
        )
        rows.append(
            {
                "policy_year": yr,
                "attained_age": attained_age,
                "annual_premium": round(yr_prem, 2),
                "cumulative_premium": round(cum_prem, 2),
                "guaranteed_benefit_on_claim": round(sum_assured, 2),
                "early_stage_ci_benefit": round(sum_assured * 0.25, 2) if cat == "CRITICAL_ILLNESS" else 0.0,
                "unexpired_risk_exit_value": unexpired_exit_val,
                "maturity_benefit": 0.0,
            }
        )

    return {
        "uin": uin,
        "product_name": product_name,
        "category": cat,
        "channel_code": channel_code,
        "sum_assured": round(sum_assured, 2),
        "base_annual_premium": base_annual_premium,
        "direct_channel_rebate_pct": direct_rebate_pct,
        "gst_rate_pct": gst_rate,
        "gst_amount": gst_amt,
        "total_first_year_payable": round(base_annual_premium + gst_amt, 2),
        "maturity_benefit": 0.0,
        "disclosures": warnings_and_disclosures,
        "schedule_rows": rows,
    }
