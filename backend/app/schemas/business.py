"""Pydantic schemas for Business API."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

BusinessType = Literal["startup", "sme", "agriculture", "cooperative", "freelance", "other"]


class BusinessBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    business_type: BusinessType = "sme"
    industry: str = Field(default="general", min_length=1, max_length=100)
    currency: str = Field(default="TND", min_length=3, max_length=10)
    opening_cash_balance: Decimal = Field(default=Decimal("0.00"))
    opening_balance_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if not cleaned.isalpha() or len(cleaned) < 3:
            raise ValueError("Currency must be a valid alphabetic code such as TND, USD, or EUR.")
        return cleaned


class BusinessCreate(BusinessBase):
    pass


class BusinessUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    business_type: BusinessType | None = None
    industry: str | None = Field(default=None, min_length=1, max_length=100)
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    opening_cash_balance: Decimal | None = None
    opening_balance_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        if not cleaned.isalpha() or len(cleaned) < 3:
            raise ValueError("Currency must be a valid alphabetic code such as TND, USD, or EUR.")
        return cleaned


class BusinessResponse(BusinessBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


class ResetWorkspaceRequest(BaseModel):
    confirm: bool = False


class ResetWorkspaceResponse(BaseModel):
    reset: bool
    scope: Literal["workspace", "business"]
    deleted_businesses: int = 0
    deleted_transactions: int = 0
    deleted_obligations: int = 0
    deleted_events: int = 0
    deleted_scenarios: int = 0
    deleted_interventions: int = 0
    deleted_documents: int = 0
    deleted_forecast_snapshots: int = 0
