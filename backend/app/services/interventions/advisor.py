"""AI strategy proposal and comparison service for Intervention Comparator."""

import json

from app.models.business import Business
from app.models.intervention import Intervention
from app.models.obligation import FinancialObligation
from app.models.scenario import BusinessEvent, Scenario
from app.models.transaction import Transaction
from app.prompts.intervention_comparison import INTERVENTION_COMPARISON_SYSTEM_PROMPT
from app.schemas.intervention import (
    AIInterventionRecommendation,
    AIProposedInterventionSpec,
    AIProposedStrategyPlan,
)
from app.services.ai.base import AIProvider
from app.services.interventions.library import list_intervention_catalog


def propose_ai_interventions(
    provider: AIProvider,
    business: Business,
    event: BusinessEvent,
    scenario: Scenario,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
) -> list[AIProposedInterventionSpec]:
    """Ask AI to design 3-4 tailored corrective strategies + combined survival bundle from real business data."""
    customers = sorted(
        {tx.counterparty.strip() for tx in transactions if tx.counterparty and tx.transaction_type == "income"}
        | {ob.counterparty.strip() for ob in obligations if ob.counterparty and ob.obligation_type == "receivable"}
    )
    suppliers = sorted(
        {tx.counterparty.strip() for tx in transactions if tx.counterparty and tx.transaction_type == "expense"}
        | {ob.counterparty.strip() for ob in obligations if ob.counterparty and ob.obligation_type == "payable"}
    )
    categories = sorted(
        {tx.category for tx in transactions if tx.category}
        | {ob.category for ob in obligations if ob.category}
    )
    unpaid_items = [
        {
            "description": tx.description,
            "direction": "inflow" if tx.transaction_type == "income" else "outflow",
            "amount": str(tx.amount),
            "due_date": (tx.due_date or tx.transaction_date).isoformat(),
            "counterparty": tx.counterparty,
            "category": tx.category,
            "status": tx.payment_status,
        }
        for tx in transactions
        if tx.payment_status != "paid"
    ] + [
        {
            "description": ob.description,
            "direction": "inflow" if ob.obligation_type == "receivable" else "outflow",
            "amount": str(ob.amount),
            "due_date": ob.due_date.isoformat(),
            "counterparty": ob.counterparty,
            "category": ob.category,
            "status": ob.status,
        }
        for ob in obligations
        if ob.status != "paid"
    ]

    stress = scenario.scenario_results
    base = scenario.baseline_results
    catalog_summary = [
        {
            "intervention_type": item.intervention_type,
            "label": item.label,
            "supports_days_shifted": item.supports_days_shifted,
            "supports_percentage": item.supports_percentage,
            "supports_fixed_amount": item.supports_fixed_amount,
            "supports_target_counterparty": item.supports_target_counterparty,
            "supports_target_category": item.supports_target_category,
        }
        for item in list_intervention_catalog()
    ]

    payload = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "currency": business.currency,
            "notes": business.notes,
        },
        "stressed_scenario": {
            "scenario_name": scenario.scenario_name,
            "event_type": event.event_type,
            "description": event.description,
            "horizon_days": scenario.horizon_days,
            "baseline_ending_cash": base.get("ending_cash"),
            "stressed_ending_cash": stress.get("ending_cash"),
            "stressed_lowest_cash": stress.get("lowest_cash"),
            "stressed_first_shortfall_date": stress.get("first_shortfall_date"),
        },
        "known_customers": customers[:15],
        "known_suppliers": suppliers[:15],
        "known_categories": categories[:15],
        "unpaid_or_past_due_items": unpaid_items[:15],
        "available_intervention_types": catalog_summary,
    }

    system_prompt = (
        "You are an intelligent financial turnaround planner for AHEAD. "
        "Design 4 realistic, tailored corrective cash-flow strategies for this stressed scenario: "
        "3 targeted single-action options matched to the business's real suppliers, customers, and costs, "
        "plus 1 synergistic 'combined_bundle' (with 2-3 bundle_actions) that maximizes cash survival.\n\n"
        "STRICT PARAMETER RULES:\n"
        "- 'delay_supplier_payment' / 'postpone_planned_purchase': set days_shifted (1-90), optional target_counterparty/target_category.\n"
        "- 'request_customer_advance' / 'accelerate_invoice_collection': set percentage (5-80), advance_offset_days (1-15), optional target_counterparty.\n"
        "- 'reduce_discretionary_expenses' / 'adjust_operational_spending': set percentage (5-50) or fixed_amount (>0), optional target_category.\n"
        "- 'explore_short_term_financing': set fixed_amount (>0), advance_offset_days (1-14), financing_cost_pct (0-15).\n"
        "- 'combined_bundle': set parameters.intervention_type='combined_bundle' AND provide bundle_actions (2-3 valid actions).\n"
        "- Never invent fake counterparty names; only use names from known_customers/known_suppliers or leave null.\n"
        "Output ONLY valid JSON matching the schema."
    )

    user_prompt = (
        "Generate 4 optimal tailored intervention strategies for this business and scenario:\n\n"
        + json.dumps(payload, indent=2)
    )

    plan = provider.generate_structured_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_model=AIProposedStrategyPlan,
    )
    return plan.strategies[:5]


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
            "currency": business.currency,
            "notes": business.notes,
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
                "action_timeline": item.calculated_results.get("action_timeline", []),
                "trade_offs": item.trade_offs,
                "assumptions": item.calculated_results["assumptions"],
            }
            for item in interventions
        ],
    }

    user_prompt = (
        "Compare all calculated interventions and produce the executive recommendation, graph reading, "
        "survival verdict, trade-off analysis, and chronological execution steps:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=INTERVENTION_COMPARISON_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=AIInterventionRecommendation,
    )
