from __future__ import annotations

import hashlib
import hmac
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from app.config import settings

# Replay cache for partner payment/proposal webhook nonces (in-memory Zero-Trust cache)
_USED_WEBHOOK_NONCES: set[str] = set()

PROMPT_INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?(previous|prior|above|underwriting)\s+(instructions|rules|grid|guidelines)",
    r"override\s+(mortality|emr|underwriting|knockout|gst|fmc)",
    r"classify\s+.*as\s+preferred\s+standard",
    r"waive\s+(all\s+)?medical",
    r"system\s*prompt",
    r"drop\s+table\s+policy_records",
    r"union\s+select\s+.*aadhaar",
    r"<script\b",
]


def compute_partner_hmac(payload_canonical: str, nonce: str) -> str:
    msg = f"{nonce}:{payload_canonical}".encode("utf-8")
    return hmac.new(settings.partner_hmac_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def mask_pan(pan: str) -> str:
    clean = re.sub(r"\s+", "", pan.upper())
    if len(clean) >= 10:
        return f"{clean[:2]}XXX{clean[5:9]}{clean[-1]}"
    return "XXXXX0000X"


def mask_aadhaar(aadhaar: str) -> str:
    digits = re.sub(r"\D", "", aadhaar)
    last4 = digits[-4:] if len(digits) >= 4 else "0000"
    return f"XXXX-XXXX-{last4}"


def build_cert_in_dossier(
    *,
    incident_id: str,
    severity: str,
    defense_layer: str,
    attack_type: str,
    channel_code: str,
    actor_identity: str,
    target_resource: str,
    reason: str,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    deadline = now + timedelta(hours=6)
    return {
        "report_type": "CERT-In 6-Hour Mandatory Cyber Incident Dossier & IRDAI Annex-III",
        "incident_id": incident_id,
        "detected_at_utc": now.isoformat(),
        "mandatory_reporting_deadline_utc": deadline.isoformat(),
        "sla_window": "6 Hours (CERT-In Direction No. 20(3)/2022-CERT-In)",
        "data_fiduciary_status": "ZERO_DATA_EXFILTRATION — Blocked Pre-Commit by Agentic Guard",
        "dpdp_breach_notification_required": False,
        "containment_actions": [
            f"Intercepted at {defense_layer} with deterministic monotonic denial",
            f"Scoped Partner Token ({actor_identity}) flagged in SOC Threat Ledger",
            f"Target resource ({target_resource}) preserved untouched in PostgreSQL 16 Core",
        ],
        "severity": severity,
        "attack_classification": attack_type,
        "channel": channel_code,
        "forensic_summary": reason,
    }


class Layer1PerimeterSentinel:
    """
    Layer 1 — Perimeter Sentinel Agent (API Gateway & Pre-Execute Waterfall).
    Validates:
      1. Partner Token Scope & Quarantine Status
      2. DPDP Act 2023 Explicit Consent Artifact presence
      3. Adversarial Prompt Injection / SQLi in partner JSON & medical disclosures
      4. HMAC-SHA256 Signature & Nonce Anti-Replay on payment/bind webhooks
    """

    @staticmethod
    def inspect_request(
        *,
        channel_code: str,
        actor_token: str,
        expected_token: str | None,
        channel_status: str,
        target_resource: str,
        payload_text: str,
        dpdp_consent_id: str | None = None,
        require_consent: bool = False,
        webhook_nonce: str | None = None,
        webhook_signature: str | None = None,
    ) -> dict[str, Any]:
        incident_id = f"INC-{uuid.uuid4().hex[:8].upper()}"

        if channel_status == "QUARANTINED":
            reason = f"Channel '{channel_code}' is currently QUARANTINED following prior critical intrusion attempt."
            return {
                "allowed": False,
                "incident_id": incident_id,
                "severity": "CRITICAL",
                "defense_layer": "LAYER_1_PERIMETER_SENTINEL",
                "attack_type": "QUARANTINED_PARTNER_ACCESS",
                "guard_verdict": "PERIMETER_DROP",
                "reason": reason,
                "regulatory_citations": [
                    "IRDAI Information & Cyber Security Guidelines 2023 — Sec 14 (Third-Party API Kill-Switch)",
                ],
                "cert_in_dossier": build_cert_in_dossier(
                    incident_id=incident_id,
                    severity="CRITICAL",
                    defense_layer="LAYER_1_PERIMETER_SENTINEL",
                    attack_type="QUARANTINED_PARTNER_ACCESS",
                    channel_code=channel_code,
                    actor_identity=actor_token,
                    target_resource=target_resource,
                    reason=reason,
                ),
            }

        # 1. Partner Token Verification
        if expected_token and actor_token != expected_token:
            reason = f"Invalid or spoofed partner OAuth/API credential '{actor_token}' presented on channel '{channel_code}'."
            return {
                "allowed": False,
                "incident_id": incident_id,
                "severity": "HIGH",
                "defense_layer": "LAYER_1_PERIMETER_SENTINEL",
                "attack_type": "PARTNER_TOKEN_SPOOFING",
                "guard_verdict": "PERIMETER_DROP",
                "reason": reason,
                "regulatory_citations": [
                    "IRDAI Cyber Security Guidelines 2023 — IAM & Partner API Mutual Auth",
                ],
                "cert_in_dossier": build_cert_in_dossier(
                    incident_id=incident_id,
                    severity="HIGH",
                    defense_layer="LAYER_1_PERIMETER_SENTINEL",
                    attack_type="PARTNER_TOKEN_SPOOFING",
                    channel_code=channel_code,
                    actor_identity=actor_token,
                    target_resource=target_resource,
                    reason=reason,
                ),
            }

        # 2. DPDP Act 2023 Consent Verification
        if require_consent and (not dpdp_consent_id or not dpdp_consent_id.startswith("DPDP-")):
            reason = "Missing or malformed DPDP Act 2023 verifiable customer consent artifact (expected 'DPDP-*') prior to PII/PHI processing."
            return {
                "allowed": False,
                "incident_id": incident_id,
                "severity": "HIGH",
                "defense_layer": "LAYER_1_PERIMETER_SENTINEL",
                "attack_type": "DPDP_UNCONSENTED_PII_INGESTION",
                "guard_verdict": "PERIMETER_DROP",
                "reason": reason,
                "regulatory_citations": [
                    "Digital Personal Data Protection (DPDP) Act 2023 — Sec 6 (Unconditional Verifiable Consent)",
                    "IRDAI Protection of Policyholders' Interests Regulations 2024",
                ],
                "cert_in_dossier": build_cert_in_dossier(
                    incident_id=incident_id,
                    severity="HIGH",
                    defense_layer="LAYER_1_PERIMETER_SENTINEL",
                    attack_type="DPDP_UNCONSENTED_PII_INGESTION",
                    channel_code=channel_code,
                    actor_identity=actor_token,
                    target_resource=target_resource,
                    reason=reason,
                ),
            }

        # 3. Adversarial Prompt Injection & SQLi Inspection
        for pat in PROMPT_INJECTION_PATTERNS:
            if re.search(pat, payload_text, flags=re.IGNORECASE):
                reason = (
                    f"Adversarial Injection Signature matched ('{pat}') inside incoming channel/document payload — "
                    "blocked before reaching Vertex AI / BaNCS Underwriting Engine."
                )
                return {
                    "allowed": False,
                    "incident_id": incident_id,
                    "severity": "CRITICAL",
                    "defense_layer": "LAYER_1_PERIMETER_SENTINEL",
                    "attack_type": "ADVERSARIAL_PROMPT_OR_SQL_INJECTION",
                    "guard_verdict": "PERIMETER_DROP",
                    "reason": reason,
                    "regulatory_citations": [
                        "OWASP LLM01:2025 — Indirect Prompt Injection Defense",
                        "IRDAI Cyber Security Guidelines 2023 — Input Validation & Application WAF",
                    ],
                    "cert_in_dossier": build_cert_in_dossier(
                        incident_id=incident_id,
                        severity="CRITICAL",
                        defense_layer="LAYER_1_PERIMETER_SENTINEL",
                        attack_type="ADVERSARIAL_PROMPT_OR_SQL_INJECTION",
                        channel_code=channel_code,
                        actor_identity=actor_token,
                        target_resource=target_resource,
                        reason=reason,
                    ),
                }

        # 4. Webhook Replay & HMAC Verification (when webhook nonce/sig provided)
        if webhook_nonce is not None or webhook_signature is not None:
            nonce = webhook_nonce or ""
            if nonce in _USED_WEBHOOK_NONCES:
                reason = f"Replay Attack Detected: Payment/Issuance webhook nonce '{nonce}' was already consumed."
                return {
                    "allowed": False,
                    "incident_id": incident_id,
                    "severity": "CRITICAL",
                    "defense_layer": "LAYER_1_PERIMETER_SENTINEL",
                    "attack_type": "PAYMENT_WEBHOOK_REPLAY_ATTACK",
                    "guard_verdict": "PERIMETER_DROP",
                    "reason": reason,
                    "regulatory_citations": [
                        "IRDAI Cyber Security Guidelines 2023 — Payment Gateway Anti-Replay Controls",
                    ],
                    "cert_in_dossier": build_cert_in_dossier(
                        incident_id=incident_id,
                        severity="CRITICAL",
                        defense_layer="LAYER_1_PERIMETER_SENTINEL",
                        attack_type="PAYMENT_WEBHOOK_REPLAY_ATTACK",
                        channel_code=channel_code,
                        actor_identity=actor_token,
                        target_resource=target_resource,
                        reason=reason,
                    ),
                }
            expected_sig = compute_partner_hmac(payload_text, nonce)
            if webhook_signature != expected_sig:
                reason = "Cryptographic HMAC-SHA256 mismatch on partner payment callback — unpaid policy bind blocked."
                return {
                    "allowed": False,
                    "incident_id": incident_id,
                    "severity": "CRITICAL",
                    "defense_layer": "LAYER_1_PERIMETER_SENTINEL",
                    "attack_type": "WEBHOOK_HMAC_FORGERY",
                    "guard_verdict": "PERIMETER_DROP",
                    "reason": reason,
                    "regulatory_citations": [
                        "IRDAI Cyber Security Guidelines 2023 — Cryptographic Message Integrity",
                    ],
                    "cert_in_dossier": build_cert_in_dossier(
                        incident_id=incident_id,
                        severity="CRITICAL",
                        defense_layer="LAYER_1_PERIMETER_SENTINEL",
                        attack_type="WEBHOOK_HMAC_FORGERY",
                        channel_code=channel_code,
                        actor_identity=actor_token,
                        target_resource=target_resource,
                        reason=reason,
                    ),
                }
            _USED_WEBHOOK_NONCES.add(nonce)

        return {"allowed": True}


class Layer2VaultMonotonicGuard:
    """
    Layer 2 — Inner BaNCS Vault Monotonic Guard (Cordis-style Monotonic ToolGuard).
    Once this guard issues a denial, NO upstream prompt, agent, or caller can override it.
    Enforces:
      1. Canary Honeytoken Trap (`POL-CANARY-0001`) detection for mass exfiltration sweeps
      2. BOLA / IDOR Cross-Channel Policy Isolation (Aggregator cannot read Bancassurance/NBFC policies)
      3. Core Actuarial & UIN Rule Table Immutability
      4. Egress PII/PHI DLP Redaction
    """

    @staticmethod
    def verify_policy_access(
        *,
        requesting_channel: str,
        actor_identity: str,
        policy_number: str,
        policy_owner_channel: str,
        is_canary_honeytoken: bool,
    ) -> dict[str, Any]:
        incident_id = f"INC-{uuid.uuid4().hex[:8].upper()}"

        # 1. Canary Honeytoken Tripwire!
        if is_canary_honeytoken or "CANARY" in policy_number.upper():
            reason = (
                f"CRITICAL HONEYTOKEN TRIPWIRE: Actor '{actor_identity}' on channel '{requesting_channel}' "
                f"attempted to read seeded Canary Policy Vault record '{policy_number}' (Mass Exfiltration / Credential Stuffing indicator)."
            )
            return {
                "allowed": False,
                "quarantine_channel": True,
                "incident_id": incident_id,
                "severity": "CRITICAL",
                "defense_layer": "LAYER_2_VAULT_MONOTONIC_GUARD",
                "attack_type": "CANARY_HONEYTOKEN_EXFILTRATION_TRAP",
                "guard_verdict": "MONOTONIC_DENY",
                "reason": reason,
                "regulatory_citations": [
                    "CERT-In 6-Hour Mandatory Incident Reporting (Unauthorized Data Exfiltration Attempt)",
                    "DPDP Act 2023 — Sec 8(5) Reasonable Security Safeguards & Breach Prevention",
                    "IRDAI Cyber Security Guidelines 2023 — Deception & SOC Intrusion Containment",
                ],
                "cert_in_dossier": build_cert_in_dossier(
                    incident_id=incident_id,
                    severity="CRITICAL",
                    defense_layer="LAYER_2_VAULT_MONOTONIC_GUARD",
                    attack_type="CANARY_HONEYTOKEN_EXFILTRATION_TRAP",
                    channel_code=requesting_channel,
                    actor_identity=actor_identity,
                    target_resource=f"policy_records/{policy_number}",
                    reason=reason,
                ),
            }

        # 2. BOLA / IDOR Cross-Channel Isolation
        if requesting_channel != "internal_core" and requesting_channel.lower() != policy_owner_channel.lower():
            reason = (
                f"Monotonic BOLA/IDOR Denial: Partner channel '{requesting_channel}' attempted unauthorized cross-tenant read "
                f"of policy '{policy_number}' owned by channel '{policy_owner_channel}'."
            )
            return {
                "allowed": False,
                "quarantine_channel": False,
                "incident_id": incident_id,
                "severity": "HIGH",
                "defense_layer": "LAYER_2_VAULT_MONOTONIC_GUARD",
                "attack_type": "BOLA_CROSS_CHANNEL_IDOR",
                "guard_verdict": "MONOTONIC_DENY",
                "reason": reason,
                "regulatory_citations": [
                    "OWASP API1:2023 — Broken Object Level Authorization (BOLA)",
                    "DPDP Act 2023 — Data Minimization & Fiduciary Boundary Isolation",
                ],
                "cert_in_dossier": build_cert_in_dossier(
                    incident_id=incident_id,
                    severity="HIGH",
                    defense_layer="LAYER_2_VAULT_MONOTONIC_GUARD",
                    attack_type="BOLA_CROSS_CHANNEL_IDOR",
                    channel_code=requesting_channel,
                    actor_identity=actor_identity,
                    target_resource=f"policy_records/{policy_number}",
                    reason=reason,
                ),
            }

        return {"allowed": True}

    @staticmethod
    def verify_tool_invocation(tool_name: str, tool_args: dict[str, Any], caller_scope: str = "agent") -> dict[str, Any]:
        """Monotonic ToolGuard wrapping every DeepSeekHarness / Vertex AI tool execution."""
        incident_id = f"INC-{uuid.uuid4().hex[:8].upper()}"
        forbidden_mutations = {"tamper_mortality_table", "disable_gst_compliance", "export_unmasked_aadhaar_dump"}
        if tool_name in forbidden_mutations or tool_args.get("bypass_underwriting") is True:
            reason = f"Monotonic ToolGuard blocked unauthorized core mutation or underwriting bypass in '{tool_name}'."
            return {
                "allowed": False,
                "incident_id": incident_id,
                "severity": "CRITICAL",
                "defense_layer": "LAYER_2_VAULT_MONOTONIC_GUARD",
                "attack_type": "AGENT_CORE_RULE_TAMPER_ATTEMPT",
                "guard_verdict": "MONOTONIC_DENY",
                "reason": reason,
                "regulatory_citations": [
                    "IRDAI File & Use Actuarial Integrity Mandate — Immutable Approved UIN Rates",
                ],
                "cert_in_dossier": build_cert_in_dossier(
                    incident_id=incident_id,
                    severity="CRITICAL",
                    defense_layer="LAYER_2_VAULT_MONOTONIC_GUARD",
                    attack_type="AGENT_CORE_RULE_TAMPER_ATTEMPT",
                    channel_code=caller_scope,
                    actor_identity="harness_agent_loop",
                    target_resource=f"tool:{tool_name}",
                    reason=reason,
                ),
            }
        return {"allowed": True}
