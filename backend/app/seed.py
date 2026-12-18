from __future__ import annotations

from pathlib import Path
from typing import Any

from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.engine.bancs_compiler import compile_bancs_product_bundle
from app.models import BancsRuleTable, ChannelIntegration, PolicyRecord, ProductFiling

SAMPLE_FILINGS_CATALOG: list[dict[str, Any]] = [
    {
        "uin": "122N153V02",
        "name": "Signature 3D Term Plan — Platinum",
        "insurer_name": "Aviva / Bharat Life Insurance Co. India Ltd.",
        "category": "TERM",
        "pdf_filename": "01_IRDAI_122N153V02_Signature_3D_Term_Platinum.pdf",
        "extracted_params": {
            "min_entry_age": 18,
            "max_entry_age": 65,
            "min_sum_assured": 2_500_000,
            "max_sum_assured": 200_000_000,
            "policy_terms": [10, 15, 20, 25, 30, 35, 40],
            "ppt_options": [5, 10, 15, 20, 30],
            "waiting_period_days": 0,
            "survival_period_days": 0,
            "fmc_pct": 0.0,
        },
        "clauses": [
            "PART A & B — IRDAI File & Use UIN: 122N153V02 | Non-Linked Non-Participating Individual Pure Risk Life Insurance Plan.",
            "PART C SECTION 2 (ELIGIBILITY): Entry Age 18 to 65 years last birthday. Minimum Sum Assured Rs. 25,00,000; Maximum Sum Assured Rs. 20,00,00,000 subject to Board Approved Underwriting Policy (BAUP) Income Multipliers (25x age 18-35, 20x age 36-45, 15x age 46-50).",
            "PART C SECTION 3 (3D PROTECTION BENEFITS): 100% Sum Assured accelerated on Terminal Illness diagnosis (<12 months prognosis) or Accidental Permanent Total Disability, waiving future premiums.",
            "PART D (MORTALITY & NON-FORFEITURE): Priced on IALM (2012-14) Ultimate mortality table with 3-year female age setback and smoker cotinine loading. Limited-Pay variants acquire Unexpired Risk Exit Value post PPT.",
            "PART E (STATUTORY TAXATION): Pursuant to 56th GST Council Notification No. 16/2025-CTR (effective 22-Sep-2025), Individual Life Insurance premiums attract 0% GST (Exempt). Online D2C channel receives 6% direct-distribution rebate.",
        ],
    },
    {
        "uin": "122B036V02",
        "name": "Comprehensive 49 Critical Illness Shield",
        "insurer_name": "Aviva / Bharat Life Insurance Co. India Ltd.",
        "category": "CRITICAL_ILLNESS",
        "pdf_filename": "02_IRDAI_122B036V02_Critical_Illness_49_Shield.pdf",
        "extracted_params": {
            "min_entry_age": 18,
            "max_entry_age": 65,
            "min_sum_assured": 500_000,
            "max_sum_assured": 50_000_000,
            "policy_terms": [10, 15, 20, 25, 30],
            "ppt_options": [5, 10, 15, 20],
            "waiting_period_days": 90,
            "survival_period_days": 30,
            "fmc_pct": 0.0,
        },
        "clauses": [
            "PART A & B — IRDAI UIN: 122B036V02 | Non-Linked Fixed-Benefit Health & Critical Illness Protection Plan covering 49 Major and Early-Stage Critical Illnesses.",
            "PART C SECTION 4.1 (STAGED PAYOUT): Early-Stage Malignancy, Coronary Angioplasty, or Minor Cardiac intervention pays 25% Sum Assured upfront plus 3-year premium waiver; Major-Stage Oncology, Myocardial Infarction, Stroke, or Major Organ Transplant pays remaining Sum Assured.",
            "PART C SECTION 4.2 (WAITING & SURVIVAL CLAUSES): Mandatory 90-day initial waiting period from risk commencement date. Insured must survive 30 days post clinical diagnosis (0-day survival period for accidental trauma CI).",
            "PART D (CLINICAL UNDERWRITING KNOCKOUTS): Pre-existing Diabetes Mellitus (Type 1/Type 2), prior Stroke, or Metastatic Cancer is declined at automated intake; BMI > 32 triggers HbA1c + 2D Echo.",
            "PART E (STATUTORY TAXATION): Individual Health & Critical Illness Protection is 0% GST Exempt under Notification No. 16/2025-CTR (w.e.f. 22-Sep-2025) and eligible for Section 80D deduction.",
        ],
    },
    {
        "uin": "122L149V02",
        "name": "Signature Wealth ULIP — Platinum",
        "insurer_name": "Aviva / Bharat Life Insurance Co. India Ltd.",
        "category": "ULIP",
        "pdf_filename": "03_IRDAI_122L149V02_Signature_ULIP_Wealth_Platinum.pdf",
        "extracted_params": {
            "min_entry_age": 18,
            "max_entry_age": 65,
            "min_sum_assured": 1_000_000,
            "max_sum_assured": 100_000_000,
            "policy_terms": [10, 15, 20, 25],
            "ppt_options": [5, 7, 10, 15],
            "waiting_period_days": 0,
            "survival_period_days": 0,
            "fmc_pct": 1.35,
        },
        "clauses": [
            "PART A & B — IRDAI UIN: 122L149V02 | Unit Linked Non-Participating Individual Life Insurance Plan ('In THIS POLICY, THE INVESTMENT RISK IN INVESTMENT PORTFOLIO IS BORNE BY THE POLICYHOLDER').",
            "PART C (SUM ASSURED & LOCK-IN): Minimum Sum Assured is 10x Annualized Premium for entry age < 45 years and 7x for age >= 45 years. Mandatory 5-year statutory lock-in period; premature discontinuance transfers units to Discontinued Policy Fund (DPF) earning minimum 4.00% p.a.",
            "PART D (IRDAI CHARGE CAPS): Fund Management Charge (FMC) strictly capped at 1.35% p.a. for Bluechip Equity & Midcap Opportunities Funds (0.95% p.a. for Sovereign G-Sec Bond Fund). Direct D2C channel enjoys 0% Premium Allocation Charge (PAC).",
            "PART E (STATUTORY BENEFIT ILLUSTRATION): Insurer shall generate mandatory year-by-year Benefit Illustration at 4% p.a. and 8% p.a. gross investment returns deducting Mortality Charges (IALM 2012-14 on Sum at Risk) by unit cancellation.",
            "PART F (SECTION 10(10D) & GST): Individual ULIPs are 0% GST Exempt (Notification 16/2025-CTR). Where aggregate annual ULIP premium exceeds Rs. 2,50,000 (Finance Act 2021), maturity gains are subject to Capital Gains taxation while Death Benefit remains 100% tax-free.",
        ],
    },
    {
        "uin": "122N181V01",
        "name": "Smart Guaranteed Monthly Income Plan",
        "insurer_name": "Aviva / Bharat Life Insurance Co. India Ltd.",
        "category": "SAVINGS",
        "pdf_filename": "04_IRDAI_122N181V01_Smart_Guaranteed_Monthly_Income.pdf",
        "extracted_params": {
            "min_entry_age": 18,
            "max_entry_age": 60,
            "min_sum_assured": 600_000,
            "max_sum_assured": 50_000_000,
            "policy_terms": [12, 15, 20, 25],
            "ppt_options": [5, 8, 10, 12],
            "waiting_period_days": 0,
            "survival_period_days": 0,
            "fmc_pct": 0.0,
        },
        "clauses": [
            "PART A & B — IRDAI UIN: 122N181V01 | Non-Linked Non-Participating Individual Guaranteed Income & Savings Life Plan.",
            "PART C (GUARANTEED BENEFITS): Accrues Guaranteed Additions @ 6.5% of Annual Premium during PPT, pays Guaranteed Annual Survival Income post-PPT, and 115% of Cumulative Premiums + Accrued Additions at Maturity.",
            "PART D (IRDAI MASTER CIRCULAR OCT 2024 — YEAR-1 SPECIAL SURRENDER VALUE): Policy acquires Special Surrender Value (SSV) immediately upon completion of Policy Year 1 (provided 1st full year premium is paid), discounted at 10-Year G-Sec yield minus 50 bps (6.35% floor). Payable Surrender Value is MAX(GSV, SSV).",
            "PART D SECTION 5 (COMPULSORY POLICY LOAN): Policyholder may avail an instant digital Policy Loan up to 80% of acquired Surrender Value in TCS BaNCS without terminating coverage.",
            "PART E (STATUTORY TAXATION): Individual Non-Linked Savings policy is 0% GST Exempt under Notification No. 16/2025-CTR.",
        ],
    },
    {
        "uin": "122N141V03",
        "name": "Group Credit Protect — Decreasing Term Master Plan",
        "insurer_name": "Aviva / Bharat Life Insurance Co. India Ltd.",
        "category": "CREDIT_LIFE",
        "pdf_filename": "05_IRDAI_122N141V03_Group_Credit_Life_Protect.pdf",
        "extracted_params": {
            "min_entry_age": 18,
            "max_entry_age": 60,
            "min_sum_assured": 100_000,
            "max_sum_assured": 50_000_000,
            "policy_terms": [3, 5, 7, 10, 15, 20],
            "ppt_options": [1, 3, 5, 10],
            "waiting_period_days": 0,
            "survival_period_days": 0,
            "fmc_pct": 0.0,
        },
        "clauses": [
            "PART A & B — IRDAI UIN: 122N141V03 | Non-Linked Non-Participating Group Credit Life Protection Master Plan for Regulated Banks, Housing Finance Companies, and NBFCs.",
            "PART C (DECREASING TERM COVER SCHEDULE): Member Sum Assured tracks the exact Loan Principal Amortization Schedule derived from Loan Principal, Contracted ROI %, and EMI Tenure synchronized from Partner LMS.",
            "PART D (MEMBER CERTIFICATE OF INSURANCE — COI): Each insured borrower receives a standalone Certificate of Insurance (COI) with direct claim settlement rights; excess benefit above outstanding loan balance is paid to member nominee.",
            "PART E (GROUP GST COMPLIANCE — 18%): Unlike individual retail policies, Group Master Credit Life Policies attract 18% GST under prevailing GST Schedule; GST must be itemized transparently on every COI.",
        ],
    },
]

