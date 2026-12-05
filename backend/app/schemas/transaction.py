"""Pydantic schemas for Transaction API."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

TransactionType = Literal["income", "expense"]
PaymentStatus = Literal["paid", "pending", "overdue"]
TransactionSource = Literal["manual", "csv_import", "excel_import", "document_ocr", "user_estimate"]


class TransactionBase(BaseModel):
    transaction_date: date
    due_date: date | None = None
    description: str = Field(..., min_length=1, max_length=300)
    amount: Decimal = Field(..., gt=Decimal("0"))
    currency: str = Field(default="TND", min_length=3, max_length=10)
    transaction_type: TransactionType
    category: str = Field(default="uncategorized", min_length=1, max_length=80)
    counterparty: str | None = Field(default=None, max_length=160)
    payment_status: PaymentStatus = "paid"
    source: TransactionSource = "manual"
    is_estimate: bool = False

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if not cleaned.isalpha() or len(cleaned) < 3:
            raise ValueError("Currency must be a valid alphabetic code.")
        return cleaned

    @field_validator("category")
    @classmethod
    def normalize_category(cls, value: str) -> str:
        return value.strip().lower() or "uncategorized"


class TransactionCreate(TransactionBase):
    exchange_rate: Decimal | None = Field(default=None, gt=Decimal("0"))
    exchange_rate_date: date | None = None


class TransactionUpdate(BaseModel):
    transaction_date: date | None = None
    due_date: date | None = None
    description: str | None = Field(default=None, min_length=1, max_length=300)
    amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    transaction_type: TransactionType | None = None
    category: str | None = Field(default=None, min_length=1, max_length=80)
    counterparty: str | None = Field(default=None, max_length=160)
    payment_status: PaymentStatus | None = None
    is_estimate: bool | None = None

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip().upper()


class TransactionResponse(TransactionBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    business_id: int
    original_amount: Decimal | None = None
    original_currency: str | None = None
    exchange_rate: Decimal | None = None
    exchange_rate_date: date | None = None
    created_at: datetime
