"""Pydantic schemas for FinancialObligation API."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ObligationType = Literal["payable", "receivable"]
ObligationStatus = Literal["pending", "paid", "overdue"]


class ObligationBase(BaseModel):
    description: str = Field(..., min_length=1, max_length=300)
    amount: Decimal = Field(..., gt=Decimal("0"))
    currency: str = Field(default="TND", min_length=3, max_length=10)
    due_date: date
    obligation_type: ObligationType = "payable"
    status: ObligationStatus = "pending"
    category: str = Field(default="operations", min_length=1, max_length=80)
    counterparty: str | None = Field(default=None, max_length=160)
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
        return value.strip().lower() or "operations"


class ObligationCreate(ObligationBase):
    pass


class ObligationUpdate(BaseModel):
    description: str | None = Field(default=None, min_length=1, max_length=300)
    amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    due_date: date | None = None
    obligation_type: ObligationType | None = None
    status: ObligationStatus | None = None
    category: str | None = Field(default=None, min_length=1, max_length=80)
    counterparty: str | None = Field(default=None, max_length=160)
    is_estimate: bool | None = None

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip().upper()


class ObligationResponse(ObligationBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    business_id: int
    created_at: datetime