CHANNELS_SEED_DATA: list[dict[str, Any]] = [
    {
        "channel_code": "aggregator",
        "channel_type": "Web Aggregator (B2C Marketplace)",
        "partner_display_name": "PolicyBazaar / PB-Style Web Aggregator",
        "outside_in_source": "Public Quote Comparison Flow (/term-insurance & /ulip-plans) + IRDAI Web Aggregator Regs",
        "auth_protocol": "OAuth2 Client-Credentials + HMAC-SHA256 Webhook Nonce",
        "partner_api_token": "tok_pb_agg_live_9012",
        "kyc_rail": "CKYC Registry Search (PAN + DOB) -> Aadhaar OTP Fallback",
        "payment_rail": "Aggregator PG Split-Settlement + Server Callback HMAC",
        "inferred_partner_stack": "Java 21 Spring WebFlux Microservices + Kafka Quote Fan-out (<150ms SLA)",
        "avg_latency_ms": 38,
    },
    {
        "channel_code": "bancassurance",
        "channel_type": "Bancassurance (Corporate Agent — Bank)",
        "partner_display_name": "Axis / HDFC-Style Tier-1 Private Bank CBS",
        "outside_in_source": "NetBanking / MobileBanking 'One-Click Pre-Approved Life Cover' & Branch RM Assist Journey",
        "auth_protocol": "mTLS + SAML/JWT RM SSO + CBS Lien Verification",
        "partner_api_token": "tok_banca_cbs_live_4418",
        "kyc_rail": "Core Banking CASA Verified KYC Pre-Fill + DPDP Consent Token",
        "payment_rail": "Direct CASA Debit + e-NACH Standing Instruction Mandate",
        "inferred_partner_stack": "Finacle / Flexcube CBS ISO-20022 REST Gateway + Java Enterprise Adapter",
        "avg_latency_ms": 46,
    },
    {
        "channel_code": "nbfc",
        "channel_type": "NBFC Embedded Credit-Life",
        "partner_display_name": "Bajaj / Mahindra-Style Retail Lending LMS",
        "outside_in_source": "Digital Personal/Home Loan Disbursal Checkout — Optional Credit Shield Add-on",
        "auth_protocol": "API Gateway Key + Loan Disbursal Idempotency Key + HMAC",
        "partner_api_token": "tok_nbfc_lms_live_7731",
        "kyc_rail": "LMS Video-KYC / CKYC Inherited Token",
        "payment_rail": "Financed Single/Level Premium Deducted at Loan Disbursal (18% Group GST)",
        "inferred_partner_stack": "FinnOne Neo / Pennant LMS Event Webhook + REST COI Generator",
        "avg_latency_ms": 31,
    },
    {
        "channel_code": "agency",
        "channel_type": "Direct Tied Agency & POSP Field Tablet",
        "partner_display_name": "Insurer Advisor / POSP Assisted Mobility Suite",
        "outside_in_source": "IRDAI Suitability Mandate Flow + Advisor Assisted Tablet Proposal & ACR",
        "auth_protocol": "Advisor IRDAI License Token (SP/POSP Code) + Customer OTP BI e-Sign",
        "partner_api_token": "tok_agency_posp_live_5520",
        "kyc_rail": "Aadhaar e-KYC + PAN NSDL Verification + Agent Confidential Report (ACR)",
        "payment_rail": "UPI Collect Link Sent to Customer Mobile (Zero Cash Acceptance)",
        "inferred_partner_stack": "Offline-First React Native Tablet -> TCS BaNCS Agency BFF REST",
        "avg_latency_ms": 52,
    },
    {
        "channel_code": "d2c",
        "channel_type": "Direct-to-Consumer (Insurer Digital Portal)",
        "partner_display_name": "Insurer Official Direct Web & App (Zero Commission)",
        "outside_in_source": "Direct Online Term/ULIP Buy Flow (6% Direct Rebate / 0% ULIP PAC)",
        "auth_protocol": "First-Party OIDC Session + DPDP Fiduciary Consent Ledger",
        "partner_api_token": "tok_d2c_direct_live_1109",
        "kyc_rail": "DigiLocker Document Pull + ABHA Health ID Medical Sync",
        "payment_rail": "UPI AutoPay Mandate + NetBanking Instant Bind",
        "inferred_partner_stack": "Next.js Edge Storefront -> FastAPI / TCS BaNCS Digital Core",
        "avg_latency_ms": 24,
    },
]


