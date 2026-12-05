"""API route handlers for Document Intelligence (invoice/receipt upload & confirmation)."""

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.models.business import Business
from app.models.document import ImportedDocument
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.schemas.document import (
    DocumentConfirmRequest,
    DocumentConfirmResponse,
    ExtractedInvoiceData,
    ImportedDocumentResponse,
)
from app.services.documents.extractor import extract_document_fields, sanitize_filename
from app.services.financial.currency import convert_to_base_currency

router = APIRouter(tags=["documents"])


def _serialize_doc(doc: ImportedDocument) -> ImportedDocumentResponse:
    return ImportedDocumentResponse(
        id=doc.id,
        business_id=doc.business_id,
        filename=doc.filename,
        document_type=doc.document_type,
        extraction_status=doc.extraction_status,
        extracted_data=ExtractedInvoiceData.model_validate(doc.extracted_data),
        created_at=doc.created_at,
    )


@router.post(
    "/api/businesses/{business_id}/documents",
    response_model=ImportedDocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_document_route(
    business_id: int,
    file: UploadFile = File(...),
    document_type: str = Form(default="invoice"),
    consent_to_send_to_ai: bool = Form(default=True),
    db: Session = Depends(get_db),
) -> ImportedDocumentResponse:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    settings = get_settings()
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded document is empty.")
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"Document exceeds maximum allowed size of {settings.max_upload_size_mb} MB.",
        )

    safe_name = sanitize_filename(file.filename or "document")
    try:
        extracted, ext_status = extract_document_fields(
            filename=safe_name,
            content=content,
            business_currency=business.currency,
            use_ai=consent_to_send_to_ai,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    doc = ImportedDocument(
        business_id=business_id,
        filename=safe_name,
        document_type=document_type.strip().lower() or "invoice",
        extraction_status=ext_status,
        extracted_data=extracted.model_dump(mode="json"),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return _serialize_doc(doc)


@router.get(
    "/api/businesses/{business_id}/documents",
    response_model=list[ImportedDocumentResponse],
)
def list_documents_route(business_id: int, db: Session = Depends(get_db)) -> list[ImportedDocumentResponse]:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")
    docs = list(
        db.scalars(
            select(ImportedDocument)
            .where(ImportedDocument.business_id == business_id)
            .order_by(ImportedDocument.created_at.desc(), ImportedDocument.id.desc())
        ).all()
    )
    return [_serialize_doc(d) for d in docs]


@router.get("/api/documents/{document_id}", response_model=ImportedDocumentResponse)
def get_document_route(document_id: int, db: Session = Depends(get_db)) -> ImportedDocumentResponse:
    doc = db.get(ImportedDocument, document_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    return _serialize_doc(doc)


@router.post("/api/documents/{document_id}/confirm", response_model=DocumentConfirmResponse)
def confirm_document_route(
    document_id: int,
    payload: DocumentConfirmRequest,
    db: Session = Depends(get_db),
) -> DocumentConfirmResponse:
    doc = db.get(ImportedDocument, document_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    business = db.get(Business, doc.business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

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

    if doc.extraction_status == "confirmed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This document has already been confirmed and saved.",
        )

    if payload.save_as == "obligation":
        ob = FinancialObligation(
            business_id=business.id,
            description=payload.description.strip(),
            amount=base_amt,
            currency=base_ccy,
            due_date=payload.due_date or payload.transaction_date,
            obligation_type="receivable" if payload.transaction_type == "income" else "payable",
            status=payload.payment_status,
            category=payload.category.strip().lower() or "operations",
            counterparty=payload.counterparty.strip() if payload.counterparty else None,
            is_estimate=False,
        )
        db.add(ob)
        db.flush()
        created_id = ob.id
    else:
        tx = Transaction(
            business_id=business.id,
            transaction_date=payload.transaction_date,
            due_date=payload.due_date,
            description=payload.description.strip(),
            amount=base_amt,
            currency=base_ccy,
            original_amount=orig_amt,
            original_currency=orig_ccy,
            exchange_rate=rate,
            exchange_rate_date=rate_date,
            transaction_type=payload.transaction_type,
            category=payload.category.strip().lower() or "operations",
            counterparty=payload.counterparty.strip() if payload.counterparty else None,
            payment_status=payload.payment_status,
            source="document_ocr",
            is_estimate=False,
        )
        db.add(tx)
        db.flush()
        created_id = tx.id

    doc.extraction_status = "confirmed"
    db.commit()

    return DocumentConfirmResponse(
        document_id=doc.id,
        extraction_status=doc.extraction_status,
        saved_as=payload.save_as,
        created_record_id=created_id,
    )
