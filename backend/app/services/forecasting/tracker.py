"""Forecast snapshot persistence and realized forecast accuracy tracking."""

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.business import Business
from app.models.forecast_snapshot import ForecastSnapshot
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.financial import ForecastAccuracyItem, ForecastAccuracyResponse
from app.services.financial.calculator import compute_financial_summary, q2


def record_forecast_snapshot(
    db: Session,
    business_id: int,
    snapshot_date: date,
    horizon_days: int,
    model_name: str,
    starting_cash: Decimal,
    projected_ending_cash: Decimal,
) -> ForecastSnapshot:
    """Save or update a point-in-time forecast snapshot for later accuracy verification."""
    target_end = snapshot_date + timedelta(days=horizon_days)
    proj_net = q2(projected_ending_cash - starting_cash)

    existing = db.scalar(
        select(ForecastSnapshot).where(
            ForecastSnapshot.business_id == business_id,
            ForecastSnapshot.snapshot_date == snapshot_date,
            ForecastSnapshot.horizon_days == horizon_days,
        )
    )
    if existing is not None:
        existing.model_name = model_name
        existing.starting_cash = q2(starting_cash)
        existing.projected_ending_cash = q2(projected_ending_cash)
        existing.projected_net_cash_flow = proj_net
        existing.target_end_date = target_end
        db.commit()
        db.refresh(existing)
        return existing

    snap = ForecastSnapshot(
        business_id=business_id,
        snapshot_date=snapshot_date,
        target_end_date=target_end,
        horizon_days=horizon_days,
        model_name=model_name,
        starting_cash=q2(starting_cash),
        projected_ending_cash=q2(projected_ending_cash),
        projected_net_cash_flow=proj_net,
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)
    return snap


def compute_forecast_accuracy(
    db: Session,
    business: Business,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    as_of_date: date,
) -> ForecastAccuracyResponse:
    """Evaluate matured forecast snapshots against actual realized cash outcomes."""
    snapshots = list(
        db.scalars(
            select(ForecastSnapshot)
            .where(ForecastSnapshot.business_id == business.id)
            .order_by(ForecastSnapshot.snapshot_date.desc(), ForecastSnapshot.horizon_days.asc())
        ).all()
    )

    matured_items: list[ForecastAccuracyItem] = []
    abs_errors: list[Decimal] = []
    pending_count = 0

    for snap in snapshots:
        if snap.target_end_date > as_of_date:
            pending_count += 1
            continue

        actual_summary = compute_financial_summary(
            business=business,
            transactions=transactions,
            obligations=obligations,
            as_of_date=snap.target_end_date,
        )
        actual_ending = actual_summary.current_cash_balance
        abs_err = q2(abs(actual_ending - snap.projected_ending_cash))
        abs_errors.append(abs_err)
        matured_items.append(
            ForecastAccuracyItem(
                snapshot_id=snap.id,
                snapshot_date=snap.snapshot_date,
                target_end_date=snap.target_end_date,
                horizon_days=snap.horizon_days,
                model_name=snap.model_name,
                projected_ending_cash=snap.projected_ending_cash,
                actual_ending_cash=actual_ending,
                absolute_error=abs_err,
            )
        )

    realized_mae = (
        q2(sum(abs_errors, Decimal("0.00")) / Decimal(len(abs_errors)))
        if abs_errors
        else None
    )

    return ForecastAccuracyResponse(
        business_id=business.id,
        currency=business.currency,
        matured_count=len(matured_items),
        pending_count=pending_count,
        realized_mae=realized_mae,
        snapshots=matured_items,
    )
