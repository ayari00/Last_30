"""Deterministic intervention simulation engine."""

from copy import deepcopy
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.scenario import BusinessEvent, Scenario
from app.models.transaction import Transaction
from app.schemas.intervention import (
    InterventionActionStep,
    InterventionCalculatedResults,
    InterventionImpactMetrics,
    InterventionParameters,
)
from app.schemas.scenario import ScenarioParameters, ScenarioProjectionMetrics
from app.services.financial.calculator import compute_financial_summary, q2
from app.services.forecasting.baseline import (
    ScheduledCashItem,
    extract_scheduled_items,
    project_cash_items,
)
from app.services.interventions.library import COMBINED_BUNDLE_TRADE_OFF, INTERVENTION_CATALOG
from app.services.scenarios.simulator import apply_scenario_parameters


def _apply_intervention_to_items(
    stressed_items: list[ScheduledCashItem],
    obligations: list[FinancialObligation],
    transactions: list[Transaction],
    params: InterventionParameters,
    as_of_date: date,
    horizon_days: int,
    currency: str,
) -> tuple[list[ScheduledCashItem], list[str], Decimal, Decimal]:
    """
    Apply a single corrective intervention to stressed cash-flow items.
    Returns (modified_items, assumptions, additional_cash_availability, obligations_deferred_or_reduced).
    """
    items = [deepcopy(it) for it in stressed_items]
    assumptions: list[str] = []
    additional_cash = Decimal("0.00")
    deferred_or_reduced = Decimal("0.00")
    horizon_end = as_of_date + timedelta(days=horizon_days)
    itype = params.intervention_type

    if itype == "delay_supplier_payment":
        shift = params.days_shifted or 20
        target = params.target_counterparty
        candidates = [
            it for it in items
            if it.direction == "outflow"
            and it.source_kind != "system_forecast"
            and (not target or (it.counterparty and it.counterparty.lower() == target.lower()))
            and (not params.target_category or it.category.lower() == params.target_category.lower())
        ]
        if not candidates and not target:
            # Fallback to largest scheduled outflow in window
            outflows = [it for it in items if it.direction == "outflow" and it.effective_date <= horizon_end]
            if outflows:
                candidates = [max(outflows, key=lambda x: x.amount)]

        for it in candidates:
            it.effective_date = it.effective_date + timedelta(days=shift)
            deferred_or_reduced += it.amount

        assumptions.append(
            f"Delayed {len(candidates)} supplier/payable outflow(s) totaling {q2(deferred_or_reduced)} {currency} by {shift} day(s)."
        )

    elif itype == "request_customer_advance":
        pct = params.percentage or Decimal("30")
        ratio = pct / Decimal("100")
        advance_date = as_of_date + timedelta(days=params.advance_offset_days)
        target = params.target_counterparty
        candidates = [
            it for it in items
            if it.direction == "inflow"
            and it.source_kind != "system_forecast"
            and (not target or (it.counterparty and it.counterparty.lower() == target.lower()))
        ]
        # If target counterparty was pushed beyond horizon by the stress event, it is still in `items`!
        if not candidates:
            candidates = [it for it in items if it.direction == "inflow"]

        new_items: list[ScheduledCashItem] = []
        for idx, it in enumerate(candidates):
            advance_amt = q2(it.amount * ratio)
            if advance_amt <= 0:
                continue
            it.amount = q2(it.amount - advance_amt)
            additional_cash += advance_amt
            new_items.append(
                ScheduledCashItem(
                    item_id=f"int-advance-{idx}",
                    effective_date=advance_date,
                    amount=advance_amt,
                    direction="inflow",
                    source_kind="user_estimate",
                    description=f"Customer advance ({pct}%): {it.description}",
                    category=it.category,
                    counterparty=it.counterparty,
                )
            )
        items.extend(new_items)
        assumptions.append(
            f"Requested {pct}% advance ({q2(additional_cash)} {currency}) collected on {advance_date.isoformat()}, reducing later invoice balance proportionally."
        )

    elif itype == "reduce_discretionary_expenses":
        pct = params.percentage or Decimal("10")
        factor = Decimal("1.00") - (pct / Decimal("100"))
        targets = [
            it for it in items
            if it.direction == "outflow"
            and it.effective_date <= horizon_end
            and (
                (params.target_category and it.category.lower() == params.target_category.lower())
                or (not params.target_category and it.is_discretionary)
            )
        ]
        # If no items were tagged discretionary, apply to scheduled/operating outflows
        if not targets and not params.target_category:
            targets = [it for it in items if it.direction == "outflow" and it.effective_date <= horizon_end]

        for it in targets:
            saved = q2(it.amount * (pct / Decimal("100")))
            it.amount = q2(it.amount * factor)
            deferred_or_reduced += saved

        assumptions.append(
            f"Reduced {len(targets)} selected expense item(s) by {pct}% (saving {q2(deferred_or_reduced)} {currency} inside horizon)."
        )

    elif itype == "postpone_planned_purchase":
        shift = params.days_shifted or 30
        targets = [
            it for it in items
            if it.direction == "outflow"
            and it.source_kind != "system_forecast"
            and (
                (params.target_category and it.category.lower() == params.target_category.lower())
                or (not params.target_category and it.category in {"equipment", "capex", "purchase", "discretionary"})
            )
        ]
        if not targets:
            non_forecast_out = [it for it in items if it.direction == "outflow" and it.source_kind != "system_forecast"]
            if non_forecast_out:
                targets = [max(non_forecast_out, key=lambda x: x.amount)]

        for it in targets:
            it.effective_date = it.effective_date + timedelta(days=shift)
            deferred_or_reduced += it.amount

        assumptions.append(
            f"Postponed {len(targets)} planned purchase(s) totaling {q2(deferred_or_reduced)} {currency} by {shift} day(s)."
        )

    elif itype == "accelerate_invoice_collection":
        shift = params.days_shifted or 14
        pct = params.percentage or Decimal("100")
        ratio = pct / Decimal("100")
        collect_date = as_of_date + timedelta(days=params.advance_offset_days)

        # Pull scheduled future receivables earlier
        for it in items:
            if it.direction == "inflow" and it.source_kind != "system_forecast":
                if params.target_counterparty and (not it.counterparty or it.counterparty.lower() != params.target_counterparty.lower()):
                    continue
                new_d = max(as_of_date + timedelta(days=1), it.effective_date - timedelta(days=shift))
                it.effective_date = new_d
                additional_cash += it.amount

        # Also collect specified % of any overdue receivables not in baseline projection
        overdue_total = Decimal("0.00")
        for ob in obligations:
            if ob.obligation_type == "receivable" and ob.status != "paid" and ob.due_date < as_of_date:
                overdue_total += Decimal(ob.amount)
        for tx in transactions:
            if tx.transaction_type == "income" and (tx.payment_status == "overdue" or (tx.payment_status == "pending" and tx.due_date and tx.due_date < as_of_date)):
                overdue_total += Decimal(tx.amount)

        if overdue_total > 0:
            collected_overdue = q2(overdue_total * ratio)
            additional_cash += collected_overdue
            items.append(
                ScheduledCashItem(
                    item_id="int-overdue-collection",
                    effective_date=collect_date,
                    amount=collected_overdue,
                    direction="inflow",
                    source_kind="user_estimate",
                    description=f"Accelerated collection ({pct}% of overdue receivables)",
                    category="receivables_collection",
                )
            )
            assumptions.append(
                f"Accelerated collection of {pct}% of overdue receivables ({collected_overdue} {currency}) on {collect_date.isoformat()}."
            )
        assumptions.append(
            f"Pulled scheduled customer inflows earlier by up to {shift} day(s)."
        )

    elif itype == "adjust_operational_spending":
        targets = [
            it for it in items
            if it.direction == "outflow"
            and it.effective_date <= horizon_end
            and (not params.target_category or it.category.lower() == params.target_category.lower())
        ]
        if params.percentage is not None:
            pct = params.percentage
            factor = Decimal("1.00") - (pct / Decimal("100"))
            for it in targets:
                saved = q2(it.amount * (pct / Decimal("100")))
                it.amount = q2(it.amount * factor)
                deferred_or_reduced += saved
            assumptions.append(
                f"Adjusted operational outflows down by {pct}% (saving {q2(deferred_or_reduced)} {currency})."
            )
        elif params.fixed_amount is not None:
            total_out = sum((it.amount for it in targets), Decimal("0.00"))
            cut = min(params.fixed_amount, total_out)
            if total_out > 0 and cut > 0:
                ratio = (total_out - cut) / total_out
                for it in targets:
                    it.amount = q2(it.amount * ratio)
                deferred_or_reduced = q2(cut)
            assumptions.append(
                f"Reduced operational outflows inside horizon by {q2(deferred_or_reduced)} {currency}."
            )

    elif itype == "explore_short_term_financing":
        amount = q2(params.fixed_amount or Decimal("0.00"))
        draw_date = as_of_date + timedelta(days=params.advance_offset_days)
        if amount > 0:
            items.append(
                ScheduledCashItem(
                    item_id="int-financing-draw",
                    effective_date=draw_date,
                    amount=amount,
                    direction="inflow",
                    source_kind="user_estimate",
                    description="Simulated short-term working capital facility",
                    category="short_term_financing",
                )
            )
            additional_cash += amount
            cost_note = ""
            if params.financing_cost_pct and params.financing_cost_pct > 0:
                fee = q2(amount * (params.financing_cost_pct / Decimal("100")))
                items.append(
                    ScheduledCashItem(
                        item_id="int-financing-fee",
                        effective_date=min(horizon_end, draw_date + timedelta(days=30)),
                        amount=fee,
                        direction="outflow",
                        source_kind="user_estimate",
                        description=f"Estimated financing cost ({params.financing_cost_pct}%)",
                        category="financing_cost",
                    )
                )
                cost_note = f" with {fee} {currency} estimated financing fee."
            assumptions.append(
                f"Simulated short-term financing inflow of {amount} {currency} on {draw_date.isoformat()}{cost_note}"
            )

    return items, assumptions, q2(additional_cash), q2(deferred_or_reduced)


