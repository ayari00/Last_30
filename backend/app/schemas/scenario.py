"""Pydantic schemas for business events, scenarios, and AI explanations."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.financial import ProjectedCashPoint

EventType = Literal[
    "payment_delay",
    "revenue_decrease",
    "expense_increase",
    "unexpected_expense",
    "supplier_price_increase",
    "production_decrease",
    "harvest_delay",
    "custom_event",
]

ConfidenceLevel = Literal["high", "medium", "low"]


class ScenarioParameters(BaseModel):
    event_type: EventType
    target_counterparty: str | None = Field(default=None, max_length=160)
    target_category: str | None = Field(default=None, max_length=80)
    direction: Literal["inflow", "outflow"] | None = None
    delay_days: int | None = Field(default=None, ge=1, le=365)
    percentage_change: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    amount_change: Decimal | None = Field(default=None, gt=Decimal("0"))
    start_offset_days: int = Field(default=1, ge=0, le=365)
    duration_days: int | None = Field(default=None, ge=1, le=365)
    affected_period: str = "future"


class EventInterpretRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=1500)
    consent_to_send_to_ai: bool = Field(default=True)


class AIInterpretedEvent(BaseModel):
    event_type: EventType
    target_counterparty: str | None = None
    target_category: str | None = None
    direction: Literal["inflow", "outflow"] | None = None
    delay_days: int | None = None
    percentage_change: Decimal | None = None
    amount_change: Decimal | None = None
    start_offset_days: int = 1
    duration_days: int | None = None
    affected_period: str = "future"
    confidence: ConfidenceLevel = "medium"
    needs_clarification: bool = False
    missing_information: list[str] = Field(default_factory=list)
    clarification_questions: list[str] = Field(default_factory=list)


class EventInterpretResponse(BaseModel):
    interpreted: AIInterpretedEvent
    ready_to_simulate: bool
    available_customers: list[str] = Field(default_factory=list)
    available_suppliers: list[str] = Field(default_factory=list)
    available_categories: list[str] = Field(default_factory=list)


class ScenarioCreateRequest(BaseModel):
    scenario_name: str = Field(..., min_length=1, max_length=200)
    description: str = Field(..., min_length=1, max_length=1500)
    parameters: ScenarioParameters
    horizon_days: int = Field(default=30, ge=7, le=180)
    step: Literal["daily", "weekly"] = "daily"
    as_of_date: date | None = None


class ScenarioProjectionMetrics(BaseModel):
    starting_cash: Decimal
    ending_cash: Decimal
    lowest_cash: Decimal
    lowest_cash_date: date | None
    first_shortfall_date: date | None
    total_expected_inflows: Decimal
    total_expected_outflows: Decimal
    projection: list[ProjectedCashPoint]


class ScenarioComparisonDelta(BaseModel):
    ending_cash_delta: Decimal
    lowest_cash_delta: Decimal
    inflows_delta: Decimal
    outflows_delta: Decimal
    shortfall_amount: Decimal
    additional_shortfall_days: int


class ScenarioSensitivityBand(BaseModel):
    trials: int
    p10_ending_cash: Decimal
    p50_ending_cash: Decimal
    p90_ending_cash: Decimal
    p10_lowest_cash: Decimal
    note: str


class ScenarioResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    business_id: int
    event_id: int
    scenario_name: str
    horizon_days: int
    step: str
    event_type: str
    event_description: str
    parameters: ScenarioParameters
    assumptions: list[str]
    baseline_results: ScenarioProjectionMetrics
    scenario_results: ScenarioProjectionMetrics
    comparison: ScenarioComparisonDelta
    sensitivity: ScenarioSensitivityBand | None = None
    ai_explanation: "AIExplanation | None" = None
    created_at: datetime


class AIExplanation(BaseModel):
    summary: str
    affected_variables: list[str]
    pressure_timing: str
    why_it_matters: str
    assumptions_used: list[str]
    missing_information: list[str] = Field(default_factory=list)
    risk_severity: Literal["critical", "high", "moderate", "low"] = "moderate"
    graph_insight: str = ""
    cascading_effects: list[str] = Field(default_factory=list)
    mitigation_actions: list[str] = Field(default_factory=list)


class AIScenarioTrajectoryPoint(BaseModel):
    period_label: str
    baseline_cash: Decimal
    stressed_cash: Decimal
    low_cash: Decimal
    high_cash: Decimal


class AIScenarioBundle(BaseModel):
    explanation: AIExplanation
    ai_graph_points: list[AIScenarioTrajectoryPoint] = Field(default_factory=list)


class DirectAISimulateRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=1500)
    horizon_days: int = Field(default=30, ge=7, le=180)
    step: Literal["daily", "weekly"] = "daily"
    as_of_date: date | None = None


class DirectAISimulateResponse(BaseModel):
    status: Literal["simulated", "needs_clarification"]
    interpreted: AIInterpretedEvent
    scenario: ScenarioResponse | None = None
    ai_graph_points: list[AIScenarioTrajectoryPoint] = Field(default_factory=list)


class AIExplainRequest(BaseModel):
    scenario_id: int
    consent_to_send_to_ai: bool = True


class AIStatusResponse(BaseModel):
    available: bool
    provider: str
    model: str
    reason: str
    privacy_notice: str
