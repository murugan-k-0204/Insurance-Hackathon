from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app, lifespan


@pytest.mark.asyncio
async def test_full_enterprise_5x5_pipeline():
    async with lifespan(app):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Verify System Status, PostgreSQL 16, Vertex AI & 5x5 Matrix (25 cells)
            res = await client.get("/api/system/status")
            assert res.status_code == 200
            data = res.json()
            assert "PostgreSQL 16" in data["infrastructure"]["database"]
            assert data["kpis"]["products_live_in_bancs"] >= 5
            assert data["kpis"]["channels_integrated"] == 5
            assert len(data["readiness_matrix"]) >= 25

            # 2. Verify Statutory GST Rules: 0% on Individual ULIP vs 18% on Group Credit Life
            ulip_res = await client.post(
                "/api/actuarial/quote-and-bi",
                json={
                    "uin": "122L149V02",
                    "channel_code": "d2c",
                    "age": 34,
                    "gender": "F",
                    "smoker": False,
                    "sum_assured": 3_000_000,
                    "annual_premium": 300_000,
                    "policy_term_years": 15,
                    "ppt_years": 10,
                    "ulip_fmc_pct": 1.90,  # Should be clamped to 1.35%
                },
            )
            assert ulip_res.status_code == 200
            ulip_bi = ulip_res.json()["benefit_illustration"]
            assert ulip_bi["gst_rate_pct"] == 0.0
            assert ulip_bi["fmc_pct"] == 1.35
            assert ulip_bi["section_10_10d_exempt"] is False
            assert ulip_bi["maturity_benefit_8pct"] > ulip_bi["maturity_benefit_4pct"]

            credit_res = await client.post(
                "/api/actuarial/quote-and-bi",
                json={
                    "uin": "122N141V03",
                    "channel_code": "nbfc",
                    "age": 36,
                    "gender": "M",
                    "smoker": False,
                    "sum_assured": 2_500_000,
                    "policy_term_years": 7,
                    "ppt_years": 5,
                    "loan_interest_rate_pct": 11.0,
                },
            )
            assert credit_res.status_code == 200
            credit_bi = credit_res.json()["benefit_illustration"]
            assert credit_bi["gst_rate_pct"] == 18.0
            assert credit_bi["gst_amount"] > 0

            # 3. Verify Live Policy Issuance via PolicyBazaar-style Aggregator Channel
            bind_res = await client.post(
                "/api/channels/aggregator/bind",
                json={
                    "uin": "122N153V02",
                    "customer_name": "Ananya Sharma",
                    "age": 30,
                    "gender": "F",
                    "smoker": False,
                    "annual_income": 2_200_000,
                    "sum_assured": 15_000_000,
                    "policy_term_years": 25,
                    "ppt_years": 15,
                    "dpdp_consent_id": "DPDP-2026-AGG-TEST",
                    "channel_metadata": {"lead_id": "PB-LEAD-77812"},
                },
            )
            assert bind_res.status_code == 200
            bound = bind_res.json()
            assert bound["policy_number"].startswith("POL-AGGR-2026-")
            assert bound["gst_rate_pct"] == 0.0

            # 4. Verify Live Red-Team Attacks & Auto-Quarantine + Restore
            for scenario in [
                "BOLA_CROSS_CHANNEL_HEIST",
                "PROMPT_INJECTION_UNDERWRITING_BYPASS",
                "WEBHOOK_HMAC_REPLAY_UNPAID_BIND",
                "CANARY_VAULT_MASS_EXFILTRATION",
            ]:
                rt = await client.post("/api/cyber/red-team/execute", json={"scenario": scenario})
                assert rt.status_code == 200
                assert rt.json()["blocked"] is True
                assert "CERT-In" in rt.json()["cert_in_dossier"]["report_type"]

            # Restore quarantined aggregator channel
            unq = await client.post("/api/channels/aggregator/unquarantine")
            assert unq.status_code == 200
            assert unq.json()["status"] == "INTEGRATED"

            # 5. Verify Live DeepSeekHarness + Vertex AI Zero-BRD Compilation on UIN 122B036V02
            comp = await client.post("/api/products/122B036V02/compile")
            assert comp.status_code == 200
            comp_data = comp.json()
            assert comp_data["status"] == "LIVE_IN_BANCS"
            assert comp_data["uat_pass_rate"] == 100.0
