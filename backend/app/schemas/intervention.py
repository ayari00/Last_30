"""Pydantic schemas for Intervention Comparator."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.scenario import ScenarioProjectionMetrics

InterventionType = Literal[
    "delay_supplier_payment",
    "request_customer_advance",
    "reduce_discretionary_expenses",
    "postpone_planned_purchase",
    "accelerate_invoice_collection",
    "adjust_operational_spending",
    "explore_short_term_financing",
    "combined_bundle",
]


class InterventionCatalogItem(BaseModel):
    intervention_type: InterventionType
    label: str
    description: str
    default_trade_offs: list[str]
    supports_days_shifted: bool = False
    supports_percentage: bool = False
    supports_fixed_amount: bool = False
    supports_target_counterparty: bool = False
    supports_target_category: bool = False


class InterventionParameters(BaseModel):
    intervention_type: InterventionType
    days_shifted: int | None = Field(default=None, ge=1, le=365)
    percentage: Decimal | None = Field(default=None, gt=Decimal("0"), le=Decimal("100"))
    fixed_amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    advance_offset_days: int = Field(default=3, ge=1, le=180)
    target_counterparty: str | None = Field(default=None, max_length=160)
    target_category: str | None = Field(default=None, max_length=80)
    financing_cost_pct: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("50"))


class InterventionCreateRequest(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    parameters: InterventionParameters
    bundle_actions: list[InterventionParameters] | None = Field(default=None, min_length=2, max_length=5)
    as_of_date: date | None = None


class InterventionActionStep(BaseModel):
    target_date: date
    action: str
    expected_effect: str


class InterventionImpactMetrics(BaseModel):
    cash_improvement_vs_stressed: Decimal
    lowest_cash_improvement_vs_stressed: Decimal
    shortfall_reduction: Decimal
    additional_cash_availability: Decimal
    obligations_deferred_or_reduced: Decimal


class InterventionCalculatedResults(BaseModel):
    projection_metrics: ScenarioProjectionMetrics
    impact: InterventionImpactMetrics
    assumptions: list[str]
    action_timeline: list[InterventionActionStep] = Field(default_factory=list)
    bundle_actions: list[InterventionParameters] = Field(default_factory=list)


class InterventionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    business_id: int
    scenario_id: int
    name: str
    intervention_type: InterventionType
    parameters: InterventionParameters
    calculated_results: InterventionCalculatedResults
    trade_offs: list[str]
    created_at: datetime


class InterventionListResponse(BaseModel):
    scenario_id: int
    scenario_name: str
    currency: str
    baseline_results: ScenarioProjectionMetrics
    stressed_results: ScenarioProjectionMetrics
    interventions: list[InterventionResponse]
    numerically_strongest_intervention_id: int | None = None
    numerically_strongest_note: str | None = None


class AIInterventionCompareRequest(BaseModel):
    consent_to_send_to_ai: bool = True


class AIInterventionRecommendation(BaseModel):
    strongest_option_name: str
    numerical_rationale: str
    trade_off_analysis: list[str]
    missing_information: list[str] = Field(default_factory=list)
    additional_suggested_actions: list[str] = Field(default_factory=list)
    disclaimer: str
    graph_insight: str = ""
    survival_verdict: str = ""
    recommended_execution_steps: list[str] = Field(default_factory=list)


class AIProposedInterventionSpec(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    rationale: str = ""
    parameters: InterventionParameters
    bundle_actions: list[InterventionParameters] | None = None


class AIProposedStrategyPlan(BaseModel):
    strategies: list[AIProposedInterventionSpec] = Field(default_factory=list)


class AIOptimizeRequest(BaseModel):
    as_of_date: date | None = None
    replace_existing: bool = False


class AIOptimizeResponse(BaseModel):
    comparison: InterventionListResponse
    recommendation: AIInterventionRecommendation
