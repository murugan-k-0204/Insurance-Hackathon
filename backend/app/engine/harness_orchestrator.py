from __future__ import annotations

import asyncio
import json
import time
import uuid
from typing import Any, Callable

import google.auth
import google.auth.transport.requests
from deepseek_harness import DeepSeekHarness

from app.config import settings
from app.engine.actuarial import determine_gst_rate, generate_benefit_illustration
from app.engine.cyber_guards import Layer2VaultMonotonicGuard
from app.engine.underwriting import evaluate_underwriting


class VertexDeepSeekHarnessRuntime:
    """
    Production Agentic Runtime bridging MIT-licensed `deepseek-harness` (`DeepSeekHarness`)
    with Google Cloud Vertex AI (`google/gemini-3-flash-preview` on `gc-hh-secops-pjnp-tempno`).
    Every tool invocation passes through `Layer2VaultMonotonicGuard` before execution.
    """

    def __init__(self) -> None:
        self._creds = None
        self._base_url = (
            f"https://aiplatform.googleapis.com/v1beta1/projects/{settings.gcp_project_id}"
            f"/locations/{settings.vertex_location}/endpoints/openapi"
        )
        self._model_id = f"google/{settings.vertex_model}"

    def _get_fresh_token(self) -> str:
        if self._creds is None:
            self._creds, _ = google.auth.default(
                scopes=["https://www.googleapis.com/auth/cloud-platform"],
                quota_project_id=settings.gcp_quota_project_id,
            )
        if not self._creds.valid or self._creds.expired or not self._creds.token:
            self._creds.refresh(google.auth.transport.requests.Request())
        return str(self._creds.token)

    def _run_sync_loop(
        self,
        *,
        agent_name: str,
        system_prompt: str,
        user_prompt: str,
        tools_spec: list[dict[str, Any]],
        tool_handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]],
        max_turns: int = 4,
    ) -> dict[str, Any]:
        started = time.perf_counter()
        run_id = f"DSH-{uuid.uuid4().hex[:10].upper()}"
        tool_executions: list[dict[str, Any]] = []
        reasoning_steps: list[str] = []
        total_prompt_tokens = 0
        total_completion_tokens = 0

        try:
            token = self._get_fresh_token()
            harness = DeepSeekHarness(
                api_key=token,
                base_url=self._base_url,
                salvage_tool_calls=True,
                normalize_cache_fields=True,
                warn_on_missing_reasoning=False,
            )

            messages: list[dict[str, Any]] = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ]

            final_text = ""
            for step_idx in range(max_turns):
                call_kwargs: dict[str, Any] = {
                    "model": self._model_id,
                    "messages": messages,
                }
                if tools_spec:
                    call_kwargs["tools"] = tools_spec

                resp = harness.chat(**call_kwargs)
                usage = resp.get("usage") or {}
                total_prompt_tokens += int(usage.get("prompt_tokens", 0))
                total_completion_tokens += int(usage.get("completion_tokens", 0))
                reasoning_toks = int((usage.get("completion_tokens_details") or {}).get("reasoning_tokens", 0))

                msg = resp.get("message") or {}
                tool_calls = msg.get("tool_calls") or []

                if not tool_calls:
                    final_text = str(msg.get("content") or "").strip()
                    reasoning_steps.append(
                        f"Step {step_idx + 1}: Synthesized final structured output ({reasoning_toks} Vertex reasoning tokens)."
                    )
                    break

                # Preserve raw message dict (including Google Gemini 3 thought_signature in extra_content)
                raw_obj = resp.get("raw")
                if raw_obj is not None and hasattr(raw_obj, "choices") and raw_obj.choices:
                    raw_msg_dict = raw_obj.choices[0].message.model_dump(exclude_none=True)
                    messages.append(raw_msg_dict)
                else:
                    messages.append(msg)

                for tc in tool_calls:
                    fn = tc.get("function") or {}
                    t_name = str(fn.get("name") or "")
                    raw_args = fn.get("arguments") or "{}"
                    try:
                        parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
                    except Exception:
                        parsed_args = {}

                    # Enforce Layer 2 Monotonic ToolGuard before executing tool body!
                    guard_check = Layer2VaultMonotonicGuard.verify_tool_invocation(t_name, parsed_args, caller_scope=agent_name)
                    if not guard_check["allowed"]:
                        t_result = {"error": "MONOTONIC_GUARD_DENIED", "reason": guard_check["reason"]}
                        verdict = "MONOTONIC_DENY"
                    elif t_name in tool_handlers:
                        t_result = tool_handlers[t_name](parsed_args)
                        verdict = "ALLOWED"
                    else:
                        t_result = {"error": f"Unknown tool '{t_name}'"}
                        verdict = "UNKNOWN_TOOL"

                    tool_executions.append(
                        {
                            "step": step_idx + 1,
                            "tool_name": t_name,
                            "arguments": parsed_args,
                            "guard_verdict": verdict,
                            "result_preview": str(t_result)[:280],
                        }
                    )
                    reasoning_steps.append(
                        f"Step {step_idx + 1}: Invoked `{t_name}` via Agentic Runtime [Guard={verdict}] ({reasoning_toks} reasoning tokens)."
                    )
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": tc.get("id"),
                            "name": t_name,
                            "content": json.dumps(t_result),
                        }
                    )

            elapsed_ms = int((time.perf_counter() - started) * 1000)
            return {
                "run_id": run_id,
                "agent_name": agent_name,
                "model_id": self._model_id,
                "harness_engine": "bancs-agentic-runtime",
                "final_text": final_text,
                "tool_executions": tool_executions,
                "reasoning_steps": reasoning_steps,
                "prompt_tokens": total_prompt_tokens,
                "completion_tokens": total_completion_tokens,
                "latency_ms": elapsed_ms,
                "status": "COMPLETED",
            }
        except Exception as exc:
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            return {
                "run_id": run_id,
                "agent_name": agent_name,
                "model_id": f"{self._model_id} (deterministic-failover)",
                "harness_engine": "bancs-agentic-runtime + deterministic-core",
                "final_text": "",
                "tool_executions": tool_executions,
                "reasoning_steps": reasoning_steps + [f"Fallback engaged due to transient upstream error: {type(exc).__name__}"],
                "prompt_tokens": total_prompt_tokens,
                "completion_tokens": total_completion_tokens,
                "latency_ms": elapsed_ms,
                "status": "COMPLETED_WITH_FALLBACK",
            }

    async def execute_agent(
        self,
        *,
        agent_name: str,
        system_prompt: str,
        user_prompt: str,
        tools_spec: list[dict[str, Any]] | None = None,
        tool_handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] | None = None,
        max_turns: int = 4,
    ) -> dict[str, Any]:
        return await asyncio.to_thread(
            self._run_sync_loop,
            agent_name=agent_name,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            tools_spec=tools_spec or [],
            tool_handlers=tool_handlers or {},
            max_turns=max_turns,
        )


