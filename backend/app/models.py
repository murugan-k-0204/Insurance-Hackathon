from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ProductFiling(Base):
    """IRDAI Product Filing ingested via Zero-BRD Architect & compiled into TCS BaNCS."""

    __tablename__ = "product_filings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    uin: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    insurer_name: Mapped[str] = mapped_column(String(120), default="Aviva / Bharat Life Assurance Co. Ltd.")
    category: Mapped[str] = mapped_column(String(64), nullable=False)  # TERM, CRITICAL_ILLNESS, ULIP, SAVINGS, CREDIT_LIFE
    gst_regime: Mapped[str] = mapped_column(String(64), nullable=False)  # EXEMPT_0_PCT or GROUP_18_PCT
    pdf_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    raw_pdf_text: Mapped[str] = mapped_column(Text, nullable=False)
    extracted_params: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    brd_document: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    bancs_workbench_config: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    uat_test_suite: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    status: Mapped[str] = mapped_column(String(32), default="STAGED")  # STAGED, COMPILED, LIVE_IN_BANCS
    uat_pass_rate: Mapped[float] = mapped_column(Float, default=0.0)
    compile_duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    compiled_by_model: Mapped[str] = mapped_column(String(80), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    rules: Mapped[list["BancsRuleTable"]] = relationship(
        "BancsRuleTable", back_populates="product", cascade="all, delete-orphan"
    )


class BancsRuleTable(Base):
    """Executable TCS BaNCS Product Workbench AST & Decision Table rules."""

    __tablename__ = "bancs_rule_tables"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("product_filings.id", ondelete="CASCADE"), index=True)
    rule_code: Mapped[str] = mapped_column(String(64), nullable=False)
    rule_domain: Mapped[str] = mapped_column(String(48), nullable=False)  # ELIGIBILITY, MORTALITY, UNDERWRITING, SURRENDER, TAX_GST
    expression: Mapped[str] = mapped_column(Text, nullable=False)
    action_outcome: Mapped[str] = mapped_column(Text, nullable=False)
    source_clause_ref: Mapped[str] = mapped_column(String(180), nullable=False)
    is_immutable: Mapped[bool] = mapped_column(Boolean, default=True)

    product: Mapped["ProductFiling"] = relationship("ProductFiling", back_populates="rules")


class ChannelIntegration(Base):
    """Outside-In 5-Channel Distribution Partner Adapters hooked to TCS BaNCS."""

    __tablename__ = "channel_integrations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    channel_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    channel_type: Mapped[str] = mapped_column(String(64), nullable=False)
    partner_display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    outside_in_source: Mapped[str] = mapped_column(String(200), nullable=False)
    auth_protocol: Mapped[str] = mapped_column(String(120), nullable=False)
    partner_api_token: Mapped[str] = mapped_column(String(120), nullable=False)
    kyc_rail: Mapped[str] = mapped_column(String(80), nullable=False)
    payment_rail: Mapped[str] = mapped_column(String(80), nullable=False)
    inferred_partner_stack: Mapped[str] = mapped_column(String(120), nullable=False)
    openapi_contract: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    payload_mapping: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    adapter_code_snippet: Mapped[str] = mapped_column(Text, default="")
    enabled_uins: Mapped[list[str]] = mapped_column(JSONB, default=list)
    status: Mapped[str] = mapped_column(String(32), default="DISCOVERED")  # DISCOVERED, INTEGRATED, QUARANTINED
    avg_latency_ms: Mapped[int] = mapped_column(Integer, default=42)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PolicyRecord(Base):
    """Live Policies bound into TCS BaNCS PostgreSQL Core across all 5 channels."""

    __tablename__ = "policy_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    policy_number: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    proposal_number: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    uin: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    product_name: Mapped[str] = mapped_column(String(180), nullable=False)
    channel_code: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    customer_name: Mapped[str] = mapped_column(String(140), nullable=False)
    age: Mapped[int] = mapped_column(Integer, nullable=False)
    gender: Mapped[str] = mapped_column(String(16), nullable=False)
    smoker: Mapped[bool] = mapped_column(Boolean, default=False)
    bmi: Mapped[float] = mapped_column(Float, default=22.5)
    annual_income: Mapped[float] = mapped_column(Float, nullable=False)
    pan_masked: Mapped[str] = mapped_column(String(24), nullable=False)
    aadhaar_masked: Mapped[str] = mapped_column(String(24), nullable=False)
    kyc_reference: Mapped[str] = mapped_column(String(80), nullable=False)
    dpdp_consent_id: Mapped[str] = mapped_column(String(80), nullable=False)
    sum_assured: Mapped[float] = mapped_column(Float, nullable=False)
    policy_term_years: Mapped[int] = mapped_column(Integer, nullable=False)
    ppt_years: Mapped[int] = mapped_column(Integer, nullable=False)
    base_annual_premium: Mapped[float] = mapped_column(Float, nullable=False)
    emr_loading_pct: Mapped[float] = mapped_column(Float, default=0.0)
    gst_rate_pct: Mapped[float] = mapped_column(Float, default=0.0)
    gst_amount: Mapped[float] = mapped_column(Float, default=0.0)
    total_first_premium: Mapped[float] = mapped_column(Float, nullable=False)
    underwriting_decision: Mapped[str] = mapped_column(String(48), nullable=False)  # AUTO_APPROVED, RATED_UP_APPROVED, MEDICAL_REFERRAL
    medical_requirements: Mapped[list[str]] = mapped_column(JSONB, default=list)
    benefit_illustration_summary: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    channel_metadata: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    is_canary_honeytoken: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(32), default="IN_FORCE")
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class HarnessRunLog(Base):
    """Audit trail of DeepSeek Harness + Vertex AI agent executions."""

    __tablename__ = "harness_run_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    agent_name: Mapped[str] = mapped_column(String(80), nullable=False)
    workflow_stage: Mapped[str] = mapped_column(String(64), nullable=False)
    model_id: Mapped[str] = mapped_column(String(80), nullable=False)
    harness_engine: Mapped[str] = mapped_column(String(80), default="bancs-agentic-runtime")
    input_summary: Mapped[str] = mapped_column(Text, nullable=False)
    tool_executions: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
    reasoning_steps: Mapped[list[str]] = mapped_column(JSONB, default=list)
    output_summary: Mapped[str] = mapped_column(Text, default="")
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(32), default="COMPLETED")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CyberSecurityEvent(Base):
    """Dual-Layer Perimeter Sentinel + Inner BaNCS Monotonic Vault Guard ledger."""

    __tablename__ = "cyber_security_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    severity: Mapped[str] = mapped_column(String(24), nullable=False)  # CRITICAL, HIGH, MEDIUM, INFO
    defense_layer: Mapped[str] = mapped_column(String(64), nullable=False)  # LAYER_1_PERIMETER_SENTINEL, LAYER_2_VAULT_MONOTONIC_GUARD
    attack_type: Mapped[str] = mapped_column(String(80), nullable=False)
    channel_code: Mapped[str] = mapped_column(String(32), nullable=False)
    target_resource: Mapped[str] = mapped_column(String(160), nullable=False)
    actor_identity: Mapped[str] = mapped_column(String(120), nullable=False)
    payload_excerpt: Mapped[str] = mapped_column(Text, nullable=False)
    guard_verdict: Mapped[str] = mapped_column(String(32), nullable=False)  # MONOTONIC_DENY, PERIMETER_DROP, DLP_REDACTED, ALLOWED
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    regulatory_citations: Mapped[list[str]] = mapped_column(JSONB, default=list)
    cert_in_dossier: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
