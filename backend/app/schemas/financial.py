"""Pydantic schemas for financial summary, cash flow projections, and risk alerts."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class DataCoverage(BaseModel):
    actual_transactions_count: int
    estimate_transactions_count: int
    pending_obligations_count: int
    earliest_transaction_date: date | None
    latest_transaction_date: date | None
    last_updated_at: datetime | None
    has_sufficient_history_for_runway: bool
    has_sufficient_history_for_anomalies: bool


class FinancialSummaryResponse(BaseModel):
    business_id: int
    business_name: str
    currency: str
    as_of_date: date
    opening_cash_balance: Decimal
    realized_income: Decimal
    realized_expenses: Decimal
    net_realized_cash_flow: Decimal
    current_cash_balance: Decimal
    estimated_future_income: Decimal
    estimated_future_expenses: Decimal
    upcoming_obligations_30d: Decimal
    upcoming_obligations_90d: Decimal
    outstanding_receivables: Decimal
    outstanding_payables: Decimal
    overdue_receivables: Decimal
    overdue_payables: Decimal
    estimated_runway_days: int | None
    runway_status: str
    runway_formula_note: str
    data_coverage: DataCoverage


class MonthlyCashFlowPoint(BaseModel):
    month: str
    actual_income: Decimal
    actual_expenses: Decimal
    estimated_income: Decimal
    estimated_expenses: Decimal
    net_cash_flow: Decimal
    data_kind: Literal["actual", "mixed", "estimate"]


class ProjectedCashPoint(BaseModel):
    period_label: str
    date: date
    starting_cash: Decimal
    expected_inflows: Decimal
    expected_outflows: Decimal
    net_change: Decimal
    ending_cash: Decimal
    confidence_low: Decimal | None = None
    confidence_high: Decimal | None = None
    inflow_sources: dict[str, Decimal] = Field(default_factory=dict)
    outflow_sources: dict[str, Decimal] = Field(default_factory=dict)


class ForecastModelComparison(BaseModel):
    model_name: str
    display_name: str
    mae: Decimal
    rmse: Decimal
    sample_count: int
    selected: bool = False


class ForecastEvaluation(BaseModel):
    evaluated: bool
    method: str
    selected_model: str = "explicit_only"
    selected_model_label: str = "Explicit Obligations & Estimates Only"
    baseline_mae: Decimal | None = None
    moving_avg_mae: Decimal | None = None
    model_comparisons: list[ForecastModelComparison] = Field(default_factory=list)
    note: str


class CashFlowResponse(BaseModel):
    business_id: int
    currency: str
    as_of_date: date
    horizon_days: int
    step: Literal["daily", "weekly"]
    current_cash_balance: Decimal
    projected_ending_cash: Decimal
    lowest_projected_cash: Decimal
    lowest_cash_date: date | None
    first_shortfall_date: date | None
    assumptions: list[str]
    monthly_trends: list[MonthlyCashFlowPoint]
    projection: list[ProjectedCashPoint]
    forecast_evaluation: ForecastEvaluation


class RiskAlert(BaseModel):
    id: str
    title: str
    severity: Literal["high", "medium", "low"]
    category: str
    evidence: str
    affected_period: str
    explanation: str
    suggested_next_step: str


class AnomalyItem(BaseModel):
    transaction_id: int
    transaction_date: date
    description: str
    transaction_type: str
    amount: Decimal
    baseline_median: Decimal
    deviation_note: str


class RisksResponse(BaseModel):
    business_id: int
    currency: str
    as_of_date: date
    horizon_days: int
    alerts: list[RiskAlert]
    anomalies: list[AnomalyItem]
    anomaly_detection_active: bool
    anomaly_method_note: str


class RadarSuggestedScenario(BaseModel):
    title: str
    prompt: str
    rationale: str


class RadarIntelligenceResponse(BaseModel):
    business_id: int
    currency: str
    as_of_date: date
    selected_model: str
    selected_model_label: str
    executive_summary: str
    forecast_reliability: str
    timing_and_seasonality_notes: list[str]
    data_gaps: list[str] = Field(default_factory=list)
    model_comparisons: list[ForecastModelComparison] = Field(default_factory=list)
    suggested_scenarios: list[RadarSuggestedScenario] = Field(default_factory=list)


class ForecastAccuracyItem(BaseModel):
    snapshot_id: int
    snapshot_date: date
    target_end_date: date
    horizon_days: int
    model_name: str
    projected_ending_cash: Decimal
    actual_ending_cash: Decimal
    absolute_error: Decimal


class ForecastAccuracyResponse(BaseModel):
    business_id: int
    currency: str
    matured_count: int
    pending_count: int
    realized_mae: Decimal | None = None
    snapshots: list[ForecastAccuracyItem] = Field(default_factory=list)
