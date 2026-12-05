"""API route handlers for business profiles."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.business import Business
from app.models.document import ImportedDocument
from app.models.forecast_snapshot import ForecastSnapshot
from app.models.intervention import Intervention
from app.models.obligation import FinancialObligation
from app.models.scenario import BusinessEvent, Scenario
from app.models.transaction import Transaction
from app.schemas.business import (
    BusinessCreate,
    BusinessResponse,
    BusinessUpdate,
    ResetWorkspaceRequest,
    ResetWorkspaceResponse,
)

router = APIRouter(prefix="/api/businesses", tags=["businesses"])

# Ordered child tables respecting foreign-key dependencies (children before parents).
_CHILD_TABLES = (
    ("deleted_interventions", Intervention),
    ("deleted_scenarios", Scenario),
    ("deleted_events", BusinessEvent),
    ("deleted_forecast_snapshots", ForecastSnapshot),
    ("deleted_documents", ImportedDocument),
    ("deleted_obligations", FinancialObligation),
    ("deleted_transactions", Transaction),
)


def _clear_records(db: Session, business_id: int | None) -> dict[str, int]:
    """Delete child records (and all businesses when business_id is None) and return deleted counts."""
    counts: dict[str, int] = {}
    for key, model in _CHILD_TABLES:
        count_stmt = select(func.count()).select_from(model)
        del_stmt = delete(model)
        if business_id is not None:
            count_stmt = count_stmt.where(model.business_id == business_id)
            del_stmt = del_stmt.where(model.business_id == business_id)
        counts[key] = int(db.scalar(count_stmt) or 0)
        db.execute(del_stmt)

    if business_id is None:
        counts["deleted_businesses"] = int(db.scalar(select(func.count()).select_from(Business)) or 0)
        db.execute(delete(Business))
    else:
        counts["deleted_businesses"] = 0
    return counts


@router.get("", response_model=list[BusinessResponse])
def list_businesses(db: Session = Depends(get_db)) -> list[Business]:
    return list(db.scalars(select(Business).order_by(Business.created_at.desc())).all())


@router.post("", response_model=BusinessResponse, status_code=status.HTTP_201_CREATED)
def create_business(payload: BusinessCreate, db: Session = Depends(get_db)) -> Business:
    business = Business(**payload.model_dump())
    db.add(business)
    db.commit()
    db.refresh(business)
    return business


@router.post("/reset-all", response_model=ResetWorkspaceResponse)
def reset_all_workspace(
    payload: ResetWorkspaceRequest, db: Session = Depends(get_db)
) -> ResetWorkspaceResponse:
    """Permanently delete every business profile and all associated records."""
    if not payload.confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirmation is required to reset all workspace data.",
        )

    counts = _clear_records(db, business_id=None)
    db.commit()
    return ResetWorkspaceResponse(reset=True, scope="workspace", **counts)


@router.post("/{business_id}/reset", response_model=ResetWorkspaceResponse)
def reset_business_data(
    business_id: int, payload: ResetWorkspaceRequest, db: Session = Depends(get_db)
) -> ResetWorkspaceResponse:
    """Clear all financial records, scenarios, and documents for one business while keeping its profile."""
    if not payload.confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirmation is required to reset business data.",
        )
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    counts = _clear_records(db, business_id=business_id)
    db.commit()
    return ResetWorkspaceResponse(reset=True, scope="business", **counts)


@router.get("/{business_id}", response_model=BusinessResponse)
def get_business(business_id: int, db: Session = Depends(get_db)) -> Business:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")
    return business


@router.put("/{business_id}", response_model=BusinessResponse)
def update_business(
    business_id: int, payload: BusinessUpdate, db: Session = Depends(get_db)
) -> Business:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(business, field, value)

    db.commit()
    db.refresh(business)
    return business
