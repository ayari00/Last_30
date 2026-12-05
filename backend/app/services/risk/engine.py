"""Transparent statistical anomaly detection and financial risk indicators."""

from collections import defaultdict
from datetime import date
from decimal import Decimal
import statistics

from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.financial import (
    AnomalyItem,
    CashFlowResponse,
    FinancialSummaryResponse,
    RiskAlert,
    RisksResponse,
)
from app.services.financial.calculator import q2

MIN_ANOMALY_OBSERVATIONS = 5


def detect_statistical_anomalies(transactions: list[Transaction]) -> tuple[list[AnomalyItem], bool, str]:
    """
    Detect unusual transaction amounts using Median + IQR / MAD per transaction type.
    Only activates when >= 5 actual historical transactions exist for a given type.
    Never claims that an anomaly represents fraud or business failure.
    """
    anomalies: list[AnomalyItem] = []
    activated = False

    for tx_type in ("income", "expense"):
        subset = [
            tx for tx in transactions
            if not tx.is_estimate and tx.transaction_type == tx_type
        ]
        if len(subset) < MIN_ANOMALY_OBSERVATIONS:
            continue

        activated = True
        amounts = sorted(float(tx.amount) for tx in subset)
        median_val = statistics.median(amounts)
        abs_devs = [abs(a - median_val) for a in amounts]
        mad = statistics.median(abs_devs)

        # Robust modified z-score threshold; if MAD == 0 (clustered amounts), fall back to 2x median
        for tx in subset:
            val = float(tx.amount)
            is_unusual = False
            if mad > 0:
                modified_z = 0.6745 * (val - median_val) / mad
                if abs(modified_z) >= 3.5:
                    is_unusual = True
                    dev_note = f"Modified Z-score {modified_z:.2f} vs median {median_val:.2f} (MAD={mad:.2f})."
            elif median_val > 0 and (val >= median_val * 2.5 or val <= median_val * 0.2):
                is_unusual = True
                dev_note = f"Amount {val:.2f} deviates sharply from clustered median {median_val:.2f}."

            if is_unusual:
                anomalies.append(
                    AnomalyItem(
                        transaction_id=tx.id,
                        transaction_date=tx.transaction_date,
                        description=tx.description,
                        transaction_type=tx.transaction_type,
                        amount=q2(Decimal(tx.amount)),
                        baseline_median=q2(Decimal(str(median_val))),
                        deviation_note=dev_note,
                    )
                )

    method_note = (
        "Robust Median + MAD deviation (|modified Z| >= 3.5) evaluated separately for actual "
        f"income and expense records (requires >= {MIN_ANOMALY_OBSERVATIONS} records per type). "
        "Anomalies indicate statistical outliers for review, not fraud or failure."
    )
    return anomalies, activated, method_note


