"""Zero-API-key local Radar & Forecasting intelligence synthesis."""

from datetime import date

from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.financial import (
    CashFlowResponse,
    ForecastModelComparison,
    RadarIntelligenceResponse,
    RadarSuggestedScenario,
    RisksResponse,
    FinancialSummaryResponse,
)
from app.services.financial.calculator import q2
from app.services.forecasting.ml_forecaster import LocalForecastOutput


def build_local_radar_intelligence(
    business: Business,
    summary: FinancialSummaryResponse,
    cash_flow: CashFlowResponse,
    risks: RisksResponse,
    ml_output: LocalForecastOutput,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    as_of_date: date,
) -> RadarIntelligenceResponse:
    """
    Generate transparent, locally computed forecasting and radar intelligence
    with zero external API key requirement.
    """
    ccy = business.currency

    # 1. Executive Summary grounded strictly in real figures
    if cash_flow.first_shortfall_date is not None:
        cash_headline = (
            f"You have {summary.current_cash_balance} {ccy} on hand today, and expected cash drops "
            f"below zero on {cash_flow.first_shortfall_date.isoformat()} (lowest point: {cash_flow.lowest_projected_cash} {ccy})."
        )
    else:
        cash_headline = (
            f"You have {summary.current_cash_balance} {ccy} on hand today and stay positive over the next "
            f"{cash_flow.horizon_days} days (ending around {cash_flow.projected_ending_cash} {ccy})."
        )

    if ml_output.trend_direction == "improving" and ml_output.monthly_slope is not None:
        trend_sentence = f" Your monthly net cash flow has been improving (+{ml_output.monthly_slope} {ccy}/month)."
    elif ml_output.trend_direction == "declining" and ml_output.monthly_slope is not None:
        trend_sentence = f" Your monthly net cash flow has been declining ({ml_output.monthly_slope} {ccy}/month)."
    elif ml_output.trend_direction == "stable":
        trend_sentence = " Your monthly net cash flow has been steady."
    else:
        trend_sentence = ""

    executive_summary = cash_headline + trend_sentence

    # 2. Forecast reliability note
    if ml_output.evaluated and ml_output.model_comparisons:
        best = next((m for m in ml_output.model_comparisons if m.selected), ml_output.model_comparisons[0])
        forecast_reliability = (
            f"Based on your {best.display_name} pattern (past prediction error: {best.mae} {ccy})."
        )
    else:
        forecast_reliability = (
            "Built from your unpaid bills, expected customer payments, and estimates. "
            "Add at least 30 days of paid transactions to unlock trend forecasting."
        )

    # 3. Timing & seasonality observations
    timing_notes: list[str] = []
    # Check if earliest significant outflow precedes earliest significant inflow
    first_out = next((p for p in cash_flow.projection if p.expected_outflows > 0), None)
    first_in = next((p for p in cash_flow.projection if p.expected_inflows > 0), None)
    if first_out and first_in and first_out.date < first_in.date:
        timing_notes.append(
            f"Timing squeeze: bills of {first_out.expected_outflows} {ccy} are due on {first_out.date.isoformat()} "
            f"before customer money arrives on {first_in.date.isoformat()} ({first_in.expected_inflows} {ccy})."
        )
    if summary.overdue_payables > 0:
        timing_notes.append(
            f"You owe {summary.overdue_payables} {ccy} in past-due supplier bills that need urgent attention."
        )
    if summary.overdue_receivables > 0:
        timing_notes.append(
            f"{summary.overdue_receivables} {ccy} in late customer invoices are excluded from incoming cash until paid."
        )
    if business.business_type in ("agriculture", "cooperative") or business.industry.lower() == "agriculture":
        timing_notes.append(
            "Seasonal check: double-check harvest and supplier payment dates in Financial Data."
        )
    if not timing_notes:
        timing_notes.append(
            f"Money coming in and bills going out stay balanced over the next {cash_flow.horizon_days} days."
        )

    # 4. Data-driven What-if suggestions (no LLM needed!)
    suggestions: list[RadarSuggestedScenario] = []
    # Find top counterparty from transactions/obligations
    party_totals: dict[str, str] = {}
    top_customer = None
    best_amt = 0.0
    for tx in transactions:
        if tx.transaction_type == "income" and tx.counterparty:
            amt = float(tx.amount)
            party_totals[tx.counterparty] = party_totals.get(tx.counterparty, tx.counterparty)
            if amt > best_amt:
                best_amt = amt
                top_customer = tx.counterparty
    for ob in obligations:
        if ob.obligation_type == "receivable" and ob.counterparty:
            amt = float(ob.amount)
            if amt > best_amt:
                best_amt = amt
                top_customer = ob.counterparty

    if top_customer:
        suggestions.append(
            RadarSuggestedScenario(
                title=f"Payment delay from {top_customer}",
                prompt=f"{top_customer} will delay payment by 30 days.",
                rationale=f"Tests liquidity resilience if {top_customer} settles 30 days late.",
            )
        )
    else:
        suggestions.append(
            RadarSuggestedScenario(
                title="25% Revenue Drop Stress Test",
                prompt="What if my monthly revenue decreases by 25%?",
                rationale="Measures cash buffer sensitivity to slower customer demand.",
            )
        )

    if business.business_type in ("agriculture", "cooperative") or business.industry.lower() == "agriculture":
        suggestions.append(
            RadarSuggestedScenario(
                title="30-Day Harvest Delay",
                prompt="What if the harvest is delayed by 30 days?",
                rationale="Simulates seasonal revenue arrival shifting past upcoming input obligations.",
            )
        )
    else:
        suggestions.append(
            RadarSuggestedScenario(
                title="15% Supplier Cost Increase",
                prompt="What if my supplier increases prices by 15%?",
                rationale="Evaluates margin and cash impact under supplier inflation.",
            )
        )

    if summary.current_cash_balance > 0:
        shock_amt = q2(max(summary.current_cash_balance * Decimal_pct("0.25"), summary.upcoming_obligations_30d * Decimal_pct("0.20")))
        if shock_amt > 0:
            suggestions.append(
                RadarSuggestedScenario(
                    title=f"Unexpected Expense ({shock_amt} {ccy})",
                    prompt=f"What if an unexpected operational expense of {shock_amt} occurs?",
                    rationale="Checks whether current liquidity absorbs an unbudgeted repair or cost.",
                )
            )

    # 5. Data gaps
    data_gaps: list[str] = []
    if not summary.data_coverage.has_sufficient_history_for_runway:
        data_gaps.append("Add at least 2 distinct months (30+ days) of paid records to unlock burn-based runway.")
    if not ml_output.evaluated:
        data_gaps.append("Add >= 3 historical months (or 28+ daily records) for out-of-sample ML model accuracy scoring.")
    if summary.data_coverage.pending_obligations_count == 0 and summary.data_coverage.estimate_transactions_count == 0:
        data_gaps.append("No upcoming obligations or future estimates entered yet; forecast only reflects historical run-rate.")

    model_rows = [
        ForecastModelComparison(
            model_name=m.model_name,
            display_name=m.display_name,
            mae=m.mae,
            rmse=m.rmse,
            sample_count=m.sample_count,
            selected=m.selected,
        )
        for m in ml_output.model_comparisons
    ]

    return RadarIntelligenceResponse(
        business_id=business.id,
        currency=ccy,
        as_of_date=as_of_date,
        selected_model=ml_output.selected_model,
        selected_model_label=ml_output.selected_model_label,
        executive_summary=executive_summary,
        forecast_reliability=forecast_reliability,
        timing_and_seasonality_notes=timing_notes,
        data_gaps=data_gaps,
        model_comparisons=model_rows,
        suggested_scenarios=suggestions[:3],
    )


def Decimal_pct(val: str):
    from decimal import Decimal
    return Decimal(val)