harness_runtime = VertexDeepSeekHarnessRuntime()


def _extract_json_object(text: str) -> dict[str, Any]:
    if not text:
        return {}
    cleaned = text.strip()
    if "```" in cleaned:
        parts = cleaned.split("```")
        for chunk in parts:
            c = chunk.strip()
            if c.startswith("json"):
                c = c[4:].strip()
            if c.startswith("{") and c.endswith("}"):
                try:
                    return json.loads(c)
                except Exception:
                    pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(cleaned[start : end + 1])
        except Exception:
            return {}
    return {}


async def run_zero_brd_product_compilation_agent(
    *,
    uin: str,
    product_name: str,
    category: str,
    raw_pdf_text: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Runs `IRDAI_ZeroBRD_Architect` on DeepSeekHarness + Vertex AI to parse the raw IRDAI PDF text,
    call actuarial & GST verification tools, and emit structured product specs & BRD clauses.
    """
    tools_spec = [
        {
            "type": "function",
            "function": {
                "name": "verify_statutory_gst_regime",
                "description": "Verify Indian GST rate under Notification 16/2025-CTR for a given product category.",
                "parameters": {
                    "type": "object",
                    "properties": {"category": {"type": "string", "description": "TERM, CRITICAL_ILLNESS, ULIP, SAVINGS, or CREDIT_LIFE"}},
                    "required": ["category"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "probe_actuarial_sample_quote",
                "description": "Run a sample IALM 2012-14 actuarial quote & Benefit Illustration check before finalizing BRD.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "age": {"type": "integer"},
                        "sum_assured": {"type": "number"},
                        "policy_term_years": {"type": "integer"},
                    },
                    "required": ["age", "sum_assured", "policy_term_years"],
                },
            },
        },
    ]

    tool_handlers = {
        "verify_statutory_gst_regime": lambda args: determine_gst_rate(str(args.get("category", category)), "d2c"),
        "probe_actuarial_sample_quote": lambda args: {
            "sample_base_premium": generate_benefit_illustration(
                uin=uin,
                product_name=product_name,
                category=category,
                age=int(args.get("age", 35)),
                gender="M",
                smoker=False,
                sum_assured=float(args.get("sum_assured", 5_000_000)),
                annual_premium=150_000.0 if category.upper() in {"ULIP", "SAVINGS"} else None,
                policy_term_years=int(args.get("policy_term_years", 20)),
                ppt_years=10,
            )["base_annual_premium"],
            "mortality_basis": "IALM_2012_14_ULTIMATE",
        },
    }

    system_prompt = (
        "You are IRDAI_ZeroBRD_Architect running on the BaNCS Velocity agentic runtime for TCS BaNCS Insurance. "
        "First call `verify_statutory_gst_regime` and `probe_actuarial_sample_quote` to ground statutory tax and pricing math. "
        "Then return ONLY a strict JSON object with keys: "
        "`min_entry_age` (int), `max_entry_age` (int), `min_sum_assured` (number), `max_sum_assured` (number), "
        "`policy_terms` (array of ints), `ppt_options` (array of ints), `waiting_period_days` (int), `survival_period_days` (int), "
        "`fmc_pct` (number), `executive_intent` (string), "
        "`functional_requirements` (array of 4 objects with `req_id`, `title`, `clause_source`, `specification`), "
        "`key_extracted_clauses` (array of 4 concise strings quoting real rules from the filing)."
    )

    user_prompt = (
        f"Ingest this IRDAI Product Filing and synthesize Zero-BRD parameters for TCS BaNCS.\n"
        f"UIN: {uin}\nProduct Name: {product_name}\nCategory: {category}\n\n"
        f"--- RAW FILING DOCUMENT EXCERPT ---\n{raw_pdf_text[:5500]}"
    )

    run_meta = await harness_runtime.execute_agent(
        agent_name="IRDAI_ZeroBRD_Architect",
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        tools_spec=tools_spec,
        tool_handlers=tool_handlers,
        max_turns=4,
    )
    parsed = _extract_json_object(run_meta.get("final_text", ""))
    return parsed, run_meta


async def run_outside_in_channel_integrator_agent(
    *,
    channel_code: str,
    partner_display_name: str,
    outside_in_source: str,
    inferred_partner_stack: str,
    kyc_rail: str,
    payment_rail: str,
    active_uins: list[str],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Runs `Partner_Channel_Integrator` on DeepSeekHarness + Vertex AI to study the partner's
    public journey ("outside-in") and synthesize the integration contract & adapter strategy.
    """
    system_prompt = (
        "You are Partner_Channel_Integrator running on the BaNCS Velocity agentic runtime for TCS BaNCS. "
        "Analyze the external partner distribution channel from the outside-in and return ONLY a JSON object with keys: "
        "`integration_summary` (string), `outside_in_observations` (array of 3 strings), "
        "`sla_budget_ms` (int), `security_controls` (array of 3 strings)."
    )
    user_prompt = (
        f"Synthesize TCS BaNCS Outside-In Channel Integration Adapter for:\n"
        f"Channel: {channel_code} ({partner_display_name})\n"
        f"Public Observation Source: {outside_in_source}\n"
        f"Inferred Partner Tech Stack: {inferred_partner_stack}\n"
        f"KYC Rail: {kyc_rail} | Payment Rail: {payment_rail}\n"
        f"Target IRDAI UINs to expose: {', '.join(active_uins)}"
    )
    run_meta = await harness_runtime.execute_agent(
        agent_name="Partner_Channel_Integrator",
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        max_turns=2,
    )
    parsed = _extract_json_object(run_meta.get("final_text", ""))
    return parsed, run_meta


async def run_underwriter_narrative_agent(
    *,
    product_name: str,
    uin: str,
    applicant_summary: dict[str, Any],
    uw_result: dict[str, Any],
    bi_summary: dict[str, Any],
) -> tuple[str, dict[str, Any]]:
    """Generates concise Chief Underwriter & Actuarial sign-off memo via DeepSeekHarness + Vertex AI."""
    system_prompt = (
        "You are BaNCS_Chief_Underwriter_Agent running on the BaNCS Velocity agentic runtime. "
        "Write a crisp 3-sentence executive underwriting & statutory compliance memo in plain English citing exact ₹ figures, "
        "BMI/EMR findings, and applicable Indian GST / IRDAI Benefit Illustration compliance. No markdown headings."
    )
    user_prompt = json.dumps(
        {
            "product": f"{product_name} ({uin})",
            "applicant": applicant_summary,
            "underwriting_grid_output": uw_result,
            "pricing_and_gst": {
                "sum_assured": bi_summary["sum_assured"],
                "base_annual_premium": bi_summary["base_annual_premium"],
                "gst_rate_pct": bi_summary["gst_rate_pct"],
                "total_first_year_payable": bi_summary["total_first_year_payable"],
            },
        }
    )
    run_meta = await harness_runtime.execute_agent(
        agent_name="BaNCS_Chief_Underwriter",
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        max_turns=1,
    )
    memo = run_meta.get("final_text", "").strip()
    if not memo:
        memo = (
            f"Proposal evaluated under {product_name} ({uin}) with decision {uw_result['decision']} "
            f"(BMI {uw_result['bmi']}, EMR +{uw_result['emr_loading_pct']}%). "
            f"First-year payable premium is ₹{bi_summary['total_first_year_payable']:,.2f} "
            f"at {bi_summary['gst_rate_pct']}% statutory GST under Notification 16/2025-CTR."
        )
    return memo, run_meta
