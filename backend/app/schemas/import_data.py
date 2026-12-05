"""Pydantic schemas for CSV/Excel import preview and confirmation."""

from datetime import date
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.transaction import PaymentStatus, TransactionSource, TransactionType


class ColumnMapping(BaseModel):
    transaction_date: str | None = None
    due_date: str | None = None
    description: str | None = None
    amount: str | None = None
    credit: str | None = None
    debit: str | None = None
    currency: str | None = None
    transaction_type: str | None = None
    category: str | None = None
    counterparty: str | None = None
    payment_status: str | None = None


class ParsedImportRow(BaseModel):
    row_number: int
    status: Literal["valid", "duplicate", "invalid"]
    errors: list[str] = Field(default_factory=list)
    is_duplicate: bool = False
    raw_data: dict[str, Any] = Field(default_factory=dict)
    transaction_date: date | None = None
    due_date: date | None = None
    description: str | None = None
    amount: Decimal | None = None
    currency: str | None = None
    transaction_type: TransactionType | None = None
    category: str = "uncategorized"
    counterparty: str | None = None
    payment_status: PaymentStatus = "paid"
    is_estimate: bool = False


class ImportPreviewResponse(BaseModel):
    filename: str
    file_type: Literal["csv", "xlsx"]
    detected_columns: list[str]
    suggested_mapping: ColumnMapping
    total_rows: int
    valid_count: int
    duplicate_count: int
    invalid_count: int
    rows: list[ParsedImportRow]


class ConfirmedImportRow(BaseModel):
    transaction_date: date
    due_date: date | None = None
    description: str = Field(..., min_length=1, max_length=300)
    amount: Decimal = Field(..., gt=Decimal("0"))
    currency: str = Field(..., min_length=3, max_length=10)
    transaction_type: TransactionType
    category: str = Field(default="uncategorized", min_length=1, max_length=80)
    counterparty: str | None = Field(default=None, max_length=160)
    payment_status: PaymentStatus = "paid"
    is_estimate: bool = False


class ImportConfirmRequest(BaseModel):
    source: TransactionSource = "csv_import"
    rows: list[ConfirmedImportRow]
    skip_duplicates: bool = True


class ImportConfirmResponse(BaseModel):
    accepted_count: int
    skipped_duplicate_count: int
    rejected_count: int
    rejected_reasons: list[str] = Field(default_factory=list)
    created_ids: list[int] = Field(default_factory=list)
