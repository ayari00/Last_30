"""API route handlers for AI provider status and grounded AI assistance across Radar, Forecasting, and Scenarios."""

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.business import Business
from app.models.intervention import Intervention
from app.models.obligation import FinancialObligation
from app.models.scenario import BusinessEvent, Scenario
from app.models.transaction import Transaction
from app.schemas.ai_assist import (
    AIAssistantExplainRequest,
    AIAssistantExplainResponse,
    AIConsentRequest,
    AIForecastReview,
    AIRadarBrief,
    AIRadarDashboardResponse,
    AIScenarioSuggestionsResponse,
)
from app.schemas.scenario import AIExplainRequest, AIExplanation, AIStatusResponse
from app.services.ai.base import AIOutputValidationError, AIProviderUnavailableError
from app.services.ai.explainer import explain_scenario_results
from app.services.ai.factory import get_ai_provider, get_ai_status
from app.services.ai.forecast_advisor import generate_forecast_ai_review
from app.services.ai.radar_advisor import (
    generate_multilingual_assistant_explanation,
    generate_radar_ai_brief,
    generate_radar_ai_dashboard,
    generate_scenario_suggestions,
)
from app.services.financial.calculator import compute_financial_summary
from app.services.forecasting.baseline import build_baseline_cash_flow
from app.services.risk.engine import evaluate_risks

router = APIRouter(tags=["ai"])


def _load_radar_context(
    db: Session,
    business_id: int,
    horizon_days: int,
    step: str,
    as_of_date: date,
):
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    transactions = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.business_id == business_id)
            .order_by(Transaction.transaction_date.asc(), Transaction.id.asc())
        ).all()
    )
    obligations = list(
        db.scalars(
            select(FinancialObligation)
            .where(FinancialObligation.business_id == business_id)
            .order_by(FinancialObligation.due_date.asc(), FinancialObligation.id.asc())
        ).all()
    )

    summary = compute_financial_summary(
        business=business,
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date,
    )
    cash_flow = build_baseline_cash_flow(
        business=business,
        transactions=transactions,
        obligations=obligations,
        current_cash_balance=summary.current_cash_balance,
        as_of_date=as_of_date,
        horizon_days=horizon_days,
        step="weekly" if step == "weekly" else "daily",
    )
    risks = evaluate_risks(
        summary=summary,
        cash_flow=cash_flow,
        transactions=transactions,
        obligations=obligations,
        as_of_date=as_of_date,
    )
    return business, transactions, obligations, summary, cash_flow, risks


@router.get("/api/ai/status", response_model=AIStatusResponse)
def ai_status_route() -> AIStatusResponse:
    info = get_ai_status()
    return AIStatusResponse(
        available=info.available,
        provider=info.provider,
        model=info.model,
        reason=info.reason,
        privacy_notice=info.privacy_notice,
    )


