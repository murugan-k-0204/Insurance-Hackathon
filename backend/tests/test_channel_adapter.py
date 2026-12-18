"""BaNCS Distribution Channel Adapter — agent pipeline regression tests (no network, no LLM).

Specs Creator → (consent) channel spec → Mapper → Adapter Coder → Tester, in-process.
"""
from __future__ import annotations

import glob
import shutil
from pathlib import Path

import pytest

from app.channel_adapter.codegen_agent import load_adapter, run_codegen
from app.channel_adapter.integrity import rules_hash as compute_rules_hash
from app.channel_adapter.mapper_agent import run_mapper
from app.channel_adapter.settings import GENERATED_DIR
from app.channel_adapter.spec_fetcher import fetch_channel_spec
from app.channel_adapter.specs_agent import run_specs_agent
from app.channel_adapter.tester_agent import run_tester

BACKEND = Path(__file__).resolve().parents[1]
PDFS = {"TERM": "01_*.pdf", "ULIP": "03_*.pdf", "RETIREMENT": "06_*.pdf"}


async def _spec(pt: str) -> dict:
    path = Path(glob.glob(str(BACKEND / "sample_filings" / PDFS[pt]))[0])
    r = await run_specs_agent(path.read_bytes(), path.name, pt, use_llm=False)
    return {**r["spec"], "spec_id": r["spec_id"]}


@pytest.mark.asyncio
@pytest.mark.parametrize("pt,channel", [("TERM", "policybazaar"), ("ULIP", "bancassurance"), ("RETIREMENT", "acko")])
async def test_agent_pipeline_builds_verified_adapter(pt: str, channel: str):
    spec = await _spec(pt)
    assert spec["product"]["product_type"] == pt
    rules_hash_before = compute_rules_hash(spec)

    cs = await fetch_channel_spec(channel)
    mapping = await run_mapper(spec, cs)
    assert mapping["stats"]["coverage_pct"] >= 95
    assert mapping["stats"]["mean_confidence"] >= 0.85

    aid = f"ADP-{channel.upper()}-{pt}-pytest"
    try:
        gen = await run_codegen(adapter_id=aid, spec=spec, channel_spec=cs, mapping=mapping, use_llm=False)
        assert gen["rules_verified"] is True
        mod = load_adapter(aid)
        assert mod.verify_rules() is True

        # Product rules are read-only inside generated code
        with pytest.raises(TypeError):
            mod.PRODUCT_RULES["tampered"] = True  # type: ignore[index]

        result = run_tester(adapter_id=aid, spec=spec, channel_spec=cs, mapping=mapping, module=mod)
        s = result["summary"]
        assert s["failed"] == 0 and s["passed"] == s["total"] >= 10
        assert result["confidence"]["score"] >= 90
    finally:
        shutil.rmtree(GENERATED_DIR / aid, ignore_errors=True)

    # No agent overwrote the locked product rules
    assert compute_rules_hash(spec) == rules_hash_before