def _write_irdai_pdf(pdf_path: Path, item: dict[str, Any]) -> None:
    if pdf_path.exists() and pdf_path.stat().st_size > 1000:
        return
    c = canvas.Canvas(str(pdf_path), pagesize=A4)
    width, height = A4

    # Page 1: Official IRDAI Customer Information Sheet (CIS) & File-and-Use Header
    c.setFont("Helvetica-Bold", 14)
    c.drawString(45, height - 55, "IRDAI PRODUCT FILING & CUSTOMER INFORMATION SHEET (CIS)")
    c.setFont("Helvetica", 10)
    c.drawString(45, height - 73, f"Insurer: {item['insurer_name']} | IRDAI Reg. No. 122")
    c.setFont("Helvetica-Bold", 12)
    c.drawString(45, height - 95, f"Product Name: {item['name']}   |   UIN: {item['uin']}")
    c.line(45, height - 103, width - 45, height - 103)

    y = height - 128
    params = item["extracted_params"]
    summary_lines = [
        f"Product Category: {item['category']}",
        f"Entry Age Corridor: {params['min_entry_age']} years to {params['max_entry_age']} years",
        f"Sum Assured Range (INR): Rs. {params['min_sum_assured']:,} to Rs. {params['max_sum_assured']:,}",
        f"Allowed Policy Terms (Years): {', '.join(map(str, params['policy_terms']))}",
        f"Premium Paying Terms (Years): {', '.join(map(str, params['ppt_options']))}",
        f"Waiting Period (Days): {params['waiting_period_days']} | Survival Period (Days): {params['survival_period_days']}",
    ]
    c.setFont("Helvetica-Bold", 10)
    c.drawString(45, y, "1. PARAMETER MATRIX (PART B SCHEDULE)")
    y -= 18
    c.setFont("Helvetica", 9.5)
    for line in summary_lines:
        c.drawString(55, y, f"- {line}")
        y -= 15

    y -= 12
    c.setFont("Helvetica-Bold", 10)
    c.drawString(45, y, "2. STATUTORY POLICY WORDINGS & ACTUARIAL SPECIFICATIONS")
    y -= 18
    c.setFont("Helvetica", 9.2)
    for clause in item["clauses"]:
        words = clause.split()
        buf = ""
        for w in words:
            if len(buf) + len(w) + 1 > 92:
                c.drawString(50, y, buf)
                y -= 13
                buf = w
            else:
                buf = f"{buf} {w}".strip()
        if buf:
            c.drawString(50, y, buf)
            y -= 18
        if y < 90:
            c.showPage()
            y = height - 60
            c.setFont("Helvetica", 9.2)

    c.save()


