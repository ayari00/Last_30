"""AI financial explanation and scenario trajectory service grounded in calculated outputs."""

import json

from app.models.business import Business
from app.models.scenario import BusinessEvent, Scenario
from app.prompts.financial_explanation import FINANCIAL_EXPLANATION_SYSTEM_PROMPT
from app.schemas.scenario import (
    AIExplanation,
    AIScenarioBundle,
    ScenarioSensitivityBand,
)
from app.services.ai.base import AIProvider
from app.services.ai.radar_advisor import _select_chart_checkpoints


def _build_explanation_payload(
    business: Business,
    event: BusinessEvent,
    scenario: Scenario,
    sensitivity: ScenarioSensitivityBand | None = None,
) -> dict[str, object]:
    base = scenario.baseline_results
    stress = scenario.scenario_results
    payload: dict[str, object] = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "currency": business.currency,
            "notes": business.notes,
        },
        "scenario_name": scenario.scenario_name,
        "horizon_days": scenario.horizon_days,
        "event": {
            "event_type": event.event_type,
            "description": event.description,
            "parameters": event.parameters,
        },
        "baseline_summary": {
            "starting_cash": base.get("starting_cash"),
            "ending_cash": base.get("ending_cash"),
            "lowest_cash": base.get("lowest_cash"),
            "lowest_cash_date": base.get("lowest_cash_date"),
            "first_shortfall_date": base.get("first_shortfall_date"),
            "total_expected_inflows": base.get("total_expected_inflows"),
            "total_expected_outflows": base.get("total_expected_outflows"),
        },
        "stressed_summary": {
            "starting_cash": stress.get("starting_cash"),
            "ending_cash": stress.get("ending_cash"),
            "lowest_cash": stress.get("lowest_cash"),
            "lowest_cash_date": stress.get("lowest_cash_date"),
            "first_shortfall_date": stress.get("first_shortfall_date"),
            "total_expected_inflows": stress.get("total_expected_inflows"),
            "total_expected_outflows": stress.get("total_expected_outflows"),
        },
        "assumptions": scenario.assumptions,
    }
    if sensitivity is not None:
        payload["monte_carlo_sensitivity"] = sensitivity.model_dump(mode="json")
    return payload


def explain_scenario_results(
    provider: AIProvider,
    business: Business,
    event: BusinessEvent,
    scenario: Scenario,
) -> AIExplanation:
    """Generate a structured explanation strictly from calculated scenario metrics."""
    payload = _build_explanation_payload(business, event, scenario)
    user_prompt = (
        "Explain the following scenario simulation results in plain everyday business English. "
        "Cite only the numbers, dates, and assumptions present in this JSON:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=FINANCIAL_EXPLANATION_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=AIExplanation,
    )


def generate_direct_ai_scenario_bundle(
    provider: AIProvider,
    business: Business,
    event: BusinessEvent,
    scenario: Scenario,
    sensitivity: ScenarioSensitivityBand | None = None,
) -> AIScenarioBundle:
    """Generate deep AI scenario analysis plus AI trajectory checkpoints grounded in simulation math."""
    base_pts = scenario.baseline_results.get("projection", [])
    stress_pts = scenario.scenario_results.get("projection", [])
    labels = [str(p.get("period_label", "")) for p in base_pts if p.get("period_label")]
    checkpoints = _select_chart_checkpoints(labels, max_points=11)

    stress_by_label = {str(p.get("period_label", "")): p for p in stress_pts}
    base_by_label = {str(p.get("period_label", "")): p for p in base_pts}
    checkpoint_baseline = [
        {
            "period_label": lbl,
            "baseline_ending_cash": base_by_label.get(lbl, {}).get("ending_cash"),
            "stressed_ending_cash": stress_by_label.get(lbl, {}).get("ending_cash"),
            "monte_carlo_p10": stress_by_label.get(lbl, {}).get("confidence_low"),
            "monte_carlo_p90": stress_by_label.get(lbl, {}).get("confidence_high"),
        }
        for lbl in checkpoints
    ]

    payload = _build_explanation_payload(business, event, scenario, sensitivity=sensitivity)
    payload["checkpoint_series"] = checkpoint_baseline

    system_prompt = (
        FINANCIAL_EXPLANATION_SYSTEM_PROMPT
        + "\nAdditional requirement for ai_graph_points: return one entry for EVERY item in "
        "checkpoint_series in exact order with period_label, baseline_cash, stressed_cash, "
        "low_cash (downside risk bound aligned with Monte Carlo P10 and cascading pressure), and "
        "high_cash (upside recovery bound aligned with Monte Carlo P90)."
    )
    user_prompt = (
        "Analyze this What-if stress test, Monte Carlo sensitivity range, and checkpoint trajectory. "
        "Return both the deep AI explanation (risk_severity, graph_insight, cascading_effects, "
        "mitigation_actions, pressure_timing, why_it_matters) and ai_graph_points:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_model=AIScenarioBundle,
    )