def _build_action_step(
    params: InterventionParameters,
    as_of_date: date,
    add_cash: Decimal,
    deferred_out: Decimal,
    currency: str,
) -> InterventionActionStep:
    itype = params.intervention_type
    if itype == "delay_supplier_payment":
        party = params.target_counterparty or "key supplier(s)"
        return InterventionActionStep(
            target_date=as_of_date + timedelta(days=2),
            action=f"Negotiate a {params.days_shifted or 20}-day payment extension with {party}.",
            expected_effect=f"Defers {deferred_out} {currency} in near-term outflows.",
        )
    if itype == "request_customer_advance":
        party = params.target_counterparty or "customer(s)"
        return InterventionActionStep(
            target_date=as_of_date + timedelta(days=min(params.advance_offset_days, 5)),
            action=f"Request a {params.percentage or 30}% early partial payment from {party}.",
            expected_effect=f"Brings in {add_cash} {currency} on day {params.advance_offset_days}.",
        )
    if itype in ("reduce_discretionary_expenses", "adjust_operational_spending"):
        cat = params.target_category or "selected operating expenses"
        return InterventionActionStep(
            target_date=as_of_date + timedelta(days=1),
            action=f"Freeze or trim {cat} spending for the current horizon.",
            expected_effect=f"Reduces planned cash burn by {deferred_out} {currency}.",
        )
    if itype == "postpone_planned_purchase":
        return InterventionActionStep(
            target_date=as_of_date + timedelta(days=1),
            action=f"Defer non-urgent purchase(s) by {params.days_shifted or 30} days.",
            expected_effect=f"Preserves {deferred_out} {currency} in working capital.",
        )
    if itype == "accelerate_invoice_collection":
        return InterventionActionStep(
            target_date=as_of_date + timedelta(days=1),
            action="Follow up on pending/overdue invoices for accelerated settlement.",
            expected_effect=f"Accelerates {add_cash} {currency} in customer collections.",
        )
    return InterventionActionStep(
        target_date=as_of_date + timedelta(days=2),
        action="Review short-term working capital terms with lender or microfinance partner.",
        expected_effect=f"Simulates {add_cash} {currency} liquidity bridge.",
    )