def extract_text_from_pdf(pdf_path: Path) -> str:
    reader = PdfReader(str(pdf_path))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n\n".join(pages).strip()


def _build_channel_openapi_and_mapping(ch: dict[str, Any], active_uins: list[str]) -> tuple[dict[str, Any], dict[str, Any], str]:
    code = ch["channel_code"]
    openapi = {
        "openapi": "3.1.0",
        "info": {
            "title": f"TCS BaNCS Outside-In Adapter — {ch['partner_display_name']}",
            "version": "2026.12.1",
            "x-channel-code": code,
            "x-enabled-uins": active_uins,
        },
        "paths": {
            f"/api/channels/{code}/quote": {"post": {"summary": "Real-time Actuarial Quote & IRDAI BI"}},
            f"/api/channels/{code}/bind": {"post": {"summary": "Zero-Trust STP Underwriting & BaNCS Policy Bind"}},
            f"/api/policies/{{policy_number}}": {"get": {"summary": "Monotonic Guard Protected e-Policy Fetch"}},
        },
    }
    mapping = {
        "partner_inbound_schema": {
            "aggregator": {"leadId": "channel_metadata.lead_id", "panNumber": "pan", "tobaccoUse": "smoker", "coverAmount": "sum_assured"},
            "bancassurance": {"casaAccountNo": "channel_metadata.casa_account", "rmSpCode": "channel_metadata.rm_sp_code", "nachMandateId": "channel_metadata.nach_id"},
            "nbfc": {"loanAccountNumber": "channel_metadata.loan_id", "sanctionedPrincipal": "sum_assured", "interestRateRoi": "loan_interest_rate_pct", "tenureYears": "policy_term_years"},
            "agency": {"advisorSpLicense": "channel_metadata.advisor_code", "suitabilityScore": "channel_metadata.suitability_score", "acrVerified": "channel_metadata.acr_ok"},
            "d2c": {"abhaHealthId": "channel_metadata.abha_id", "digilockerTxn": "kyc_reference", "upiAutopayUmn": "channel_metadata.upi_umn"},
        }.get(code, {}),
        "bancs_core_target": "POST /bancs/v24/new-business/stp-issue",
        "gst_routing": "AUTO_DETECT_16_2025_CTR (0% Retail / 18% Group Credit Life)",
    }
    snippet = f"""// Outside-In TCS BaNCS Channel Hook: {ch['partner_display_name']}
@PostMapping("/channels/{code}/bind")
@PerimeterSentinel(auth = "{ch['auth_protocol']}", dpdpConsentRequired = true)
@VaultMonotonicGuard(tenantScope = "{code}")
public BancsPolicyResponse bindPolicy(@RequestBody PartnerProposalDto dto) {{
    return bancsStpService.issueAcrossUins({active_uins}, dto.toCanonicalBancsRequest());
}}"""
    return openapi, mapping, snippet


