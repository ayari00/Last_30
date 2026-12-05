"""AI-assisted Business Resilience Radar briefing service."""

import json

from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.prompts.radar_analysis import RADAR_ANALYSIS_SYSTEM_PROMPT
from app.schemas.ai_assist import (
    AIRadarBrief,
    AIRadarDashboardResponse,
    AIScenarioSuggestionsResponse,
)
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


def _select_chart_checkpoints(labels: list[str], max_points: int = 11) -> list[str]:
    if len(labels) <= max_points:
        return labels
    step_idx = (len(labels) - 1) / float(max_points - 1)
    indices = sorted({0, len(labels) - 1, *(round(i * step_idx) for i in range(max_points))})
    return [labels[i] for i in indices]


def generate_radar_ai_dashboard(
    provider: AIProvider,
    business: Business,
    summary: FinancialSummaryResponse,
    cash_flow: CashFlowResponse,
    risks: RisksResponse,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
) -> AIRadarDashboardResponse:
    """Generate AI cash-flow forecast points, chart explanations, risk commentary, and stress tests."""
    target_labels = _select_chart_checkpoints([p.period_label for p in cash_flow.projection])

    unpaid_items = [
        {
            "description": tx.description,
            "direction": "customer_owes_you" if tx.transaction_type == "income" else "you_owe_supplier",
            "amount": str(tx.amount),
            "due_date": (tx.due_date or tx.transaction_date).isoformat(),
            "counterparty": tx.counterparty,
            "status": tx.payment_status,
        }
        for tx in transactions
        if tx.payment_status != "paid"
    ] + [
        {
            "description": ob.description,
            "direction": "customer_owes_you" if ob.obligation_type == "receivable" else "you_owe_supplier",
            "amount": str(ob.amount),
            "due_date": ob.due_date.isoformat(),
            "counterparty": ob.counterparty,
            "status": ob.status,
        }
        for ob in obligations
        if ob.status != "paid"
    ]

    recent_transactions = [
        {
            "date": tx.transaction_date.isoformat(),
            "due_date": tx.due_date.isoformat() if tx.due_date else None,
            "type": tx.transaction_type,
            "category": tx.category,
            "amount": str(tx.amount),
            "description": tx.description,
            "counterparty": tx.counterparty,
            "status": tx.payment_status,
            "is_estimate": tx.is_estimate,
        }
        for tx in transactions[-20:]
    ]

    payload = {
        "business": {
            "name": business.name,
            "business_type": business.business_type,
            "industry": business.industry,
            "currency": business.currency,
            "opening_cash_balance": str(business.opening_cash_balance),
            "notes": business.notes,
        },
        "as_of_date": summary.as_of_date.isoformat(),
        "horizon_days": cash_flow.horizon_days,
        "cash_on_hand": str(summary.current_cash_balance),
        "net_cash_flow": str(summary.net_realized_cash_flow),
        "paid_income_total": str(summary.realized_income),
        "paid_expenses_total": str(summary.realized_expenses),
        "unpaid_customer_invoices_total": str(summary.outstanding_receivables),
        "past_due_customer_invoices_total": str(summary.overdue_receivables),
        "unpaid_supplier_bills_total": str(summary.outstanding_payables),
        "past_due_supplier_bills_total": str(summary.overdue_payables),
        "upcoming_bills_30d": str(summary.upcoming_obligations_30d),
        "upcoming_bills_90d": str(summary.upcoming_obligations_90d),
        "monthly_trends": [
            {
                "month": m.month,
                "actual_income": str(m.actual_income),
                "actual_expenses": str(m.actual_expenses),
                "net_cash": str(m.actual_income - m.actual_expenses),
            }
            for m in cash_flow.monthly_trends
        ],
        "unpaid_or_past_due_items": unpaid_items[:20],
        "recent_transactions": recent_transactions,
        "detected_signals": [
            {"id": a.id, "title": a.title, "severity": a.severity, "evidence": a.evidence}
            for a in risks.alerts
        ],
        "statistical_outliers": [
            {
                "date": anom.transaction_date.isoformat(),
                "description": anom.description,
                "amount": str(anom.amount),
                "note": anom.deviation_note,
            }
            for anom in risks.anomalies
        ],
        "target_period_labels": target_labels,
    }

    system_prompt = (
        "You are the Resilience Radar AI analyst for AHEAD. Write in simple, plain everyday "
        "business English that any startup or small-business founder can immediately understand "
        "(avoid dense accounting jargon like 'realized liquidity', 'trough', or 'variance'). "
        "Adapt every warning, chart reading, and suggested stress test specifically to the business's "
        "context (business_type, industry, notes, transaction descriptions, counterparties, and timing). "
        "Use ONLY facts, amounts, counterparties, and dates grounded in the supplied JSON. "
        "For cash_flow_graph_points, return one entry for EVERY label in target_period_labels in "
        "exact order, starting near cash_on_hand and projecting realistic projected_cash, low_cash "
        "(pessimistic case: e.g. unpaid bills hit and late invoices stay unpaid), and high_cash "
        "(optimistic case: e.g. customers pay past-due invoices). Output ONLY valid JSON matching the schema."
    )

    user_prompt = (
        "Analyze this business's context and real financial data and generate:\n"
        "1. executive_summary: 2 clear sentences summarizing cash health today and over the forecast period.\n"
        "2. cash_flow_graph_points: projected_cash, low_cash, and high_cash for each target_period_labels checkpoint.\n"
        "3. cash_flow_graph_insight: plain-English explanation of what the cash forecast graph shows and why.\n"
        "4. monthly_trend_graph_insight: plain-English analysis of the monthly income vs. expenses bar chart.\n"
        "5. risk_alerts_summary: clear summary of the most urgent risk(s) and what to fix first.\n"
        "6. risk_alerts: 2 to 5 context-aware Risks & Warnings cards written specifically for this business "
        "(each with id, title, severity high/medium/low, category, evidence citing exact numbers/counterparties, "
        "plain-English explanation tailored to their industry/notes, affected_period, recommended_action "
        "'interventions' | 'decision-lab' | 'financial-data', and concise action_label like 'Compare Action Plans' or 'Test in Decision Lab').\n"
        "7. key_vulnerabilities & data_gaps: short, clear bullet points.\n"
        "8. suggested_scenarios: 3 context-aware What-If stress tests tailored to this specific business's "
        "industry, customers, suppliers, and bills (each prompt ready to simulate in the Decision Lab).\n\n"
        + json.dumps(payload, indent=2)
    )

    return provider.generate_structured_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_model=AIRadarDashboardResponse,
    )
