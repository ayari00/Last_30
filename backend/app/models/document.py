"""ImportedDocument ORM model for OCR and invoice extraction."""

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import DateTime, ForeignKey, JSON, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class ImportedDocument(Base):
    """Stores metadata and extracted fields for uploaded invoices/receipts pending confirmation."""

    __tablename__ = "imported_documents"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    business_id: Mapped[int] = mapped_column(
        ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    document_type: Mapped[str] = mapped_column(String(40), nullable=False, default="invoice")
    extraction_status: Mapped[str] = mapped_column(
        String(40), nullable=False, default="extracted"
    )  # extracted | needs_manual_review | confirmed | failed
    extracted_data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    business = relationship("Business", back_populates="documents")