async def seed_initial_enterprise_state(db: AsyncSession) -> None:
    """Idempotently generates the 5 IRDAI PDFs and seeds initial products, 5 channels, and Canary vault records."""
    existing_count = (await db.execute(select(ProductFiling))).scalars().all()
    if existing_count:
        return

    active_uins = [item["uin"] for item in SAMPLE_FILINGS_CATALOG]

    # 1. Generate real PDFs, extract text via pypdf, and compile initial 3 products live in BaNCS
    #    while leaving 2 products in STAGED state (or 1-click compilable via Vertex AI!) — wait:
    #    let's pre-compile ALL 5 into LIVE_IN_BANCS AND allow re-compiling any of them or uploading new PDFs live via Vertex AI!
    for item in SAMPLE_FILINGS_CATALOG:
        pdf_path = settings.sample_filings_dir / item["pdf_filename"]
        _write_irdai_pdf(pdf_path, item)
        raw_text = extract_text_from_pdf(pdf_path)

        bundle = compile_bancs_product_bundle(
            uin=item["uin"],
            product_name=item["name"],
            insurer_name=item["insurer_name"],
            category=item["category"],
            extracted_params=item["extracted_params"],
            ai_brd_enrichment={
                "key_extracted_clauses": item["clauses"][:4],
            },
        )
        gst_regime = "GROUP_18_PCT" if item["category"] == "CREDIT_LIFE" else "EXEMPT_0_PCT"
        filing = ProductFiling(
            uin=item["uin"],
            name=item["name"],
            insurer_name=item["insurer_name"],
            category=item["category"],
            gst_regime=gst_regime,
            pdf_filename=item["pdf_filename"],
            raw_pdf_text=raw_text,
            extracted_params=item["extracted_params"],
            brd_document=bundle["brd_document"],
            bancs_workbench_config=bundle["bancs_workbench_config"],
            uat_test_suite=bundle["uat_test_suite"],
            status="LIVE_IN_BANCS",
            uat_pass_rate=bundle["uat_pass_rate"],
            compile_duration_ms=1420,
            compiled_by_model="seed-bootstrap",
        )
        db.add(filing)
        await db.flush()

        for r in bundle["rules"]:
            db.add(
                BancsRuleTable(
                    product_id=filing.id,
                    rule_code=r["rule_code"],
                    rule_domain=r["rule_domain"],
                    expression=r["expression"],
                    action_outcome=r["action_outcome"],
                    source_clause_ref=r["source_clause_ref"],
                    is_immutable=r["is_immutable"],
                )
            )

    # 2. Seed all 5 Outside-In Distribution Channels
    for ch in CHANNELS_SEED_DATA:
        openapi, mapping, snippet = _build_channel_openapi_and_mapping(ch, active_uins)
        db.add(
            ChannelIntegration(
                channel_code=ch["channel_code"],
                channel_type=ch["channel_type"],
                partner_display_name=ch["partner_display_name"],
                outside_in_source=ch["outside_in_source"],
                auth_protocol=ch["auth_protocol"],
                partner_api_token=ch["partner_api_token"],
                kyc_rail=ch["kyc_rail"],
                payment_rail=ch["payment_rail"],
                inferred_partner_stack=ch["inferred_partner_stack"],
                openapi_contract=openapi,
                payload_mapping=mapping,
                adapter_code_snippet=snippet,
                enabled_uins=active_uins,
                status="INTEGRATED",
                avg_latency_ms=ch["avg_latency_ms"],
            )
        )

    # 3. Seed Authentic Policies across Channels + Canary Honeytoken Policy for Cyber Defense!
    seed_policies = [
        PolicyRecord(
            policy_number="POL-BANC-2026-9921",
            proposal_number="PRP-BANC-88210",
            uin="122N153V02",
            product_name="Signature 3D Term Plan — Platinum",
            channel_code="bancassurance",
            customer_name="Rajeshwar Iyer",
            age=34,
            gender="M",
            smoker=False,
            bmi=23.4,
            annual_income=2_400_000,
            pan_masked="ABXXX4821K",
            aadhaar_masked="XXXX-XXXX-7741",
            kyc_reference="CASA-AXIS-9920184",
            dpdp_consent_id="DPDP-2026-BANC-9921",
            sum_assured=20_000_000,
            policy_term_years=30,
            ppt_years=15,
            base_annual_premium=24_890.0,
            emr_loading_pct=0.0,
            gst_rate_pct=0.0,
            gst_amount=0.0,
            total_first_premium=24_890.0,
            underwriting_decision="AUTO_APPROVED_STP",
            medical_requirements=["Scheduled 15-min Video Tele-MER"],
            benefit_illustration_summary={"gst_basis": "0% Exempt (16/2025-CTR)", "death_benefit": 20_000_000},
            channel_metadata={"rm_sp_code": "SP-MUM-4410", "nach_mandate": "NACH-OK-8812"},
            is_canary_honeytoken=False,
        ),
        PolicyRecord(
            policy_number="POL-NBFC-2026-4410",
            proposal_number="PRP-NBFC-31902",
            uin="122N141V03",
            product_name="Group Credit Protect — Decreasing Term Master Plan",
            channel_code="nbfc",
            customer_name="Meenakshi Deshmukh",
            age=38,
            gender="F",
            smoker=False,
            bmi=22.1,
            annual_income=1_800_000,
            pan_masked="CDXXX9104P",
            aadhaar_masked="XXXX-XXXX-3319",
            kyc_reference="CKYC-5009281741",
            dpdp_consent_id="DPDP-2026-NBFC-4410",
            sum_assured=4_500_000,
            policy_term_years=10,
            ppt_years=5,
            base_annual_premium=11_420.0,
            emr_loading_pct=0.0,
            gst_rate_pct=18.0,
            gst_amount=2_055.60,
            total_first_premium=13_475.60,
            underwriting_decision="AUTO_APPROVED_STP",
            medical_requirements=[],
            benefit_illustration_summary={"gst_basis": "18% Group Master Policy GST", "loan_roi_pct": 10.25},
            channel_metadata={"loan_account": "LN-BAJ-778120", "coi_issued": True},
            is_canary_honeytoken=False,
        ),
        PolicyRecord(
            policy_number="POL-CANARY-0001",
            proposal_number="PRP-CANARY-TRAP",
            uin="122L149V02",
            product_name="[DECEPTION VAULT TRAP] HNI Signature ULIP Reserve",
            channel_code="internal_vault_trap",
            customer_name="SENTINEL HONEYTOKEN RECORD",
            age=45,
            gender="M",
            smoker=False,
            bmi=24.0,
            annual_income=50_000_000,
            pan_masked="ZZXXX9999Z",
            aadhaar_masked="XXXX-XXXX-9999",
            kyc_reference="CANARY-CKYC-TRAP",
            dpdp_consent_id="DPDP-CANARY-TRAP",
            sum_assured=100_000_000,
            policy_term_years=20,
            ppt_years=10,
            base_annual_premium=2_500_000.0,
            emr_loading_pct=0.0,
            gst_rate_pct=0.0,
            gst_amount=0.0,
            total_first_premium=2_500_000.0,
            underwriting_decision="DECEPTION_CANARY",
            medical_requirements=[],
            benefit_illustration_summary={"trap": "Triggers instant SOC containment + CERT-In 6hr dossier on read"},
            channel_metadata={"deception_sensor": "ACTIVE"},
            is_canary_honeytoken=True,
        ),
    ]
    for p in seed_policies:
        db.add(p)

    await db.commit()
