"""Deterministic scenario simulation engine."""

from collections import defaultdict
from copy import deepcopy
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

import numpy as np

from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.scenario import (
    ScenarioComparisonDelta,
    ScenarioParameters,
    ScenarioProjectionMetrics,
    ScenarioSensitivityBand,
)
from app.services.financial.calculator import compute_financial_summary, q2
from app.services.forecasting.baseline import (
    ScheduledCashItem,
    extract_scheduled_items,
    project_cash_items,
)


def _find_major_customer(
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    scheduled_items: list[ScheduledCashItem],
) -> str | None:
    """Identify the largest customer by historical + scheduled inflow volume."""
    totals: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    for tx in transactions:
        if tx.transaction_type == "income" and tx.counterparty:
            totals[tx.counterparty.strip()] += Decimal(tx.amount)
    for ob in obligations:
        if ob.obligation_type == "receivable" and ob.counterparty:
            totals[ob.counterparty.strip()] += Decimal(ob.amount)
    for it in scheduled_items:
        if it.direction == "inflow" and it.counterparty:
            totals[it.counterparty.strip()] += it.amount
    if not totals:
        return None
    return max(totals.items(), key=lambda kv: kv[1])[0]


def apply_scenario_parameters(
    baseline_items: list[ScheduledCashItem],
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    params: ScenarioParameters,
    as_of_date: date,
    horizon_days: int,
    currency: str,
) -> tuple[list[ScheduledCashItem], list[str]]:
    """
    Apply structured scenario parameters to a copy of baseline cash-flow items.
    Returns (stressed_items, applied_assumptions).
    """
    stressed = [deepcopy(item) for item in baseline_items]
    notes: list[str] = []
    window_start = as_of_date + timedelta(days=params.start_offset_days)
    window_end = (
        as_of_date + timedelta(days=params.start_offset_days + params.duration_days)
        if params.duration_days
        else as_of_date + timedelta(days=horizon_days)
    )

    etype = params.event_type

    if etype == "payment_delay":
        delay = params.delay_days or 0
        target = params.target_counterparty
        if target and target.lower() in ("major_customer", "biggest customer", "largest customer"):
            target = _find_major_customer(transactions, obligations, stressed)

        shifted_count = 0
        shifted_total = Decimal("0.00")
        for item in stressed:
            if item.direction != "inflow":
                continue
            if target and (not item.counterparty or item.counterparty.strip().lower() != target.strip().lower()):
                continue
            if not target and item.source_kind == "system_forecast":
                continue
            item.effective_date = item.effective_date + timedelta(days=delay)
            shifted_count += 1
            shifted_total += item.amount

        target_label = target or "scheduled customer inflows"
        notes.append(
            f"Payment delay: shifted {shifted_count} inflow(s) for '{target_label}' "
            f"(total {q2(shifted_total)} {currency}) later by {delay} day(s)."
        )

    elif etype in ("revenue_decrease", "production_decrease"):
        pct = params.percentage_change
        amt = params.amount_change
        inflow_items = [
            it for it in stressed
            if it.direction == "inflow"
            and window_start <= it.effective_date <= window_end
            and (
                not params.target_category
                or it.category.lower() == params.target_category.lower()
            )
        ]
        if pct is not None:
            factor = Decimal("1.00") - (pct / Decimal("100"))
            for it in inflow_items:
                it.amount = q2(it.amount * factor)
            notes.append(
                f"{etype.replace('_', ' ').title()}: reduced {len(inflow_items)} matching inflow(s) by {pct}%."
            )
        elif amt is not None:
            total_in = sum((it.amount for it in inflow_items), Decimal("0.00"))
            if total_in > 0:
                ratio = max(Decimal("0.00"), (total_in - amt) / total_in)
                for it in inflow_items:
                    it.amount = q2(it.amount * ratio)
            notes.append(
                f"{etype.replace('_', ' ').title()}: reduced matching inflows by {q2(amt)} {currency}."
            )

    elif etype in ("expense_increase", "supplier_price_increase"):
        pct = params.percentage_change
        amt = params.amount_change
        outflow_items = [
            it for it in stressed
            if it.direction == "outflow"
            and window_start <= it.effective_date <= window_end
            and (
                not params.target_counterparty
                or (it.counterparty and it.counterparty.lower() == params.target_counterparty.lower())
            )
            and (
                not params.target_category
                or it.category.lower() == params.target_category.lower()
            )
        ]
        if pct is not None:
            factor = Decimal("1.00") + (pct / Decimal("100"))
            for it in outflow_items:
                it.amount = q2(it.amount * factor)
            notes.append(
                f"{etype.replace('_', ' ').title()}: increased {len(outflow_items)} matching outflow(s) by {pct}%."
            )
        elif amt is not None:
            stressed.append(
                ScheduledCashItem(
                    item_id="scenario-expense-increase",
                    effective_date=window_start,
                    amount=q2(amt),
                    direction="outflow",
                    source_kind="user_estimate",
                    description=f"Added {etype.replace('_', ' ')}",
                    category=params.target_category or "operations",
                    counterparty=params.target_counterparty,
                )
            )
            notes.append(
                f"{etype.replace('_', ' ').title()}: added {q2(amt)} {currency} outflow on {window_start.isoformat()}."
            )

    elif etype == "unexpected_expense":
        amt = q2(params.amount_change or Decimal("0.00"))
        stressed.append(
            ScheduledCashItem(
                item_id="scenario-unexpected-expense",
                effective_date=window_start,
                amount=amt,
                direction="outflow",
                source_kind="user_estimate",
                description="Unexpected operational expense",
                category=params.target_category or "unexpected_expense",
                counterparty=params.target_counterparty,
            )
        )
        notes.append(
            f"Unexpected expense: added one-time outflow of {amt} {currency} on {window_start.isoformat()}."
        )

    elif etype == "harvest_delay":
        delay = params.delay_days or 0
        harvest_items = [
            it for it in stressed
            if it.direction == "inflow"
            and (
                "harvest" in it.category.lower()
                or "harvest" in it.description.lower()
                or it.source_kind == "user_estimate"
            )
        ]
        # If no explicitly labeled harvest item exists, shift scheduled receivables/inflows
        if not harvest_items:
            harvest_items = [it for it in stressed if it.direction == "inflow" and it.source_kind != "system_forecast"]

        for it in harvest_items:
            it.effective_date = it.effective_date + timedelta(days=delay)
            if params.percentage_change is not None:
                factor = Decimal("1.00") - (params.percentage_change / Decimal("100"))
                it.amount = q2(it.amount * factor)

        notes.append(
            f"Harvest delay: shifted {len(harvest_items)} harvest/seasonal inflow(s) by {delay} day(s)"
            + (f" and reduced yield/revenue by {params.percentage_change}%." if params.percentage_change else ".")
        )

    elif etype == "custom_event":
        direction = params.direction or "outflow"
        if params.amount_change is not None:
            amt = q2(params.amount_change)
            stressed.append(
                ScheduledCashItem(
                    item_id="scenario-custom-event",
                    effective_date=window_start,
                    amount=amt,
                    direction=direction,
                    source_kind="user_estimate",
                    description="Custom financial event",
                    category=params.target_category or "custom",
                    counterparty=params.target_counterparty,
                )
            )
            notes.append(
                f"Custom event: added {direction} of {amt} {currency} on {window_start.isoformat()}."
            )
        elif params.percentage_change is not None:
            targets = [it for it in stressed if it.direction == direction and window_start <= it.effective_date <= window_end]
            factor = (
                Decimal("1.00") - (params.percentage_change / Decimal("100"))
                if direction == "inflow"
                else Decimal("1.00") + (params.percentage_change / Decimal("100"))
            )
            for it in targets:
                it.amount = q2(it.amount * factor)
            notes.append(
                f"Custom event: adjusted {len(targets)} {direction}(s) by {params.percentage_change}%."
            )

    return stressed, notes


