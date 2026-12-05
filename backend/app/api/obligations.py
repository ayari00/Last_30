"""API route handlers for financial obligations (payables and receivables)."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.schemas.obligation import ObligationCreate, ObligationResponse, ObligationUpdate

router = APIRouter(tags=["obligations"])


def _get_business_or_404(db: Session, business_id: int) -> Business:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")
    return business


@router.post(
    "/api/businesses/{business_id}/obligations",
    response_model=ObligationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_obligation(
    business_id: int, payload: ObligationCreate, db: Session = Depends(get_db)
) -> FinancialObligation:
    business = _get_business_or_404(db, business_id)
    if payload.currency != business.currency:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Obligation currency '{payload.currency}' must match business base currency '{business.currency}'.",
        )
    ob = FinancialObligation(business_id=business_id, **payload.model_dump())
    db.add(ob)
    db.commit()
    db.refresh(ob)
    return ob


@router.get(
    "/api/businesses/{business_id}/obligations",
    response_model=list[ObligationResponse],
)
def list_obligations(business_id: int, db: Session = Depends(get_db)) -> list[FinancialObligation]:
    _get_business_or_404(db, business_id)
    stmt = (
        select(FinancialObligation)
        .where(FinancialObligation.business_id == business_id)
        .order_by(FinancialObligation.due_date.asc(), FinancialObligation.id.desc())
    )
    return list(db.scalars(stmt).all())


@router.put("/api/obligations/{obligation_id}", response_model=ObligationResponse)
def update_obligation(
    obligation_id: int, payload: ObligationUpdate, db: Session = Depends(get_db)
) -> FinancialObligation:
    ob = db.get(FinancialObligation, obligation_id)
    if ob is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Obligation not found.")

    business = _get_business_or_404(db, ob.business_id)
    updates = payload.model_dump(exclude_unset=True)
    if "currency" in updates and updates["currency"] != business.currency:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Obligation currency must match business base currency '{business.currency}'.",
        )

    for field, value in updates.items():
        setattr(ob, field, value)

    db.commit()
    db.refresh(ob)
    return ob


@router.delete("/api/obligations/{obligation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_obligation(obligation_id: int, db: Session = Depends(get_db)) -> None:
    ob = db.get(FinancialObligation, obligation_id)
    if ob is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Obligation not found.")
    db.delete(ob)
    db.commit()
