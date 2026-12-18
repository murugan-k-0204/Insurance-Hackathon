from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Float, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models import utcnow


class AdapterProductSpec(Base):
    __tablename__ = "adapter_product_specs"

    spec_id: Mapped[str] = mapped_column(String(48), primary_key=True)
    product_type: Mapped[str] = mapped_column(String(24), index=True)
    product_name: Mapped[str] = mapped_column(String(200))
    uin: Mapped[str | None] = mapped_column(String(40), nullable=True)
    source_pdf: Mapped[str] = mapped_column(String(255))
    rules_hash: Mapped[str] = mapped_column(String(64))
    spec: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    stats: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    evidence: Mapped[list[Any]] = mapped_column(JSONB, default=list)
    agent_run: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AdapterChannelSpec(Base):
    __tablename__ = "adapter_channel_specs"

    channel_code: Mapped[str] = mapped_column(String(32), primary_key=True)
    spec_url: Mapped[str] = mapped_column(String(400))
    spec_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    raw_spec: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    parsed: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    consent: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AdapterBuild(Base):
    __tablename__ = "adapter_builds"

    adapter_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    spec_id: Mapped[str] = mapped_column(String(48), index=True)
    channel_code: Mapped[str] = mapped_column(String(32), index=True)
    product_type: Mapped[str] = mapped_column(String(24), index=True)
    status: Mapped[str] = mapped_column(String(24), default="MAPPED")
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    rules_hash: Mapped[str] = mapped_column(String(64))
    mapping: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    files: Mapped[list[Any] | None] = mapped_column(JSONB, nullable=True)
    test: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    deployment: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AdapterTestRun(Base):
    __tablename__ = "adapter_test_runs"

    test_run_id: Mapped[str] = mapped_column(String(48), primary_key=True)
    adapter_id: Mapped[str] = mapped_column(String(64), index=True)
    channel_code: Mapped[str] = mapped_column(String(32))
    product_type: Mapped[str] = mapped_column(String(24))
    source: Mapped[str] = mapped_column(String(24))  # TESTER_AGENT | LAUNCHER | CONSOLE
    total: Mapped[int] = mapped_column(Integer, default=0)
    passed: Mapped[int] = mapped_column(Integer, default=0)
    failed: Mapped[int] = mapped_column(Integer, default=0)
    pass_rate: Mapped[float] = mapped_column(Float, default=0.0)
    cases: Mapped[list[Any]] = mapped_column(JSONB, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class AdapterIntegrityEvent(Base):
    __tablename__ = "adapter_integrity_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    agent: Mapped[str] = mapped_column(String(48))
    action: Mapped[str] = mapped_column(String(40))
    target: Mapped[str] = mapped_column(String(80))
    rules_hash: Mapped[str] = mapped_column(String(64))
    outcome: Mapped[str] = mapped_column(String(16))  # OK | BLOCKED | MISMATCH
    detail: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