def evaluate_risks(
    summary: FinancialSummaryResponse,
    cash_flow: CashFlowResponse,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    as_of_date: date,
) -> RisksResponse:
    """Evaluate transparent, evidence-backed financial risk rules."""
    alerts: list[RiskAlert] = []
    ccy = summary.currency

    # 1. Negative projected cash balance
    if cash_flow.first_shortfall_date is not None:
        alerts.append(
            RiskAlert(
                id="negative_projected_cash",
                title="Projected Cash Shortfall",
                severity="high",
                category="liquidity",
                evidence=(
                    f"Projected cash reaches {cash_flow.lowest_projected_cash} {ccy} "
                    f"(first negative on {cash_flow.first_shortfall_date.isoformat()})."
                ),
                affected_period=f"{as_of_date.isoformat()} to {(as_of_date.fromordinal(as_of_date.toordinal() + cash_flow.horizon_days)).isoformat()}",
                explanation=(
                    "Expected outflows exceed current cash plus expected inflows during the projection horizon."
                ),
                suggested_next_step=(
                    "Open Intervention Comparator to test delaying supplier payments, accelerating receivables, or trimming discretionary costs."
                ),
            )
        )

    # 2. Insufficient current cash to cover upcoming 30-day obligations
    if summary.upcoming_obligations_30d > summary.current_cash_balance:
        gap = q2(summary.upcoming_obligations_30d - summary.current_cash_balance)
        alerts.append(
            RiskAlert(
                id="obligations_coverage_gap_30d",
                title="Insufficient Cash for 30-Day Obligations",
                severity="high" if summary.current_cash_balance < summary.upcoming_obligations_30d else "medium",
                category="obligations",
                evidence=(
                    f"30-day upcoming obligations total {summary.upcoming_obligations_30d} {ccy} "
                    f"vs current cash balance of {summary.current_cash_balance} {ccy} (gap: {gap} {ccy})."
                ),
                affected_period="Next 30 days",
                explanation=(
                    "Current cash on hand alone cannot cover all known payables due within 30 days without timely customer collections."
                ),
                suggested_next_step=(
                    "Verify due dates on expected receivables and prioritize critical obligations."
                ),
            )
        )

    # 3 & 4. Increasing expenses / declining income (actual monthly trends)
    actual_only = [tx for tx in transactions if not tx.is_estimate and tx.payment_status == "paid"]
    from app.services.financial.calculator import compute_monthly_trends

    actual_months = compute_monthly_trends(actual_only)
    if len(actual_months) >= 2:
        prev_m = actual_months[-2]
        curr_m = actual_months[-1]
        if prev_m.actual_expenses > 0:
            exp_change = (curr_m.actual_expenses - prev_m.actual_expenses) / prev_m.actual_expenses
            if exp_change >= Decimal("0.20"):
                pct = q2(exp_change * Decimal("100"))
                alerts.append(
                    RiskAlert(
                        id="increasing_expenses",
                        title="Rising Monthly Expenses",
                        severity="medium" if pct < Decimal("40") else "high",
                        category="cost_pressure",
                        evidence=(
                            f"{curr_m.month} expenses ({curr_m.actual_expenses} {ccy}) increased by {pct}% "
                            f"compared to {prev_m.month} ({prev_m.actual_expenses} {ccy})."
                        ),
                        affected_period=f"{prev_m.month} -> {curr_m.month}",
                        explanation="Operating outflows rose sharply between the two most recent actual months.",
                        suggested_next_step="Review largest expense categories and test supplier price shock sensitivity in Decision Lab.",
                    )
                )

        if prev_m.actual_income > 0:
            inc_change = (curr_m.actual_income - prev_m.actual_income) / prev_m.actual_income
            if inc_change <= Decimal("-0.20"):
                pct = q2(abs(inc_change) * Decimal("100"))
                alerts.append(
                    RiskAlert(
                        id="declining_income",
                        title="Declining Monthly Income",
                        severity="medium" if pct < Decimal("35") else "high",
                        category="revenue",
                        evidence=(
                            f"{curr_m.month} income ({curr_m.actual_income} {ccy}) fell by {pct}% "
                            f"compared to {prev_m.month} ({prev_m.actual_income} {ccy})."
                        ),
                        affected_period=f"{prev_m.month} -> {curr_m.month}",
                        explanation="Realized inflows dropped materially compared to the previous month.",
                        suggested_next_step="Confirm whether decline is seasonal or requires revenue/cost adjustment.",
                    )
                )

    # 5. Overdue receivables
    if summary.overdue_receivables > 0:
        overdue_items = [
            tx.description
            for tx in transactions
            if tx.transaction_type == "income"
            and (tx.payment_status == "overdue" or (tx.payment_status == "pending" and tx.due_date and tx.due_date < as_of_date))
        ] + [
            ob.description
            for ob in obligations
            if ob.obligation_type == "receivable"
            and ob.status != "paid"
            and (ob.status == "overdue" or ob.due_date < as_of_date)
        ]
        sample = ", ".join(overdue_items[:3])
        alerts.append(
            RiskAlert(
                id="overdue_receivables",
                title="Overdue Customer Receivables",
                severity="high",
                category="receivables",
                evidence=(
                    f"{summary.overdue_receivables} {ccy} in overdue receivables "
                    f"(items: {sample})."
                ),
                affected_period=f"As of {as_of_date.isoformat()}",
                explanation="Uncollected past-due invoices reduce realized liquidity and are excluded from baseline cash inflows until resolved.",
                suggested_next_step="Follow up on overdue invoices or simulate partial collection in Intervention Comparator.",
            )
        )

    # 6. High dependence on a single customer
    customer_totals: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    customer_tagged_income_count = 0
    for tx in transactions:
        if tx.transaction_type == "income" and not tx.is_estimate and tx.counterparty:
            customer_totals[tx.counterparty.strip()] += Decimal(tx.amount)
            customer_tagged_income_count += 1

    if customer_tagged_income_count >= 2 and len(customer_totals) >= 1:
        total_tagged = sum(customer_totals.values(), Decimal("0.00"))
        if total_tagged > 0:
            top_customer, top_amount = max(customer_totals.items(), key=lambda kv: kv[1])
            share_pct = q2((top_amount / total_tagged) * Decimal("100"))
            if share_pct >= Decimal("40.00") and len(customer_totals) >= 2:
                alerts.append(
                    RiskAlert(
                        id="customer_concentration",
                        title="High Single-Customer Dependence",
                        severity="medium" if share_pct < Decimal("65") else "high",
                        category="concentration",
                        evidence=(
                            f"Customer '{top_customer}' accounts for {share_pct}% "
                            f"({top_amount} {ccy} of {q2(total_tagged)} {ccy} customer-tagged income)."
                        ),
                        affected_period="Recorded history",
                        explanation="Heavy reliance on one customer increases liquidity vulnerability if that customer delays payment.",
                        suggested_next_step="Simulate a payment delay from this customer in What-if Decision Lab.",
                    )
                )

    # 7. Unusual transaction amounts (statistical anomalies)
    anomalies, anomaly_active, anomaly_note = detect_statistical_anomalies(transactions)
    if anomalies:
        top_anom = anomalies[0]
        alerts.append(
            RiskAlert(
                id="unusual_transaction_amount",
                title="Unusual Transaction Amount Detected",
                severity="low",
                category="anomaly",
                evidence=(
                    f"{len(anomalies)} outlier transaction(s) detected; e.g., '{top_anom.description}' "
                    f"for {top_anom.amount} {ccy} vs median {top_anom.baseline_median} {ccy}."
                ),
                affected_period=top_anom.transaction_date.isoformat(),
                explanation=top_anom.deviation_note,
                suggested_next_step="Confirm whether this amount is an expected one-off event or an entry typo.",
            )
        )

    return RisksResponse(
        business_id=summary.business_id,
        currency=ccy,
        as_of_date=as_of_date,
        horizon_days=cash_flow.horizon_days,
        alerts=alerts,
        anomalies=anomalies,
        anomaly_detection_active=anomaly_active,
        anomaly_method_note=anomaly_note,
    )
