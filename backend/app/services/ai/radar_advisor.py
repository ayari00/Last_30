"""AI-assisted Business Resilience Radar briefing service."""

import json

from app.models.business import Business
from app.prompts.radar_analysis import RADAR_ANALYSIS_SYSTEM_PROMPT
from app.schemas.ai_assist import AIRadarBrief, AIScenarioSuggestionsResponse
from app.schemas.financial import CashFlowResponse, FinancialSummaryResponse, RisksResponse
from app.services.ai.base import AIProvider


def generate_radar_ai_brief(
    provider: AIProvider,
    business: Business,
    summary: FinancialSummaryResponse,
    cash_flow: CashFlowResponse,
    risks: RisksResponse,
) -> AIRadarBrief:
    """Synthesize deterministic Radar summary, projection, and risk alerts via AIProvider."""
    payload = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "industry": business.industry,
            "currency": business.currency,
        },
        "financial_summary": {
            "as_of_date": summary.as_of_date.isoformat(),
            "current_cash_balance": str(summary.current_cash_balance),
            "net_realized_cash_flow": str(summary.net_realized_cash_flow),
            "realized_income": str(summary.realized_income),
            "realized_expenses": str(summary.realized_expenses),
            "upcoming_obligations_30d": str(summary.upcoming_obligations_30d),
            "upcoming_obligations_90d": str(summary.upcoming_obligations_90d),
            "outstanding_receivables": str(summary.outstanding_receivables),
            "overdue_receivables": str(summary.overdue_receivables),
            "outstanding_payables": str(summary.outstanding_payables),
            "estimated_runway_days": summary.estimated_runway_days,
            "runway_status": summary.runway_status,
            "data_coverage": summary.data_coverage.model_dump(mode="json"),
        },
        "projection_overview": {
            "horizon_days": cash_flow.horizon_days,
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
        },
        "risk_alerts": [alert.model_dump(mode="json") for alert in risks.alerts],
        "statistical_anomalies_count": len(risks.anomalies),
    }

    user_prompt = (
        "Analyze this business's current financial resilience and generate an executive brief "
        "plus 2-3 tailored what-if scenario prompts grounded strictly in this JSON:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=RADAR_ANALYSIS_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=AIRadarBrief,
    )


def generate_scenario_suggestions(
    provider: AIProvider,
    business: Business,
    summary: FinancialSummaryResponse,
    risks: RisksResponse,
    counterparties: list[str],
) -> AIScenarioSuggestionsResponse:
    """Generate tailored What-if Decision Lab prompts from real business metrics and risks."""
    payload = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "industry": business.industry,
            "currency": business.currency,
        },
        "current_cash_balance": str(summary.current_cash_balance),
        "upcoming_obligations_30d": str(summary.upcoming_obligations_30d),
        "outstanding_receivables": str(summary.outstanding_receivables),
        "known_counterparties": counterparties[:10],
        "active_risk_alerts": [
            {"title": a.title, "severity": a.severity, "evidence": a.evidence}
            for a in risks.alerts
        ],
    }

    user_prompt = (
        "Suggest 3 realistic what-if stress-test prompts for this business based ONLY on the "
        "data below. Each prompt must be written in natural language ready to run in the What-if Decision Lab:\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=(
            "You are a scenario strategist for LAST 30. Suggest 3 realistic, specific what-if "
            "stress tests grounded in the business's real metrics, counterparties, and risk alerts. "
            "Never fabricate historical facts. Return ONLY JSON matching the schema."
        ),
        user_prompt=user_prompt,
        response_model=AIScenarioSuggestionsResponse,
    )
