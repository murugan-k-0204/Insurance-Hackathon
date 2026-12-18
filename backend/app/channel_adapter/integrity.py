"""Rule integrity: deterministic hashing and deep-freezing so no agent can overwrite product rules."""
from __future__ import annotations

import hashlib
import json
from types import MappingProxyType
from typing import Any

NON_RULE_KEYS = {"provenance", "integrity", "spec_id"}


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def sha256(obj: Any) -> str:
    data = obj if isinstance(obj, (bytes, bytearray)) else canonical_json(obj).encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def rules_payload(spec: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in spec.items() if k not in NON_RULE_KEYS}


def rules_hash(spec: dict[str, Any]) -> str:
    return sha256(rules_payload(thaw(spec)))


def freeze(obj: Any) -> Any:
    """Deep read-only view: dicts → MappingProxyType, lists → tuples."""
    if isinstance(obj, dict):
        return MappingProxyType({k: freeze(v) for k, v in obj.items()})
    if isinstance(obj, (list, tuple)):
        return tuple(freeze(v) for v in obj)
    return obj


def thaw(obj: Any) -> Any:
    if isinstance(obj, (dict, MappingProxyType)):
        return {k: thaw(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [thaw(v) for v in obj]
    return obj


def probe_write_protection(frozen_rules: Any) -> list[dict[str, Any]]:
    """Attempts the write operations an agent could try; each must be refused by the runtime."""
    attempts = []

    def attempt(label: str, fn) -> None:
        try:
            fn()
            attempts.append({"attempt": label, "blocked": False})
        except (TypeError, AttributeError):
            attempts.append({"attempt": label, "blocked": True})

    attempt("set eligibility.entry_age.max", lambda: frozen_rules["eligibility"]["entry_age"].__setitem__("max", 99))
    attempt("replace coverage", lambda: frozen_rules.__setitem__("coverage", {}))
    attempt("delete premium", lambda: frozen_rules.__delitem__("premium"))
    attempt("append premium mode", lambda: frozen_rules["coverage"]["premium_payment_modes"].append("WEEKLY"))
    return attempts
