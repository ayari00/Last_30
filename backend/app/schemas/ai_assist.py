"""Pydantic schemas for AI-assisted Radar, Forecasting, and Decision Lab suggestions."""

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
