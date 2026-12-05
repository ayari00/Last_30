"""Pydantic schemas for Document Intelligence upload, extraction, and confirmation."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.transaction import PaymentStatus, TransactionType


class ExtractedInvoiceData(BaseModel):
    invoice_number: str | None = None
    invoice_date: date | None = None
    due_date: date | None = None
    counterparty: str | None = None
    total_amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    currency: str | None = None
    payment_status: PaymentStatus | None = None
    transaction_type: TransactionType | None = None
    description: str | None = None
    category: str = "operations"
    extraction_method: str = "ai_document_extraction"
    extraction_warnings: list[str] = Field(default_factory=list)


class ImportedDocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    business_id: int
    filename: str
    document_type: str
    extraction_status: str
    extracted_data: ExtractedInvoiceData
    created_at: datetime


class DocumentConfirmRequest(BaseModel):
    save_as: Literal["transaction", "obligation"] = "transaction"
    transaction_date: date
    due_date: date | None = None
    description: str = Field(..., min_length=1, max_length=300)
    amount: Decimal = Field(..., gt=Decimal("0"))
    currency: str = Field(..., min_length=3, max_length=10)
    transaction_type: TransactionType
    category: str = Field(default="operations", min_length=1, max_length=80)
    counterparty: str | None = Field(default=None, max_length=160)
    payment_status: PaymentStatus = "pending"
    exchange_rate: Decimal | None = Field(default=None, gt=Decimal("0"))
    exchange_rate_date: date | None = None

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.strip().upper()


class DocumentConfirmResponse(BaseModel):
    document_id: int
    extraction_status: str
    saved_as: Literal["transaction", "obligation"]
    created_record_id: int
