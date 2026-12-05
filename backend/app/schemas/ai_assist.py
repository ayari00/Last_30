"""Pydantic schemas for AI-assisted Radar, Forecasting, and Decision Lab suggestions."""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class AIConsentRequest(BaseModel):
    consent_to_send_to_ai: bool = True
    horizon_days: int = Field(default=30, ge=7, le=180)
    step: Literal["daily", "weekly"] = "daily"


class SuggestedWhatIf(BaseModel):
    title: str
    prompt: str
    rationale: str


class AIChartPoint(BaseModel):
    period_label: str
    projected_cash: Decimal
    low_cash: Decimal
    high_cash: Decimal


class AIRiskWarning(BaseModel):
    id: str
    title: str
    severity: Literal["high", "medium", "low"]
    category: str = "operational"
    evidence: str
    explanation: str
    affected_period: str
    recommended_action: Literal["interventions", "decision-lab", "financial-data"] = "decision-lab"
    action_label: str = "Test in Decision Lab"


class AIRadarDashboardResponse(BaseModel):
    executive_summary: str
    cash_flow_graph_points: list[AIChartPoint] = Field(default_factory=list)
    cash_flow_graph_insight: str
    monthly_trend_graph_insight: str
    risk_alerts_summary: str
    risk_alerts: list[AIRiskWarning] = Field(default_factory=list)
    key_vulnerabilities: list[str] = Field(default_factory=list)
    data_gaps: list[str] = Field(default_factory=list)
    suggested_scenarios: list[SuggestedWhatIf] = Field(default_factory=list)
    disclaimer: str


class AIRadarBrief(BaseModel):
    executive_summary: str
    key_vulnerabilities: list[str]
    data_gaps: list[str] = Field(default_factory=list)
    suggested_scenarios: list[SuggestedWhatIf] = Field(default_factory=list)
    disclaimer: str


class AIForecastReview(BaseModel):
    trajectory_assessment: str
    forecast_reliability: str
    seasonality_and_timing_notes: list[str]
    suggested_forecast_refinements: list[str] = Field(default_factory=list)
    disclaimer: str


class AIScenarioSuggestionsResponse(BaseModel):
    suggestions: list[SuggestedWhatIf]


AssistantLanguage = Literal["en", "fr", "ar", "tn"]


class AIAssistantExplainRequest(BaseModel):
    page: Literal["dashboard", "decision-lab", "interventions", "financial-data", "settings"] = "dashboard"
    language: AssistantLanguage = "en"
    horizon_days: int = Field(default=30, ge=7, le=180)
    step: Literal["daily", "weekly"] = "daily"
    scenario_id: int | None = None
    question: str | None = Field(default=None, max_length=500)
    as_of_date: date | None = None


class AIAssistantExplainResponse(BaseModel):
    language: AssistantLanguage
    headline: str
    spoken_script: str
    key_highlights: list[str] = Field(default_factory=list)
    mood: Literal["calm", "analytical", "caution", "critical"] = "analytical"
    suggested_followups: list[str] = Field(default_factory=list)
