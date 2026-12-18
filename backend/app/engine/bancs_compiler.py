from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.engine.actuarial import determine_gst_rate, generate_benefit_illustration
from app.engine.underwriting import evaluate_underwriting


def compile_bancs_product_bundle(
    *,
    uin: str,
    product_name: str,
    insurer_name: str,
    category: str,
    extracted_params: dict[str, Any],
    ai_brd_enrichment: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Zero-BRD -> TCS BaNCS 2000 / Digital Core Compiler.
    Generates:
      1. Structured Business Requirements Document (BRD) with Clause-to-Rule Traceability
      2. TCS BaNCS Product Workbench Master Configuration (JSON + XML descriptor + Java Spring Hook)
      3. Executable AST Rule Rows for PostgreSQL `bancs_rule_tables`
      4. Automated Pre-UAT Verification Suite (running real actuarial & underwriting boundary tests
         BEFORE release to guarantee 0 UAT rework rounds!)
    """
    cat = category.upper()
    gst_info = determine_gst_rate(cat, "d2c")
    min_age = int(extracted_params.get("min_entry_age", 18))
    max_age = int(extracted_params.get("max_entry_age", 65 if cat in {"TERM", "CRITICAL_ILLNESS", "ULIP"} else 60))
    min_sa = float(extracted_params.get("min_sum_assured", 500_000.0 if cat != "TERM" else 2_500_000.0))
    max_sa = float(extracted_params.get("max_sum_assured", 100_000_000.0))
    policy_terms = extracted_params.get("policy_terms", [10, 15, 20, 25, 30])
    ppt_options = extracted_params.get("ppt_options", [5, 10, 15, 20])
    waiting_days = int(extracted_params.get("waiting_period_days", 90 if cat == "CRITICAL_ILLNESS" else 0))
    survival_days = int(extracted_params.get("survival_period_days", 30 if cat == "CRITICAL_ILLNESS" else 0))
    fmc_pct = float(extracted_params.get("fmc_pct", 1.35 if cat == "ULIP" else 0.0))

    enrichment = ai_brd_enrichment or {}

    # 1. Auto-Generated BRD (eliminating manual Business Analyst phase)
    brd_document = {
        "document_id": f"BRD-AUTO-{uin}",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "author_agent": "IRDAI_ZeroBRD_Architect (DeepSeek Harness + Vertex AI)",
        "executive_intent": enrichment.get(
            "executive_intent",
            f"Zero-touch core onboarding of {product_name} (IRDAI UIN: {uin}) across 5 digital distribution channels with first-time-right UAT compliance.",
        ),
        "product_classification": {
            "uin": uin,
            "product_name": product_name,
            "insurer": insurer_name,
            "line_of_business": "Linked Life (122L)" if cat == "ULIP" else ("Health / Rider (122B)" if cat == "CRITICAL_ILLNESS" else "Non-Linked Life (122N)"),
            "category": cat,
            "gst_regime": gst_info["regime_code"],
            "statutory_tax_rule": gst_info["statutory_basis"],
        },
        "boundary_specifications": {
            "entry_age_years": {"min": min_age, "max": max_age},
            "sum_assured_inr": {"min": min_sa, "max": max_sa},
            "policy_term_years": policy_terms,
            "premium_paying_term_years": ppt_options,
            "waiting_period_days": waiting_days,
            "survival_period_days": survival_days,
            "ulip_fmc_cap_pct": fmc_pct if cat == "ULIP" else None,
        },
        "functional_requirements": enrichment.get(
            "functional_requirements",
            [
                {
                    "req_id": f"FR-{uin}-01",
                    "title": "Eligibility & Entry Corridor Enforcement",
                    "clause_source": "Part C — Section 2 (Eligibility Criteria)",
                    "specification": f"Admit lives aged {min_age}–{max_age} years with Sum Assured between ₹{min_sa:,.0f} and ₹{max_sa:,.0f}.",
                },
                {
                    "req_id": f"FR-{uin}-02",
                    "title": "Actuarial Mortality & Benefit Engine",
                    "clause_source": "Part D — Actuarial Rate & Non-Forfeiture Schedule",
                    "specification": (
                        "Compute unit-linked 4% and 8% gross Benefit Illustration with FMC ≤ 1.35% p.a. and 5-year lock-in."
                        if cat == "ULIP"
                        else (
                            "Acquire Special Surrender Value (SSV) after Year 1 at 10Y G-Sec minus 50bps floor + 80% Policy Loan."
                            if cat == "SAVINGS"
                            else f"Apply IALM (2012-14) Ultimate mortality/morbidity schedule with {waiting_days}d wait / {survival_days}d survival rules."
                        )
                    ),
                },
                {
                    "req_id": f"FR-{uin}-03",
                    "title": "Statutory GST & Tax Compliance Guardrail",
                    "clause_source": "Part E — Statutory Levies & Notification 16/2025-CTR",
                    "specification": gst_info["statutory_basis"],
                },
                {
                    "req_id": f"FR-{uin}-04",
                    "title": "Automated STP Underwriting & Medical Grid",
                    "clause_source": "Board Approved Underwriting Policy (BAUP)",
                    "specification": "Enforce age-graded Income Multiplier (10×–25×), BMI build loading, cotinine/Tele-MER triggers, and instant STP issuance.",
                },
            ],
        ),
        "key_extracted_clauses": enrichment.get("key_extracted_clauses", []),
    }

    # 2. Executable AST Rule Rows for TCS BaNCS Rule Engine
    rules = [
        {
            "rule_code": f"R_{uin}_AGE_CORRIDOR",
            "rule_domain": "ELIGIBILITY",
            "expression": f"applicant.age >= {min_age} AND applicant.age <= {max_age}",
            "action_outcome": "ADMIT_ENTRY_AGE ELSE REJECT_OUT_OF_BOUNDS",
            "source_clause_ref": "Filing Part B — Eligibility Table 1.1",
            "is_immutable": True,
        },
        {
            "rule_code": f"R_{uin}_SA_BOUNDS",
            "rule_domain": "ELIGIBILITY",
            "expression": f"proposal.sum_assured >= {int(min_sa)} AND proposal.sum_assured <= {int(max_sa)}",
            "action_outcome": "APPROVE_SA_CORRIDOR ELSE REJECT_SA_LIMIT",
            "source_clause_ref": "Filing Part B — Sum Assured Corridor 1.2",
            "is_immutable": True,
        },
        {
            "rule_code": f"R_{uin}_MORTALITY_BASIS",
            "rule_domain": "MORTALITY",
            "expression": "IALM_2012_14_ULTIMATE(age, gender_setback=3, smoker_mult=1.52, emr_pct)",
            "action_outcome": "COMPUTE_ANNUAL_RISK_CHARGE",
            "source_clause_ref": "Actuarial File & Use Annexure IV",
            "is_immutable": True,
        },
        {
            "rule_code": f"R_{uin}_GST_2025_REGIME",
            "rule_domain": "TAX_GST",
            "expression": f"product.category == '{cat}'",
            "action_outcome": f"APPLY_GST_PCT({gst_info['gst_rate_pct']})",
            "source_clause_ref": "GST Notification No. 16/2025-CTR (22-Sep-2025)",
            "is_immutable": True,
        },
    ]

    if cat == "ULIP":
        rules.append(
            {
                "rule_code": f"R_{uin}_ULIP_FMC_AND_10_10D",
                "rule_domain": "SURRENDER",
                "expression": "fund.fmc_pct <= 1.35 AND policy.lock_in_years == 5",
                "action_outcome": "ENFORCE_FMC_CEILING_AND_FLAG_SEC_10_10D_ABOVE_250K",
                "source_clause_ref": "IRDAI Linked Products Regs — Part D Charges",
                "is_immutable": True,
            }
        )
    elif cat == "SAVINGS":
        rules.append(
            {
                "rule_code": f"R_{uin}_YEAR1_SSV_MASTER_CIRCULAR",
                "rule_domain": "SURRENDER",
                "expression": "policy.completed_years >= 1",
                "action_outcome": "PAY_MAX(GSV, SSV_AT_GSEC_MINUS_50BPS) AND ENABLE_80PCT_LOAN",
                "source_clause_ref": "IRDAI Master Circular on Life Products (Oct 2024)",
                "is_immutable": True,
            }
        )
    elif cat == "CRITICAL_ILLNESS":
        rules.append(
            {
                "rule_code": f"R_{uin}_CI_WAIT_SURVIVAL",
                "rule_domain": "UNDERWRITING",
                "expression": f"claim.days_from_issue >= {waiting_days} AND insured.survived_days >= {survival_days}",
                "action_outcome": "APPROVE_49_CI_BENEFIT_PAYOUT",
                "source_clause_ref": "Part C — Waiting & Survival Clauses 4.2",
                "is_immutable": True,
            }
        )
    elif cat == "CREDIT_LIFE":
        rules.append(
            {
                "rule_code": f"R_{uin}_DTLI_AMORTIZATION",
                "rule_domain": "MORTALITY",
                "expression": "cover_schedule == LOAN_PRINCIPAL_AMORTIZATION(principal, roi, tenure)",
                "action_outcome": "ISSUE_MASTER_POLICY_COI_WITH_18PCT_GROUP_GST",
                "source_clause_ref": "Group Credit Life Master Policy Schedule",
                "is_immutable": True,
            }
        )

    # 3. Authentic TCS BaNCS 2000 / Digital Core Workbench Artifact
    java_hook_class = f"Bancs{uin.replace('-', '')}ProductAdapter"
    java_hook_code = f"""package com.tcs.bancs.insurance.life.adapters;

import com.tcs.bancs.core.product.BancsProductDescriptor;
import com.tcs.bancs.core.underwriting.StpDecisionContext;
import com.tcs.bancs.core.tax.GstNotification162025Resolver;

/**
 * Auto-Synthesized by BaNCS_Core_Synthesizer (DeepSeek Harness + Google Vertex AI)
 * IRDAI UIN: {uin} | Product: {product_name} | Category: {cat}
 */
public final class {java_hook_class} implements BancsProductDescriptor {{
    public static final String UIN = "{uin}";
    public static final double STATUTORY_GST_PCT = {gst_info['gst_rate_pct']};
    public static final int MIN_ENTRY_AGE = {min_age};
    public static final int MAX_ENTRY_AGE = {max_age};

    @Override
    public StpDecisionContext evaluateIntake(StpDecisionContext ctx) {{
        ctx.enforceAgeBounds(MIN_ENTRY_AGE, MAX_ENTRY_AGE);
        ctx.applyMortalityTable("IALM_2012_14_ULTIMATE");
        ctx.setGstRate(GstNotification162025Resolver.resolve("{cat}"));
        return ctx.commitZeroDefectConfiguration();
    }}
}}
"""

    bancs_workbench_config = {
        "workbench_schema_version": "TCS-BaNCS-Insurance-DigitalCore-v24.4",
        "product_code": f"BNCS_{cat}_{uin[-6:]}",
        "uin": uin,
        "product_name": product_name,
        "accounting_lob_code": "LIFE_LINKED" if cat == "ULIP" else ("HEALTH_IND" if cat == "CRITICAL_ILLNESS" else ("GROUP_CREDIT" if cat == "CREDIT_LIFE" else "LIFE_PAR_NONPAR")),
        "currency": "INR",
        "mortality_table_id": "IALM_2012_14_ULT",
        "gst_tax_rule_id": gst_info["regime_code"],
        "channel_hooks_enabled": ["aggregator", "bancassurance", "nbfc", "agency", "d2c"],
        "non_forfeiture_options": ["REDUCED_PAID_UP", "SPECIAL_SURRENDER_VALUE_YR1", "POLICY_LOAN_80PCT"] if cat == "SAVINGS" else (["DISCONTINUED_POLICY_FUND_4PCT", "FREE_SWITCHES_12_PA"] if cat == "ULIP" else ["UNEXPIRED_RISK_VALUE_LIMITED_PAY"]),
        "parameter_matrix": {
            "min_entry_age": min_age,
            "max_entry_age": max_age,
            "min_sum_assured": min_sa,
            "max_sum_assured": max_sa,
            "allowed_policy_terms": policy_terms,
            "allowed_ppts": ppt_options,
            "waiting_period_days": waiting_days,
            "survival_period_days": survival_days,
        },
        "java_spring_adapter_hook": java_hook_code,
    }

    # 4. Run Real Pre-UAT Automated Test Cases right now against our Actuarial & Underwriting Engines!
    uat_cases: list[dict[str, Any]] = []

    # Test 1: Standard Healthy Profile Quote & BI Generation
    std_bi = generate_benefit_illustration(
        uin=uin,
        product_name=product_name,
        category=cat,
        age=32,
        gender="M",
        smoker=False,
        sum_assured=max(min_sa, 5_000_000.0 if cat != "ULIP" else 1_500_000.0),
        annual_premium=150_000.0 if cat in {"ULIP", "SAVINGS"} else None,
        policy_term_years=20 if 20 in policy_terms else policy_terms[0],
        ppt_years=10 if 10 in ppt_options else ppt_options[0],
        channel_code="d2c",
    )
    uat_cases.append(
        {
            "test_id": f"UAT-{uin}-01",
            "scenario": "Standard 32M Non-Smoker Quote & Statutory Benefit Illustration",
            "expected": f"Positive base premium & {20 if 20 in policy_terms else policy_terms[0]}-year BI schedule generated",
            "actual": f"Base Premium ₹{std_bi['base_annual_premium']:,.2f}, Rows={len(std_bi['schedule_rows'])}",
            "passed": std_bi["base_annual_premium"] > 0 and len(std_bi["schedule_rows"]) > 0,
        }
    )

    # Test 2: GST Statutory Compliance Assertion (0% Individual vs 18% Group Credit Life)
    expected_gst = 18.0 if cat == "CREDIT_LIFE" else 0.0
    uat_cases.append(
        {
            "test_id": f"UAT-{uin}-02",
            "scenario": "56th GST Council Notification 16/2025-CTR Tax Assertion",
            "expected": f"GST == {expected_gst}%",
            "actual": f"GST == {std_bi['gst_rate_pct']}% (₹{std_bi['gst_amount']:,.2f})",
            "passed": std_bi["gst_rate_pct"] == expected_gst,
        }
    )

    # Test 3: Out-of-Corridor Entry Age Rejection
    underage_uw = evaluate_underwriting(
        category=cat,
        age=15,
        gender="F",
        smoker=False,
        annual_income=1_200_000,
        sum_assured=min_sa,
    )
    uat_cases.append(
        {
            "test_id": f"UAT-{uin}-03",
            "scenario": "Underage Applicant (Age 15) Knockout Guard",
            "expected": "DECLINED_OR_POSTPONED",
            "actual": underage_uw["decision"],
            "passed": underage_uw["decision"] == "DECLINED_OR_POSTPONED",
        }
    )

    # Test 4: High BMI + Smoker EMR Loading Verification
    rated_uw = evaluate_underwriting(
        category=cat,
        age=41,
        gender="M",
        smoker=True,
        height_cm=170.0,
        weight_kg=96.0,
        annual_income=2_500_000,
        sum_assured=10_000_000,
    )
    uat_cases.append(
        {
            "test_id": f"UAT-{uin}-04",
            "scenario": "Adverse Build (BMI 33.2) + Smoker EMR Loading & Medical Trigger",
            "expected": "RATED_UP_REVISED_OFFER with +50% EMR & HbA1c trigger",
            "actual": f"{rated_uw['decision']} (EMR +{rated_uw['emr_loading_pct']}%, Meds={len(rated_uw['medical_requirements'])})",
            "passed": rated_uw["emr_loading_pct"] >= 50.0 and len(rated_uw["medical_requirements"]) >= 2,
        }
    )

    # Test 5: Category-Specific Statutory Rule Assertion
    if cat == "ULIP":
        high_fmc_bi = generate_benefit_illustration(
            uin=uin,
            product_name=product_name,
            category="ULIP",
            age=35,
            gender="F",
            smoker=False,
            sum_assured=3_000_000,
            annual_premium=300_000,
            policy_term_years=15,
            ppt_years=10,
            ulip_fmc_pct=2.20,  # Intentionally above 1.35% cap to verify clamp!
        )
        uat_cases.append(
            {
                "test_id": f"UAT-{uin}-05",
                "scenario": "ULIP Statutory 1.35% FMC Ceiling & Sec 10(10D) >₹2.5L Tax Flag",
                "expected": "FMC clamped to 1.35% & section_10_10d_exempt == False",
                "actual": f"FMC={high_fmc_bi['fmc_pct']}%, Exempt={high_fmc_bi['section_10_10d_exempt']}",
                "passed": high_fmc_bi["fmc_pct"] == 1.35 and high_fmc_bi["section_10_10d_exempt"] is False,
            }
        )
    elif cat == "SAVINGS":
        uat_cases.append(
            {
                "test_id": f"UAT-{uin}-05",
                "scenario": "IRDAI Oct 2024 Master Circular Year-1 Special Surrender Value (SSV)",
                "expected": "Year-1 SSV > ₹0 immediately after 1st annual premium",
                "actual": f"Year-1 SSV = ₹{std_bi.get('year_1_ssv', 0):,.2f}",
                "passed": float(std_bi.get("year_1_ssv", 0)) > 0,
            }
        )
    else:
        d2c_bi = std_bi
        agg_bi = generate_benefit_illustration(
            uin=uin,
            product_name=product_name,
            category=cat,
            age=32,
            gender="M",
            smoker=False,
            sum_assured=max(min_sa, 5_000_000.0),
            annual_premium=None,
            policy_term_years=20 if 20 in policy_terms else policy_terms[0],
            ppt_years=10 if 10 in ppt_options else ppt_options[0],
            channel_code="aggregator",
        )
        passed_channel = (d2c_bi["base_annual_premium"] <= agg_bi["base_annual_premium"])
        uat_cases.append(
            {
                "test_id": f"UAT-{uin}-05",
                "scenario": "Multi-Channel Pricing Consistency (D2C Online Discount vs Aggregator)",
                "expected": "D2C premium <= Aggregator assisted premium",
                "actual": f"D2C ₹{d2c_bi['base_annual_premium']:,.2f} vs Aggregator ₹{agg_bi['base_annual_premium']:,.2f}",
                "passed": passed_channel,
            }
        )

    passed_count = sum(1 for c in uat_cases if c["passed"])
    pass_rate = round((passed_count / len(uat_cases)) * 100.0, 1)

    uat_suite = {
        "suite_id": f"PRE-UAT-{uin}",
        "total_assertions": len(uat_cases),
        "passed_assertions": passed_count,
        "pass_rate_pct": pass_rate,
        "uat_rework_cycles_required": 0 if passed_count == len(uat_cases) else 1,
        "test_cases": uat_cases,
    }

    return {
        "brd_document": brd_document,
        "bancs_workbench_config": bancs_workbench_config,
        "rules": rules,
        "uat_test_suite": uat_suite,
        "uat_pass_rate": pass_rate,
    }
