"""AI financial explanation service grounded strictly in deterministic engine outputs."""

import json

from app.models.business import Business
from app.models.scenario import BusinessEvent, Scenario
from app.prompts.financial_explanation import FINANCIAL_EXPLANATION_SYSTEM_PROMPT
from app.schemas.scenario import AIExplanation
from app.services.ai.base import AIProvider


def explain_scenario_results(
    provider: AIProvider,
    business: Business,
    event: BusinessEvent,
    scenario: Scenario,
) -> AIExplanation:
    """Generate a structured explanation strictly from calculated scenario metrics."""
    base = scenario.baseline_results
    stress = scenario.scenario_results

    # Send only aggregated calculated figures & assumptions (no raw ledger rows)
    payload = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "industry": business.industry,
            "currency": business.currency,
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

    user_prompt = (
        "Explain the following deterministic cash-flow simulation results. "
        "Cite only the numbers, dates, and assumptions present in this JSON:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=FINANCIAL_EXPLANATION_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=AIExplanation,
    )
