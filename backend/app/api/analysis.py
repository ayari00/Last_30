"""API route handlers for financial summary, cash-flow projections, and risks."""

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.financial import (
    CashFlowResponse,
    FinancialSummaryResponse,
    ForecastAccuracyResponse,
    RadarIntelligenceResponse,
    RisksResponse,
)
from app.services.financial.calculator import compute_financial_summary
from app.services.forecasting.baseline import build_baseline_cash_flow
from app.services.forecasting.ml_forecaster import run_local_ml_forecast
from app.services.forecasting.radar_insights import build_local_radar_intelligence
from app.services.forecasting.tracker import compute_forecast_accuracy, record_forecast_snapshot
from app.services.risk.engine import evaluate_risks

router = APIRouter(tags=["financial-analysis"])


def _load_business_records(
    db: Session, business_id: int
) -> tuple[Business, list[Transaction], list[FinancialObligation]]:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    transactions = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.business_id == business_id)
            .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        ).all()
    )
    obligations = list(
        db.scalars(
            select(FinancialObligation)
            .where(FinancialObligation.business_id == business_id)
            .order_by(FinancialObligation.due_date.asc(), FinancialObligation.id.asc())
        ).all()
    )
    return business, transactions, obligations


@router.get(
    "/api/businesses/{business_id}/financial-summary",
    response_model=FinancialSummaryResponse,
)
def get_financial_summary(
    business_id: int,
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> FinancialSummaryResponse:
    business, transactions, obligations = _load_business_records(db, business_id)
    effective_as_of = as_of_date or date.today()
    return compute_financial_summary(
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=effective_as_of,
        start_date=start_date,
        end_date=end_date,
    )


@router.get(
    "/api/businesses/{business_id}/cash-flow",
    response_model=CashFlowResponse,
)
def get_cash_flow(
    business_id: int,
    horizon_days: int = Query(default=30, ge=7, le=180),
    step: Literal["daily", "weekly"] = Query(default="daily"),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> CashFlowResponse:
    business, transactions, obligations = _load_business_records(db, business_id)
    effective_as_of = as_of_date or date.today()
    summary = compute_financial_summary(
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=effective_as_of,
        start_date=start_date,
        end_date=end_date,
    )
    cf = build_baseline_cash_flow(
        business=business,
        transactions=transactions,
        obligations=obligations,
        current_cash_balance=summary.current_cash_balance,
        as_of_date=effective_as_of,
        horizon_days=horizon_days,
        step=step,
        start_date=start_date,
        end_date=end_date,
    )
    if transactions or obligations:
        record_forecast_snapshot(
            db=db,
            business_id=business_id,
            snapshot_date=effective_as_of,
            horizon_days=horizon_days,
            model_name=cf.forecast_evaluation.selected_model,
            starting_cash=cf.current_cash_balance,
            projected_ending_cash=cf.projected_ending_cash,
        )
    return cf


@router.get(
    "/api/businesses/{business_id}/forecast-accuracy",
    response_model=ForecastAccuracyResponse,
)
def get_forecast_accuracy(
    business_id: int,
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> ForecastAccuracyResponse:
    business, transactions, obligations = _load_business_records(db, business_id)
    return compute_forecast_accuracy(
        db=db,
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date or date.today(),
    )


@router.get(
    "/api/businesses/{business_id}/risks",
    response_model=RisksResponse,
)
def get_risks(
    business_id: int,
    horizon_days: int = Query(default=30, ge=7, le=180),
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> RisksResponse:
    business, transactions, obligations = _load_business_records(db, business_id)
    effective_as_of = as_of_date or date.today()
    summary = compute_financial_summary(
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=effective_as_of,
    )
    cash_flow = build_baseline_cash_flow(
        business=business,
        transactions=transactions,
        obligations=obligations,
        current_cash_balance=summary.current_cash_balance,
        as_of_date=effective_as_of,
        horizon_days=horizon_days,
        step="daily",
    )
    return evaluate_risks(
        summary=summary,
        cash_flow=cash_flow,
        transactions=transactions,
        obligations=obligations,
        as_of_date=effective_as_of,
    )


@router.get(
    "/api/businesses/{business_id}/radar-intelligence",
    response_model=RadarIntelligenceResponse,
)
def get_radar_intelligence(
    business_id: int,
    horizon_days: int = Query(default=30, ge=7, le=180),
    step: Literal["daily", "weekly"] = Query(default="daily"),
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> RadarIntelligenceResponse:
    """Zero-API-key local ML forecasting and Radar intelligence endpoint."""
    business, transactions, obligations = _load_business_records(db, business_id)
    effective_as_of = as_of_date or date.today()
    summary = compute_financial_summary(
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=effective_as_of,
    )
    cash_flow = build_baseline_cash_flow(
        business=business,
        transactions=transactions,
        obligations=obligations,
        current_cash_balance=summary.current_cash_balance,
        as_of_date=effective_as_of,
        horizon_days=horizon_days,
        step=step,
    )
    risks = evaluate_risks(
        summary=summary,
        cash_flow=cash_flow,
        transactions=transactions,
        obligations=obligations,
        as_of_date=effective_as_of,
    )
    ml_output = run_local_ml_forecast(
        transactions=transactions,
        as_of_date=effective_as_of,
        horizon_days=horizon_days,
    )
    return build_local_radar_intelligence(
        business=business,
        summary=summary,
        cash_flow=cash_flow,
        risks=risks,
        ml_output=ml_output,
        transactions=transactions,
        obligations=obligations,
        as_of_date=effective_as_of,
    )
