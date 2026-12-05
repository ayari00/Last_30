"""Financial transaction ORM model."""

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Transaction(Base):
    """Stores actual historical transactions and user-entered expected cash flows."""

    __tablename__ = "transactions"
    __table_args__ = (
        Index("ix_transactions_business_date", "business_id", "transaction_date"),
        Index("ix_transactions_business_type", "business_id", "transaction_type"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    business_id: Mapped[int] = mapped_column(
        ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    description: Mapped[str] = mapped_column(String(300), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="TND")
    original_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    original_currency: Mapped[str | None] = mapped_column(String(10), nullable=True)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 6), nullable=True)
    exchange_rate_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    transaction_type: Mapped[str] = mapped_column(String(20), nullable=False)  # income | expense
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="uncategorized")
    counterparty: Mapped[str | None] = mapped_column(String(160), nullable=True)
    payment_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="paid"
    )  # paid | pending | overdue
    source: Mapped[str] = mapped_column(
        String(40), nullable=False, default="manual"
    )  # manual | csv_import | excel_import | document_ocr | user_estimate
    is_estimate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    business = relationship("Business", back_populates="transactions")