def _to_metrics(
    starting_cash: Decimal,
    points,
    ending_cash: Decimal,
    lowest_cash: Decimal,
    lowest_date: date | None,
    shortfall_date: date | None,
) -> ScenarioProjectionMetrics:
    total_in = q2(sum((p.expected_inflows for p in points), Decimal("0.00")))
    total_out = q2(sum((p.expected_outflows for p in points), Decimal("0.00")))
    return ScenarioProjectionMetrics(
        starting_cash=starting_cash,
        ending_cash=ending_cash,
        lowest_cash=lowest_cash,
        lowest_cash_date=lowest_date,
        first_shortfall_date=shortfall_date,
        total_expected_inflows=total_in,
        total_expected_outflows=total_out,
        projection=points,
    )


def run_scenario_simulation(
    business: Business,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    params: ScenarioParameters,
    as_of_date: date,
    horizon_days: int = 30,
    step: Literal["daily", "weekly"] = "daily",
) -> tuple[
    ScenarioProjectionMetrics,
    ScenarioProjectionMetrics,
    ScenarioComparisonDelta,
    list[str],
    ScenarioSensitivityBand,
]:
    """Run deterministic baseline and stressed simulations and compute deltas."""
    summary = compute_financial_summary(
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date,
    )
    starting_cash = summary.current_cash_balance

    baseline_items, base_assumptions = extract_scheduled_items(
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
    )
    base_pts, base_end, base_low, base_low_d, base_sf_d = project_cash_items(
        starting_cash=starting_cash,
        items=baseline_items,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        step=step,
    )
    baseline_metrics = _to_metrics(
        starting_cash, base_pts, base_end, base_low, base_low_d, base_sf_d
    )

    stressed_items, stress_notes = apply_scenario_parameters(
        baseline_items=baseline_items,
        transactions=transactions,
        obligations=obligations,
        params=params,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        currency=business.currency,
    )
    stress_pts, stress_end, stress_low, stress_low_d, stress_sf_d = project_cash_items(
        starting_cash=starting_cash,
        items=stressed_items,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        step=step,
    )

    # Reproducible 250-trial Monte Carlo parameter sensitivity around uncertain event parameters
    # (±15% on percentage/amount shocks and ±5 days on payment/harvest delays)
    rng = np.random.default_rng(42)
    trials = 250
    trial_bucket_matrix = np.zeros((trials, len(stress_pts)), dtype=float)
    trial_endings: list[float] = []
    trial_lows: list[float] = []

    for t_idx in range(trials):
        perturbed = params.model_copy()
        if perturbed.delay_days is not None:
            delta_d = int(rng.integers(-5, 6))
            perturbed.delay_days = max(1, perturbed.delay_days + delta_d)
        if perturbed.percentage_change is not None:
            factor = float(rng.uniform(0.85, 1.15))
            perturbed.percentage_change = q2(
                min(Decimal("100.00"), max(Decimal("0.00"), perturbed.percentage_change * Decimal(str(factor))))
            )
        if perturbed.amount_change is not None:
            factor = float(rng.uniform(0.85, 1.15))
            perturbed.amount_change = q2(max(Decimal("1.00"), perturbed.amount_change * Decimal(str(factor))))

        t_items, _ = apply_scenario_parameters(
            baseline_items=baseline_items,
            transactions=transactions,
            obligations=obligations,
            params=perturbed,
            as_of_date=as_of_date,
            horizon_days=horizon_days,
            currency=business.currency,
        )
        t_pts, t_end, t_low, _, _ = project_cash_items(
            starting_cash=starting_cash,
            items=t_items,
            as_of_date=as_of_date,
            horizon_days=horizon_days,
            step=step,
        )
        trial_endings.append(float(t_end))
        trial_lows.append(float(t_low))
        for b_idx, pt in enumerate(t_pts):
            trial_bucket_matrix[t_idx, b_idx] = float(pt.ending_cash)

    if len(stress_pts) > 0:
        p10_series = np.percentile(trial_bucket_matrix, 10, axis=0)
        p90_series = np.percentile(trial_bucket_matrix, 90, axis=0)
        for b_idx, pt in enumerate(stress_pts):
            pt.confidence_low = q2(Decimal(str(p10_series[b_idx])))
            pt.confidence_high = q2(Decimal(str(p90_series[b_idx])))

    sensitivity = ScenarioSensitivityBand(
        trials=trials,
        p10_ending_cash=q2(Decimal(str(np.percentile(trial_endings, 10)))),
        p50_ending_cash=q2(Decimal(str(np.percentile(trial_endings, 50)))),
        p90_ending_cash=q2(Decimal(str(np.percentile(trial_endings, 90)))),
        p10_lowest_cash=q2(Decimal(str(np.percentile(trial_lows, 10)))),
        note=(
            "P10–P90 parameter sensitivity range across 250 reproducible trials "
            "(±15% shock magnitude variance, ±5 days timing variance)."
        ),
    )

    stressed_metrics = _to_metrics(
        starting_cash, stress_pts, stress_end, stress_low, stress_low_d, stress_sf_d
    )

    base_neg_buckets = sum(1 for p in base_pts if p.ending_cash < Decimal("0.00"))
    stress_neg_buckets = sum(1 for p in stress_pts if p.ending_cash < Decimal("0.00"))
    shortfall_amt = q2(abs(min(Decimal("0.00"), stress_low)))

    delta = ScenarioComparisonDelta(
        ending_cash_delta=q2(stressed_metrics.ending_cash - baseline_metrics.ending_cash),
        lowest_cash_delta=q2(stressed_metrics.lowest_cash - baseline_metrics.lowest_cash),
        inflows_delta=q2(
            stressed_metrics.total_expected_inflows - baseline_metrics.total_expected_inflows
        ),
        outflows_delta=q2(
            stressed_metrics.total_expected_outflows - baseline_metrics.total_expected_outflows
        ),
        shortfall_amount=shortfall_amt,
        additional_shortfall_days=max(0, stress_neg_buckets - base_neg_buckets),
    )

    return baseline_metrics, stressed_metrics, delta, base_assumptions + stress_notes, sensitivity
