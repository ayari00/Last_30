"""Deterministic financial calculations for Business Resilience Radar."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP

from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.financial import (
    DataCoverage,
    FinancialSummaryResponse,
    MonthlyCashFlowPoint,
)

TWO_DP = Decimal("0.01")


def q2(value: Decimal) -> Decimal:
    return value.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def compute_financial_summary(
    business: Business,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    as_of_date: date,
    start_date: date | None = None,
    end_date: date | None = None,
) -> FinancialSummaryResponse:
    """
    Calculate core financial metrics from real ledger records and user estimates.

    Formulas:
    - Net Realized Cash Flow = Realized Paid Inflows - Realized Paid Outflows
    - Current Cash Balance = Opening Cash Balance + All Paid Actual Inflows - All Paid Actual Outflows (<= as_of_date)
    - Cash Runway = Current Cash Balance / Average Daily Net Burn (only when >= 30 days of historical expense
      span or >= 2 distinct active months exist AND net daily burn > 0)
    """
    opening = q2(Decimal(business.opening_cash_balance))

    # Ledger balance uses all paid non-estimate transactions up to as_of_date
    ledger_paid_in = Decimal("0.00")
    ledger_paid_out = Decimal("0.00")
    for tx in transactions:
        if not tx.is_estimate and tx.payment_status == "paid" and tx.transaction_date <= as_of_date:
            amt = Decimal(tx.amount)
            if tx.transaction_type == "income":
                ledger_paid_in += amt
            else:
                ledger_paid_out += amt

    current_cash_balance = q2(opening + ledger_paid_in - ledger_paid_out)

    # Period-filtered totals for summary reporting
    filtered_txs = [
        tx
        for tx in transactions
        if (start_date is None or tx.transaction_date >= start_date)
        and (end_date is None or tx.transaction_date <= end_date)
    ]

    realized_income = Decimal("0.00")
    realized_expenses = Decimal("0.00")
    estimated_future_income = Decimal("0.00")
    estimated_future_expenses = Decimal("0.00")
    outstanding_receivables = Decimal("0.00")
    outstanding_payables = Decimal("0.00")
    overdue_receivables = Decimal("0.00")
    overdue_payables = Decimal("0.00")

    actual_txs: list[Transaction] = []
    estimate_count = 0
    latest_created = None

    for tx in transactions:
        if latest_created is None or tx.created_at > latest_created:
            latest_created = tx.created_at
        if tx.is_estimate:
            estimate_count += 1
        else:
            actual_txs.append(tx)

        amt = Decimal(tx.amount)
        if tx.payment_status in ("pending", "overdue"):
            if tx.transaction_type == "income":
                outstanding_receivables += amt
                if tx.payment_status == "overdue" or (tx.due_date and tx.due_date < as_of_date):
                    overdue_receivables += amt
            else:
                outstanding_payables += amt
                if tx.payment_status == "overdue" or (tx.due_date and tx.due_date < as_of_date):
                    overdue_payables += amt

    for tx in filtered_txs:
        amt = Decimal(tx.amount)
        if not tx.is_estimate and tx.payment_status == "paid":
            if tx.transaction_type == "income":
                realized_income += amt
            else:
                realized_expenses += amt
        elif tx.is_estimate:
            if tx.transaction_type == "income":
                estimated_future_income += amt
            else:
                estimated_future_expenses += amt

    upcoming_30 = Decimal("0.00")
    upcoming_90 = Decimal("0.00")
    pending_obligations_count = 0
    horizon_30 = as_of_date + timedelta(days=30)
    horizon_90 = as_of_date + timedelta(days=90)

    for ob in obligations:
        if ob.created_at and (latest_created is None or ob.created_at > latest_created):
            latest_created = ob.created_at
        if ob.status == "paid":
            continue
        pending_obligations_count += 1
        amt = Decimal(ob.amount)
        if ob.obligation_type == "receivable":
            outstanding_receivables += amt
            if ob.status == "overdue" or ob.due_date < as_of_date:
                overdue_receivables += amt
        else:
            outstanding_payables += amt
            if ob.status == "overdue" or ob.due_date < as_of_date:
                overdue_payables += amt
            if as_of_date <= ob.due_date <= horizon_30:
                upcoming_30 += amt
            if as_of_date <= ob.due_date <= horizon_90:
                upcoming_90 += amt

    # Also include pending expense transactions with future due/tx dates in upcoming obligations
    for tx in transactions:
        if tx.transaction_type == "expense" and tx.payment_status == "pending":
            eff_date = tx.due_date or tx.transaction_date
            amt = Decimal(tx.amount)
            if as_of_date <= eff_date <= horizon_30:
                upcoming_30 += amt
            if as_of_date <= eff_date <= horizon_90:
                upcoming_90 += amt

    net_realized = q2(realized_income - realized_expenses)

    # Runway safety check: require >= 30 days of historical span OR >= 2 distinct months of actuals
    paid_actual_txs = [tx for tx in actual_txs if tx.payment_status == "paid" and tx.transaction_date <= as_of_date]
    tx_dates = [tx.transaction_date for tx in paid_actual_txs]
    distinct_months = {(d.year, d.month) for d in tx_dates}
    span_days = ((max(tx_dates) - min(tx_dates)).days + 1) if tx_dates else 0
    has_runway_history = len(paid_actual_txs) >= 2 and (span_days >= 30 or len(distinct_months) >= 2)

    estimated_runway_days: int | None = None
    if not has_runway_history:
        runway_status = "insufficient_data"
        runway_note = (
            "Runway requires at least 2 distinct months or 30 days of historical paid records "
            "to avoid misleading extrapolations."
        )
    elif current_cash_balance <= 0:
        estimated_runway_days = 0
        runway_status = "critical"
        runway_note = "Current cash balance is zero or negative."
    else:
        effective_span = max(span_days, 30)
        net_burn_total = ledger_paid_out - ledger_paid_in
        if net_burn_total <= 0:
            runway_status = "cash_positive"
            runway_note = (
                "Historical net cash flow is positive or break-even over the observed period; "
                "burn-based runway is not constrained."
            )
        else:
            daily_net_burn = net_burn_total / Decimal(effective_span)
            estimated_runway_days = int((current_cash_balance / daily_net_burn).to_integral_value(rounding=ROUND_HALF_UP))
            runway_status = "calculated"
            runway_note = (
                f"Current Cash ({current_cash_balance} {business.currency}) / "
                f"Historical Daily Net Burn ({q2(daily_net_burn)} {business.currency}/day over {effective_span} days)."
            )

    all_dates = [tx.transaction_date for tx in transactions]
    coverage = DataCoverage(
        actual_transactions_count=len(actual_txs),
        estimate_transactions_count=estimate_count,
        pending_obligations_count=pending_obligations_count,
        earliest_transaction_date=min(all_dates) if all_dates else None,
        latest_transaction_date=max(all_dates) if all_dates else None,
        last_updated_at=latest_created or business.updated_at,
        has_sufficient_history_for_runway=has_runway_history,
        has_sufficient_history_for_anomalies=len(actual_txs) >= 5,
    )

    return FinancialSummaryResponse(
        business_id=business.id,
        business_name=business.name,
        currency=business.currency,
        as_of_date=as_of_date,
        opening_cash_balance=opening,
        realized_income=q2(realized_income),
        realized_expenses=q2(realized_expenses),
        net_realized_cash_flow=net_realized,
        current_cash_balance=current_cash_balance,
        estimated_future_income=q2(estimated_future_income),
        estimated_future_expenses=q2(estimated_future_expenses),
        upcoming_obligations_30d=q2(upcoming_30),
        upcoming_obligations_90d=q2(upcoming_90),
        outstanding_receivables=q2(outstanding_receivables),
        outstanding_payables=q2(outstanding_payables),
        overdue_receivables=q2(overdue_receivables),
        overdue_payables=q2(overdue_payables),
        estimated_runway_days=estimated_runway_days,
        runway_status=runway_status,
        runway_formula_note=runway_note,
        data_coverage=coverage,
    )


def compute_monthly_trends(
    transactions: list[Transaction],
    start_date: date | None = None,
    end_date: date | None = None,
) -> list[MonthlyCashFlowPoint]:
    """Aggregate monthly inflows and outflows, separating actuals from user estimates."""
    buckets: dict[str, dict[str, Decimal]] = defaultdict(
        lambda: {
            "actual_income": Decimal("0.00"),
            "actual_expenses": Decimal("0.00"),
            "estimated_income": Decimal("0.00"),
            "estimated_expenses": Decimal("0.00"),
        }
    )

    for tx in transactions:
        if start_date and tx.transaction_date < start_date:
            continue
        if end_date and tx.transaction_date > end_date:
            continue

        month_key = tx.transaction_date.strftime("%Y-%m")
        amt = Decimal(tx.amount)
        if tx.is_estimate:
            key = "estimated_income" if tx.transaction_type == "income" else "estimated_expenses"
        else:
            key = "actual_income" if tx.transaction_type == "income" else "actual_expenses"
        buckets[month_key][key] += amt

    points: list[MonthlyCashFlowPoint] = []
    for month in sorted(buckets.keys()):
        b = buckets[month]
        has_actual = (b["actual_income"] > 0) or (b["actual_expenses"] > 0)
        has_estimate = (b["estimated_income"] > 0) or (b["estimated_expenses"] > 0)
        if has_actual and has_estimate:
            kind = "mixed"
        elif has_estimate:
            kind = "estimate"
        else:
            kind = "actual"

        net = (b["actual_income"] + b["estimated_income"]) - (
            b["actual_expenses"] + b["estimated_expenses"]
        )
        points.append(
            MonthlyCashFlowPoint(
                month=month,
                actual_income=q2(b["actual_income"]),
                actual_expenses=q2(b["actual_expenses"]),
                estimated_income=q2(b["estimated_income"]),
                estimated_expenses=q2(b["estimated_expenses"]),
                net_cash_flow=q2(net),
                data_kind=kind,
            )
        )
    return points
