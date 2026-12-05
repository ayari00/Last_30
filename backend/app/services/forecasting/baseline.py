"""Deterministic cash-flow projection and local ML forecasting baseline."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.financial import (
    CashFlowResponse,
    ForecastEvaluation,
    ForecastModelComparison,
    ProjectedCashPoint,
)
from app.services.financial.calculator import compute_monthly_trends, q2
from app.services.forecasting.ml_forecaster import LocalForecastOutput, run_local_ml_forecast


@dataclass
class ScheduledCashItem:
    """Normalized cash-flow item used by baseline, scenario, and intervention projections."""

    item_id: str
    effective_date: date
    amount: Decimal
    direction: Literal["inflow", "outflow"]
    source_kind: Literal["known_obligation", "user_estimate", "system_forecast"]
    description: str
    category: str
    counterparty: str | None = None
    is_discretionary: bool = False


def extract_scheduled_items(
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    as_of_date: date,
    horizon_days: int,
    ml_output: LocalForecastOutput | None = None,
) -> tuple[list[ScheduledCashItem], list[str]]:
    """
    Build normalized future cash-flow items from user records and local ML run-rate forecast
    over (as_of_date, as_of_date + horizon_days].
    Overdue items (effective_date < as_of_date) are NOT assumed to settle automatically.
    """
    end_date = as_of_date + timedelta(days=horizon_days)
    items: list[ScheduledCashItem] = []
    assumptions: list[str] = []

    has_future_user_estimates = False

    for tx in transactions:
        eff_date = tx.due_date or tx.transaction_date
        if not (as_of_date < eff_date <= end_date):
            continue

        if tx.is_estimate:
            has_future_user_estimates = True
            items.append(
                ScheduledCashItem(
                    item_id=f"tx-{tx.id}",
                    effective_date=eff_date,
                    amount=Decimal(tx.amount),
                    direction="inflow" if tx.transaction_type == "income" else "outflow",
                    source_kind="user_estimate",
                    description=tx.description,
                    category=tx.category,
                    counterparty=tx.counterparty,
                    is_discretionary=tx.category in {"marketing", "travel", "equipment", "discretionary"},
                )
            )
        elif tx.payment_status == "pending":
            items.append(
                ScheduledCashItem(
                    item_id=f"tx-{tx.id}",
                    effective_date=eff_date,
                    amount=Decimal(tx.amount),
                    direction="inflow" if tx.transaction_type == "income" else "outflow",
                    source_kind="known_obligation",
                    description=tx.description,
                    category=tx.category,
                    counterparty=tx.counterparty,
                    is_discretionary=tx.category in {"marketing", "travel", "equipment", "discretionary"},
                )
            )

    for ob in obligations:
        if ob.status != "pending":
            continue
        if not (as_of_date < ob.due_date <= end_date):
            continue
        items.append(
            ScheduledCashItem(
                item_id=f"ob-{ob.id}",
                effective_date=ob.due_date,
                amount=Decimal(ob.amount),
                direction="inflow" if ob.obligation_type == "receivable" else "outflow",
                source_kind="known_obligation",
                description=ob.description,
                category=ob.category,
                counterparty=ob.counterparty,
                is_discretionary=ob.category in {"marketing", "travel", "equipment", "discretionary"},
            )
        )

    paid_actuals = [
        tx
        for tx in transactions
        if not tx.is_estimate and tx.payment_status == "paid" and tx.transaction_date <= as_of_date
    ]
    if paid_actuals and not has_future_user_estimates:
        dates = [tx.transaction_date for tx in paid_actuals]
        span_days = (max(dates) - min(dates)).days + 1
        if span_days >= 30:
            forecast = ml_output or run_local_ml_forecast(transactions, as_of_date, horizon_days)
            for day_offset in range(1, horizon_days + 1):
                d = as_of_date + timedelta(days=day_offset)
                daily_in = forecast.daily_inflows[day_offset - 1]
                daily_out = forecast.daily_outflows[day_offset - 1]
                if daily_in > 0:
                    items.append(
                        ScheduledCashItem(
                            item_id=f"ml-in-{day_offset}",
                            effective_date=d,
                            amount=daily_in,
                            direction="inflow",
                            source_kind="system_forecast",
                            description=f"Local ML forecast inflow ({forecast.selected_model_label})",
                            category="operating_baseline",
                        )
                    )
                if daily_out > 0:
                    items.append(
                        ScheduledCashItem(
                            item_id=f"ml-out-{day_offset}",
                            effective_date=d,
                            amount=daily_out,
                            direction="outflow",
                            source_kind="system_forecast",
                            description=f"Local ML forecast outflow ({forecast.selected_model_label})",
                            category="operating_baseline",
                        )
                    )
            assumptions.append(
                f"Includes local time-series forecast ('{forecast.selected_model_label}') trained on {span_days} days of paid records."
            )
        else:
            assumptions.append(
                "Projection uses explicit scheduled obligations and pending transactions only "
                "(fewer than 30 days of historical actuals available for ML forecasting)."
            )
    elif has_future_user_estimates:
        assumptions.append(
            "Projection uses your explicit future estimates and scheduled obligations (historical run-rate disabled to avoid double-counting)."
        )
    else:
        assumptions.append(
            "Projection uses scheduled pending obligations and transactions only; no historical actuals available for ML forecasting."
        )

    assumptions.append(
        "Overdue receivables and payables are excluded from automatic future settlement and flagged separately as risk alerts."
    )
    return items, assumptions


def project_cash_items(
    starting_cash: Decimal,
    items: list[ScheduledCashItem],
    as_of_date: date,
    horizon_days: int,
    step: Literal["daily", "weekly"] = "daily",
    band_half_widths: list[Decimal] | None = None,
) -> tuple[list[ProjectedCashPoint], Decimal, Decimal, date | None, date | None]:
    """
    Deterministically project cash balances over daily or weekly buckets.
    Returns (points, ending_cash, lowest_cash, lowest_cash_date, first_shortfall_date).
    """
    end_date = as_of_date + timedelta(days=horizon_days)
    step_days = 1 if step == "daily" else 7

    points: list[ProjectedCashPoint] = []
    running_cash = q2(starting_cash)
    lowest_cash = running_cash
    lowest_cash_date: date | None = None
    first_shortfall_date: date | None = None

    cursor = as_of_date + timedelta(days=1)
    bucket_idx = 1

    while cursor <= end_date:
        bucket_end = min(cursor + timedelta(days=step_days - 1), end_date)
        bucket_items = [it for it in items if cursor <= it.effective_date <= bucket_end]

        inflow_sources: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
        outflow_sources: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
        total_in = Decimal("0.00")
        total_out = Decimal("0.00")

        for it in bucket_items:
            if it.direction == "inflow":
                total_in += it.amount
                inflow_sources[it.source_kind] += it.amount
            else:
                total_out += it.amount
                outflow_sources[it.source_kind] += it.amount

        start_bucket = running_cash
        net_change = q2(total_in - total_out)
        end_bucket = q2(start_bucket + net_change)
        running_cash = end_bucket

        if end_bucket < lowest_cash or lowest_cash_date is None:
            lowest_cash = end_bucket
            lowest_cash_date = bucket_end

        if end_bucket < Decimal("0.00") and first_shortfall_date is None:
            first_shortfall_date = bucket_end

        conf_low: Decimal | None = None
        conf_high: Decimal | None = None
        day_index = (bucket_end - as_of_date).days - 1
        if band_half_widths and 0 <= day_index < len(band_half_widths) and band_half_widths[day_index] > 0:
            w = band_half_widths[day_index]
            conf_low = q2(end_bucket - w)
            conf_high = q2(end_bucket + w)

        label = (
            bucket_end.isoformat()
            if step == "daily"
            else f"W{bucket_idx} ({cursor.strftime('%m-%d')}..{bucket_end.strftime('%m-%d')})"
        )
        points.append(
            ProjectedCashPoint(
                period_label=label,
                date=bucket_end,
                starting_cash=start_bucket,
                expected_inflows=q2(total_in),
                expected_outflows=q2(total_out),
                net_change=net_change,
                ending_cash=end_bucket,
                confidence_low=conf_low,
                confidence_high=conf_high,
                inflow_sources={k: q2(v) for k, v in inflow_sources.items()},
                outflow_sources={k: q2(v) for k, v in outflow_sources.items()},
            )
        )

        cursor = bucket_end + timedelta(days=1)
        bucket_idx += 1

    return points, running_cash, lowest_cash, lowest_cash_date, first_shortfall_date


def evaluate_forecast_baseline(
    transactions: list[Transaction],
    as_of_date: date | None = None,
    horizon_days: int = 30,
) -> ForecastEvaluation:
    """Out-of-sample walk-forward evaluation across local statistical & ML models."""
    ml_out = run_local_ml_forecast(
        transactions=transactions,
        as_of_date=as_of_date or date.today(),
        horizon_days=horizon_days,
    )
    comparisons = [
        ForecastModelComparison(
            model_name=m.model_name,
            display_name=m.display_name,
            mae=m.mae,
            rmse=m.rmse,
            sample_count=m.sample_count,
            selected=m.selected,
        )
        for m in ml_out.model_comparisons
    ]
    naive_row = next((c for c in comparisons if c.model_name == "naive_persistence"), None)
    ma_row = next((c for c in comparisons if c.model_name == "moving_average"), None)

    return ForecastEvaluation(
        evaluated=ml_out.evaluated,
        method="walk_forward_out_of_sample",
        selected_model=ml_out.selected_model,
        selected_model_label=ml_out.selected_model_label,
        baseline_mae=naive_row.mae if naive_row else None,
        moving_avg_mae=ma_row.mae if ma_row else None,
        model_comparisons=comparisons,
        note=ml_out.method_note,
    )


def build_baseline_cash_flow(
    business: Business,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    current_cash_balance: Decimal,
    as_of_date: date,
    horizon_days: int = 30,
    step: Literal["daily", "weekly"] = "daily",
    start_date: date | None = None,
    end_date: date | None = None,
) -> CashFlowResponse:
    """Combine historical monthly trends and local ML + deterministic future projection."""
    ml_out = run_local_ml_forecast(
        transactions=transactions,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
    )
    items, assumptions = extract_scheduled_items(
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        ml_output=ml_out,
    )
    has_system_forecast = any(it.source_kind == "system_forecast" for it in items)
    points, ending_cash, lowest_cash, lowest_date, shortfall_date = project_cash_items(
        starting_cash=current_cash_balance,
        items=items,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        step=step,
        band_half_widths=ml_out.daily_band_half_width if has_system_forecast else None,
    )
    monthly_trends = compute_monthly_trends(transactions, start_date=start_date, end_date=end_date)
    evaluation = evaluate_forecast_baseline(
        transactions=transactions,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
    )

    return CashFlowResponse(
        business_id=business.id,
        currency=business.currency,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        step=step,
        current_cash_balance=current_cash_balance,
        projected_ending_cash=ending_cash,
        lowest_projected_cash=lowest_cash,
        lowest_cash_date=lowest_date,
        first_shortfall_date=shortfall_date,
        assumptions=assumptions,
        monthly_trends=monthly_trends,
        projection=points,
        forecast_evaluation=evaluation,
    )
