"""BusinessEvent and Scenario ORM models for What-if Decision Lab."""

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class BusinessEvent(Base):
    """Stores a structured or natural-language business event."""

    __tablename__ = "business_events"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    business_id: Mapped[int] = mapped_column(
        ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_type: Mapped[str] = mapped_column(String(60), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    parameters: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    business = relationship("Business", back_populates="events")
    scenarios = relationship("Scenario", back_populates="event", cascade="all, delete-orphan")


class Scenario(Base):
    """Stores a deterministic baseline vs. stressed simulation and optional AI explanation."""

    __tablename__ = "scenarios"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    business_id: Mapped[int] = mapped_column(
        ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_id: Mapped[int] = mapped_column(
        ForeignKey("business_events.id", ondelete="CASCADE"), nullable=False, index=True
    )
    scenario_name: Mapped[str] = mapped_column(String(200), nullable=False)
    horizon_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    step: Mapped[str] = mapped_column(String(20), nullable=False, default="daily")
    assumptions: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    baseline_results: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    scenario_results: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    ai_explanation: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    business = relationship("Business", back_populates="scenarios")
    event = relationship("BusinessEvent", back_populates="scenarios")
    interventions = relationship(
        "Intervention", back_populates="scenario", cascade="all, delete-orphan"
    )
