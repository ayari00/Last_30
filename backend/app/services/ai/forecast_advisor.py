"""AI-assisted cash-flow forecasting review service."""

import json

from app.models.business import Business
from app.prompts.forecast_review import FORECAST_REVIEW_SYSTEM_PROMPT
from app.schemas.ai_assist import AIForecastReview
from app.schemas.financial import CashFlowResponse, FinancialSummaryResponse
from app.services.ai.base import AIProvider


def generate_forecast_ai_review(
    provider: AIProvider,
    business: Business,
    summary: FinancialSummaryResponse,
    cash_flow: CashFlowResponse,
) -> AIForecastReview:
    """Review deterministic cash-flow projections and walk-forward backtest results with AI."""
    # Summarize projection without dumping overly verbose daily arrays
    notable_points = [
        {
            "period": p.period_label,
            "starting_cash": str(p.starting_cash),
            "inflows": str(p.expected_inflows),
            "outflows": str(p.expected_outflows),
            "ending_cash": str(p.ending_cash),
            "inflow_sources": {k: str(v) for k, v in p.inflow_sources.items()},
            "outflow_sources": {k: str(v) for k, v in p.outflow_sources.items()},
        }
        for p in cash_flow.projection
        if p.expected_inflows > 0 or p.expected_outflows > 0
    ]

    payload = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "industry": business.industry,
            "currency": business.currency,
        },
        "data_coverage": summary.data_coverage.model_dump(mode="json"),
        "monthly_trends": [m.model_dump(mode="json") for m in cash_flow.monthly_trends[-6:]],
        "forecast_summary": {
            "horizon_days": cash_flow.horizon_days,
            "step": cash_flow.step,
            "current_cash_balance": str(cash_flow.current_cash_balance),
            "projected_ending_cash": str(cash_flow.projected_ending_cash),
            "lowest_projected_cash": str(cash_flow.lowest_projected_cash),
            "lowest_cash_date": (
                cash_flow.lowest_cash_date.isoformat() if cash_flow.lowest_cash_date else None
            ),
            "first_shortfall_date": (
                cash_flow.first_shortfall_date.isoformat()
                if cash_flow.first_shortfall_date
                else None
            ),
            "assumptions": cash_flow.assumptions,
            "forecast_evaluation": cash_flow.forecast_evaluation.model_dump(mode="json"),
        },
        "active_cash_events_in_horizon": notable_points[:25],
    }

    user_prompt = (
        "Review this deterministic cash-flow forecast, monthly history, and out-of-sample "
        "evaluation. Provide a concise reliability and timing assessment grounded ONLY in this JSON:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=FORECAST_REVIEW_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=AIForecastReview,
    )
