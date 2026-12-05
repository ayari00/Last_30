"""AI recommendation service comparing calculated intervention results."""

import json

from app.models.business import Business
from app.models.intervention import Intervention
from app.models.scenario import BusinessEvent, Scenario
from app.prompts.intervention_comparison import INTERVENTION_COMPARISON_SYSTEM_PROMPT
from app.schemas.intervention import AIInterventionRecommendation
from app.services.ai.base import AIProvider


def compare_interventions_with_ai(
    provider: AIProvider,
    business: Business,
    event: BusinessEvent,
    scenario: Scenario,
    interventions: list[Intervention],
) -> AIInterventionRecommendation:
    """Compare simulated interventions strictly from calculated metrics and trade-offs."""
    base = scenario.baseline_results
    stress = scenario.scenario_results

    payload = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "industry": business.industry,
            "currency": business.currency,
        },
        "scenario": {
            "name": scenario.scenario_name,
            "horizon_days": scenario.horizon_days,
            "event_type": event.event_type,
            "event_description": event.description,
            "baseline_ending_cash": base.get("ending_cash"),
            "baseline_lowest_cash": base.get("lowest_cash"),
            "stressed_ending_cash": stress.get("ending_cash"),
            "stressed_lowest_cash": stress.get("lowest_cash"),
            "stressed_first_shortfall_date": stress.get("first_shortfall_date"),
        },
        "interventions": [
            {
                "name": item.name,
                "intervention_type": item.intervention_type,
                "parameters": item.parameters,
                "ending_cash": item.calculated_results["projection_metrics"]["ending_cash"],
                "lowest_cash": item.calculated_results["projection_metrics"]["lowest_cash"],
                "first_shortfall_date": item.calculated_results["projection_metrics"]["first_shortfall_date"],
                "impact": item.calculated_results["impact"],
                "trade_offs": item.trade_offs,
                "assumptions": item.calculated_results["assumptions"],
            }
            for item in interventions
        ],
    }

    user_prompt = (
        "Compare the following calculated interventions and explain the strongest option under "
        "current assumptions, numerical reasons, trade-offs, and any missing information:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=INTERVENTION_COMPARISON_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=AIInterventionRecommendation,
    )
