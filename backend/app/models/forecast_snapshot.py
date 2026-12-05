"""ForecastSnapshot ORM model for tracking forecast error as actual outcomes arrive."""

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Index, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class ForecastSnapshot(Base):
    """Persists point-in-time cash-flow forecasts so realized accuracy can be tracked over time."""

    __tablename__ = "forecast_snapshots"
    __table_args__ = (
        UniqueConstraint(
            "business_id",
            "snapshot_date",
            "horizon_days",
            name="uq_forecast_snapshot_day_horizon",
        ),
        Index("ix_forecast_snapshots_business_target", "business_id", "target_end_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    business_id: Mapped[int] = mapped_column(
        ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    snapshot_date: Mapped[date] = mapped_column(Date, nullable=False)
    target_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    horizon_days: Mapped[int] = mapped_column(Integer, nullable=False)
    model_name: Mapped[str] = mapped_column(String(80), nullable=False)
    starting_cash: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    projected_ending_cash: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    projected_net_cash_flow: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    business = relationship("Business", back_populates="forecast_snapshots")
