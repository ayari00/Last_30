"""Financial obligation ORM model (upcoming payables and receivables)."""

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class FinancialObligation(Base):
    """Tracks scheduled future payables, receivables, and seasonal commitments."""

    __tablename__ = "financial_obligations"
    __table_args__ = (
        Index("ix_obligations_business_due", "business_id", "due_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    business_id: Mapped[int] = mapped_column(
        ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    description: Mapped[str] = mapped_column(String(300), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="TND")
    due_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    obligation_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default="payable"
    )  # payable | receivable
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending"
    )  # pending | paid | overdue
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="operations")
    counterparty: Mapped[str | None] = mapped_column(String(160), nullable=True)
    is_estimate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    business = relationship("Business", back_populates="obligations")
