"""Business profile ORM model."""

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import Date, DateTime, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Business(Base):
    """Represents a business profile tracked in LAST 30."""

    __tablename__ = "businesses"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    business_type: Mapped[str] = mapped_column(String(60), nullable=False, default="sme")
    industry: Mapped[str] = mapped_column(String(100), nullable=False, default="general")
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="TND")
    opening_cash_balance: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00")
    )
    opening_balance_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    transactions = relationship(
        "Transaction", back_populates="business", cascade="all, delete-orphan"
    )
    obligations = relationship(
        "FinancialObligation", back_populates="business", cascade="all, delete-orphan"
    )
    events = relationship(
        "BusinessEvent", back_populates="business", cascade="all, delete-orphan"
    )
    scenarios = relationship(
        "Scenario", back_populates="business", cascade="all, delete-orphan"
    )
    interventions = relationship(
        "Intervention", back_populates="business", cascade="all, delete-orphan"
    )
    documents = relationship(
        "ImportedDocument", back_populates="business", cascade="all, delete-orphan"
    )
    forecast_snapshots = relationship(
        "ForecastSnapshot", back_populates="business", cascade="all, delete-orphan"
    )
