"""API route handlers for transactions and CSV/Excel import."""

from datetime import date
import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.models.business import Business
from app.models.transaction import Transaction
from app.schemas.import_data import (
    ColumnMapping,
    ImportConfirmRequest,
    ImportConfirmResponse,
    ImportPreviewResponse,
)
from app.schemas.transaction import TransactionCreate, TransactionResponse, TransactionUpdate
from app.services.financial.currency import convert_to_base_currency
from app.services.financial.ingestion import (
    confirm_transaction_import,
    preview_transaction_import,
)

router = APIRouter(tags=["transactions"])


def _get_business_or_404(db: Session, business_id: int) -> Business:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")
    return business


@router.post(
    "/api/businesses/{business_id}/transactions",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_transaction(
    business_id: int, payload: TransactionCreate, db: Session = Depends(get_db)
) -> Transaction:
    business = _get_business_or_404(db, business_id)
    try:
        base_amt, base_ccy, orig_amt, orig_ccy, rate, rate_date = convert_to_base_currency(
            amount=payload.amount,
            currency=payload.currency,
            base_currency=business.currency,
            exchange_rate=payload.exchange_rate,
            exchange_rate_date=payload.exchange_rate_date,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    data = payload.model_dump(exclude={"exchange_rate", "exchange_rate_date"})
    data["amount"] = base_amt
    data["currency"] = base_ccy
    tx = Transaction(
        business_id=business_id,
        original_amount=orig_amt,
        original_currency=orig_ccy,
        exchange_rate=rate,
        exchange_rate_date=rate_date,
        **data,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return tx


@router.get(
    "/api/businesses/{business_id}/transactions",
    response_model=list[TransactionResponse],
)
def list_transactions(
    business_id: int,
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    transaction_type: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[Transaction]:
    _get_business_or_404(db, business_id)

    stmt = select(Transaction).where(Transaction.business_id == business_id)
    if start_date is not None:
        stmt = stmt.where(Transaction.transaction_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(Transaction.transaction_date <= end_date)
    if transaction_type is not None:
        stmt = stmt.where(Transaction.transaction_type == transaction_type)

    stmt = stmt.order_by(Transaction.transaction_date.desc(), Transaction.id.desc())
    return list(db.scalars(stmt).all())


@router.put("/api/transactions/{transaction_id}", response_model=TransactionResponse)
def update_transaction(
    transaction_id: int, payload: TransactionUpdate, db: Session = Depends(get_db)
) -> Transaction:
    tx = db.get(Transaction, transaction_id)
    if tx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")

    business = _get_business_or_404(db, tx.business_id)
    updates = payload.model_dump(exclude_unset=True)
    if "currency" in updates and updates["currency"] != business.currency:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Transaction currency must match business base currency '{business.currency}'.",
        )

    for field, value in updates.items():
        setattr(tx, field, value)

    db.commit()
    db.refresh(tx)
    return tx


@router.delete("/api/transactions/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(transaction_id: int, db: Session = Depends(get_db)) -> None:
    tx = db.get(Transaction, transaction_id)
    if tx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    db.delete(tx)
    db.commit()


@router.post(
    "/api/businesses/{business_id}/transactions/import/preview",
    response_model=ImportPreviewResponse,
)
async def preview_import(
    business_id: int,
    file: UploadFile = File(...),
    mapping_json: str | None = Form(default=None),
    db: Session = Depends(get_db),
) -> ImportPreviewResponse:
    business = _get_business_or_404(db, business_id)
    settings = get_settings()
    max_bytes = settings.max_upload_size_mb * 1024 * 1024

    content = await file.read()
    if not content:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.max_upload_size_mb} MB.",
        )

    override_mapping: ColumnMapping | None = None
    if mapping_json:
        try:
            override_mapping = ColumnMapping.model_validate(json.loads(mapping_json))
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Invalid column mapping JSON.",
            ) from exc

    try:
        return preview_transaction_import(
            db=db,
            business_id=business_id,
            business_currency=business.currency,
            filename=file.filename or "upload.csv",
            content=content,
            override_mapping=override_mapping,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/api/businesses/{business_id}/transactions/import",
    response_model=ImportConfirmResponse,
    status_code=status.HTTP_201_CREATED,
)
def confirm_import(
    business_id: int,
    payload: ImportConfirmRequest,
    db: Session = Depends(get_db),
) -> ImportConfirmResponse:
    business = _get_business_or_404(db, business_id)
    return confirm_transaction_import(
        db=db,
        business_id=business_id,
        business_currency=business.currency,
        rows=payload.rows,
        source=payload.source,
        skip_duplicates=payload.skip_duplicates,
    )