@router.post("/api/ai/explain", response_model=AIExplanation)
def ai_explain_route(payload: AIExplainRequest, db: Session = Depends(get_db)) -> AIExplanation:
    if not payload.consent_to_send_to_ai:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit consent is required before sending calculated metrics to an external AI provider.",
        )

    scenario = db.get(Scenario, payload.scenario_id)
    if scenario is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario not found.")
    business = db.get(Business, scenario.business_id)
    event = db.get(BusinessEvent, scenario.event_id)
    if business is None or event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario context not found.")

    try:
        provider = get_ai_provider()
        explanation = explain_scenario_results(
            provider=provider,
            business=business,
            event=event,
            scenario=scenario,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    scenario.ai_explanation = explanation.model_dump(mode="json")
    db.commit()
    return explanation


@router.post("/api/businesses/{business_id}/radar/ai-brief", response_model=AIRadarBrief)
def ai_radar_brief_route(
    business_id: int,
    payload: AIConsentRequest,
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> AIRadarBrief:
    if not payload.consent_to_send_to_ai:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit consent is required before sending radar metrics to an external AI provider.",
        )

    business, _txs, _obs, summary, cash_flow, risks = _load_radar_context(
        db=db,
        business_id=business_id,
        horizon_days=payload.horizon_days,
        step=payload.step,
        as_of_date=as_of_date or date.today(),
    )

    try:
        provider = get_ai_provider()
        return generate_radar_ai_brief(
            provider=provider,
            business=business,
            summary=summary,
            cash_flow=cash_flow,
            risks=risks,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post("/api/businesses/{business_id}/forecast/ai-review", response_model=AIForecastReview)
def ai_forecast_review_route(
    business_id: int,
    payload: AIConsentRequest,
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> AIForecastReview:
    if not payload.consent_to_send_to_ai:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit consent is required before sending forecast metrics to an external AI provider.",
        )

    business, _txs, _obs, summary, cash_flow, _risks = _load_radar_context(
        db=db,
        business_id=business_id,
        horizon_days=payload.horizon_days,
        step=payload.step,
        as_of_date=as_of_date or date.today(),
    )

    try:
        provider = get_ai_provider()
        return generate_forecast_ai_review(
            provider=provider,
            business=business,
            summary=summary,
            cash_flow=cash_flow,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post(
    "/api/businesses/{business_id}/scenarios/ai-suggestions",
    response_model=AIScenarioSuggestionsResponse,
)
def ai_scenario_suggestions_route(
    business_id: int,
    payload: AIConsentRequest,
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> AIScenarioSuggestionsResponse:
    if not payload.consent_to_send_to_ai:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit consent is required before sending business context to an external AI provider.",
        )

    business, txs, obs, summary, _cash_flow, risks = _load_radar_context(
        db=db,
        business_id=business_id,
        horizon_days=payload.horizon_days,
        step=payload.step,
        as_of_date=as_of_date or date.today(),
    )
    counterparties = sorted(
        {tx.counterparty.strip() for tx in txs if tx.counterparty}
        | {ob.counterparty.strip() for ob in obs if ob.counterparty}
    )

    try:
        provider = get_ai_provider()
        return generate_scenario_suggestions(
            provider=provider,
            business=business,
            summary=summary,
            risks=risks,
            counterparties=counterparties,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post(
    "/api/businesses/{business_id}/radar/ai-dashboard",
    response_model=AIRadarDashboardResponse,
)
def ai_radar_dashboard_route(
    business_id: int,
    payload: AIConsentRequest,
    as_of_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
) -> AIRadarDashboardResponse:
    if not payload.consent_to_send_to_ai:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit consent is required before sending radar metrics to an external AI provider.",
        )

    business, txs, obs, summary, cash_flow, risks = _load_radar_context(
        db=db,
        business_id=business_id,
        horizon_days=payload.horizon_days,
        step=payload.step,
        as_of_date=as_of_date or date.today(),
    )

    try:
        provider = get_ai_provider()
        return generate_radar_ai_dashboard(
            provider=provider,
            business=business,
            summary=summary,
            cash_flow=cash_flow,
            risks=risks,
            transactions=txs,
            obligations=obs,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post(
    "/api/businesses/{business_id}/assistant/explain",
    response_model=AIAssistantExplainResponse,
)
def ai_assistant_explain_route(
    business_id: int,
    payload: AIAssistantExplainRequest,
    db: Session = Depends(get_db),
) -> AIAssistantExplainResponse:
    """Generate a multilingual natural-language voice-over briefing for the 3D AI Avatar."""
    business, txs, obs, summary, cash_flow, risks = _load_radar_context(
        db=db,
        business_id=business_id,
        horizon_days=payload.horizon_days,
        step=payload.step,
        as_of_date=payload.as_of_date or date.today(),
    )

    scenario: Scenario | None = None
    event: BusinessEvent | None = None
    interventions: list[Intervention] = []
    if payload.scenario_id is not None:
        scenario = db.get(Scenario, payload.scenario_id)
        if scenario is not None and scenario.business_id == business_id:
            event = db.get(BusinessEvent, scenario.event_id)
            interventions = list(
                db.scalars(
                    select(Intervention)
                    .where(Intervention.scenario_id == scenario.id)
                    .order_by(Intervention.id.asc())
                ).all()
            )
        else:
            scenario = None

    try:
        provider = get_ai_provider()
        return generate_multilingual_assistant_explanation(
            provider=provider,
            business=business,
            summary=summary,
            cash_flow=cash_flow,
            risks=risks,
            transactions=txs,
            obligations=obs,
            page=payload.page,
            language=payload.language,
            scenario=scenario,
            event=event,
            interventions=interventions,
            question=payload.question,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