def run_intervention_simulation(
    business: Business,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    event: BusinessEvent,
    scenario: Scenario,
    params: InterventionParameters,
    as_of_date: date,
    bundle_actions: list[InterventionParameters] | None = None,
) -> tuple[InterventionCalculatedResults, list[str]]:
    """Deterministically recalculate a stressed scenario under one or stacked corrective interventions."""
    summary = compute_financial_summary(
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date,
    )
    starting_cash = summary.current_cash_balance
    horizon_days = scenario.horizon_days
    step: Literal["daily", "weekly"] = "weekly" if scenario.step == "weekly" else "daily"

    baseline_items, base_assumptions = extract_scheduled_items(
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
    )
    scenario_params = ScenarioParameters.model_validate(event.parameters)
    stressed_items, stress_notes = apply_scenario_parameters(
        baseline_items=baseline_items,
        transactions=transactions,
        obligations=obligations,
        params=scenario_params,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        currency=business.currency,
    )

    actions_to_apply = bundle_actions if bundle_actions else [params]
    working_items = stressed_items
    all_int_notes: list[str] = []
    total_add_cash = Decimal("0.00")
    total_deferred_out = Decimal("0.00")
    timeline: list[InterventionActionStep] = []
    trade_offs: list[str] = []

    for action_param in actions_to_apply:
        if action_param.intervention_type == "combined_bundle":
            continue
        working_items, int_notes, add_cash, deferred_out = _apply_intervention_to_items(
            stressed_items=working_items,
            obligations=obligations,
            transactions=transactions,
            params=action_param,
            as_of_date=as_of_date,
            horizon_days=horizon_days,
            currency=business.currency,
        )
        all_int_notes.extend(int_notes)
        total_add_cash += add_cash
        total_deferred_out += deferred_out
        timeline.append(
            _build_action_step(action_param, as_of_date, add_cash, deferred_out, business.currency)
        )
        cat_entry = INTERVENTION_CATALOG.get(action_param.intervention_type)
        if cat_entry:
            for t in cat_entry.default_trade_offs:
                if t not in trade_offs:
                    trade_offs.append(t)

    if bundle_actions:
        trade_offs.insert(0, COMBINED_BUNDLE_TRADE_OFF)

    pts, end_cash, low_cash, low_date, sf_date = project_cash_items(
        starting_cash=starting_cash,
        items=working_items,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        step=step,
    )

    total_in = q2(sum((p.expected_inflows for p in pts), Decimal("0.00")))
    total_out = q2(sum((p.expected_outflows for p in pts), Decimal("0.00")))
    proj_metrics = ScenarioProjectionMetrics(
        starting_cash=starting_cash,
        ending_cash=end_cash,
        lowest_cash=low_cash,
        lowest_cash_date=low_date,
        first_shortfall_date=sf_date,
        total_expected_inflows=total_in,
        total_expected_outflows=total_out,
        projection=pts,
    )

    stressed_metrics = ScenarioProjectionMetrics.model_validate(scenario.scenario_results)
    stressed_shortfall = abs(min(Decimal("0.00"), stressed_metrics.lowest_cash))
    int_shortfall = abs(min(Decimal("0.00"), low_cash))

    impact = InterventionImpactMetrics(
        cash_improvement_vs_stressed=q2(end_cash - stressed_metrics.ending_cash),
        lowest_cash_improvement_vs_stressed=q2(low_cash - stressed_metrics.lowest_cash),
        shortfall_reduction=q2(stressed_shortfall - int_shortfall),
        additional_cash_availability=q2(total_add_cash),
        obligations_deferred_or_reduced=q2(total_deferred_out),
    )

    calculated = InterventionCalculatedResults(
        projection_metrics=proj_metrics,
        impact=impact,
        assumptions=base_assumptions + stress_notes + all_int_notes,
        action_timeline=timeline,
        bundle_actions=bundle_actions or [],
    )
    return calculated, trade_offs
