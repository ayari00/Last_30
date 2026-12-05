"""API route handlers for natural-language event interpretation and scenario simulation."""

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.scenario import BusinessEvent, Scenario
from app.models.transaction import Transaction
from app.schemas.scenario import (
    AIExplanation,
    EventInterpretRequest,
    EventInterpretResponse,
    ScenarioComparisonDelta,
    ScenarioCreateRequest,
    ScenarioParameters,
    ScenarioProjectionMetrics,
    ScenarioResponse,
    ScenarioSensitivityBand,
)
from app.services.ai.base import AIOutputValidationError, AIProviderUnavailableError
from app.services.ai.factory import get_ai_provider
from app.services.financial.calculator import q2
from app.services.scenarios.interpreter import interpret_business_event
from app.services.scenarios.simulator import run_scenario_simulation

router = APIRouter(tags=["scenarios"])


def _load_business_context(
    db: Session, business_id: int
) -> tuple[Business, list[Transaction], list[FinancialObligation]]:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    transactions = list(
        db.scalars(select(Transaction).where(Transaction.business_id == business_id)).all()
    )
    obligations = list(
        db.scalars(
            select(FinancialObligation).where(FinancialObligation.business_id == business_id)
        ).all()
    )
    return business, transactions, obligations


def _serialize_scenario(
    scenario: Scenario,
    event: BusinessEvent,
    sensitivity: ScenarioSensitivityBand | None = None,
) -> ScenarioResponse:
    baseline = ScenarioProjectionMetrics.model_validate(scenario.baseline_results)
    stressed = ScenarioProjectionMetrics.model_validate(scenario.scenario_results)
    base_neg = sum(1 for p in baseline.projection if p.ending_cash < Decimal("0.00"))
    stress_neg = sum(1 for p in stressed.projection if p.ending_cash < Decimal("0.00"))
    delta = ScenarioComparisonDelta(
        ending_cash_delta=q2(stressed.ending_cash - baseline.ending_cash),
        lowest_cash_delta=q2(stressed.lowest_cash - baseline.lowest_cash),
        inflows_delta=q2(stressed.total_expected_inflows - baseline.total_expected_inflows),
        outflows_delta=q2(stressed.total_expected_outflows - baseline.total_expected_outflows),
        shortfall_amount=q2(abs(min(Decimal("0.00"), stressed.lowest_cash))),
        additional_shortfall_days=max(0, stress_neg - base_neg),
    )
    if sensitivity is None and stressed.projection and stressed.projection[-1].confidence_low is not None:
        last_pt = stressed.projection[-1]
        lows = [p.confidence_low for p in stressed.projection if p.confidence_low is not None]
        sensitivity = ScenarioSensitivityBand(
            trials=250,
            p10_ending_cash=last_pt.confidence_low,
            p50_ending_cash=stressed.ending_cash,
            p90_ending_cash=last_pt.confidence_high or stressed.ending_cash,
            p10_lowest_cash=min(lows) if lows else stressed.lowest_cash,
            note="P10–P90 parameter sensitivity range across 250 trials (±15% magnitude, ±5 days timing).",
        )
    return ScenarioResponse(
        id=scenario.id,
        business_id=scenario.business_id,
        event_id=scenario.event_id,
        scenario_name=scenario.scenario_name,
        horizon_days=scenario.horizon_days,
        step=scenario.step,
        event_type=event.event_type,
        event_description=event.description,
        parameters=ScenarioParameters.model_validate(event.parameters),
        assumptions=scenario.assumptions,
        baseline_results=baseline,
        scenario_results=stressed,
        comparison=delta,
        sensitivity=sensitivity,
        ai_explanation=(
            AIExplanation.model_validate(scenario.ai_explanation)
            if scenario.ai_explanation
            else None
        ),
        created_at=scenario.created_at,
    )


@router.post(
    "/api/businesses/{business_id}/events/interpret",
    response_model=EventInterpretResponse,
)
def interpret_event_route(
    business_id: int,
    payload: EventInterpretRequest,
    db: Session = Depends(get_db),
) -> EventInterpretResponse:
    if not payload.consent_to_send_to_ai:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit consent is required before sending business context to an external AI provider.",
        )

    business, transactions, obligations = _load_business_context(db, business_id)
    try:
        provider = get_ai_provider()
        return interpret_business_event(
            provider=provider,
            business=business,
            transactions=transactions,
            obligations=obligations,
            user_prompt=payload.prompt,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post(
    "/api/businesses/{business_id}/scenarios",
    response_model=ScenarioResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_scenario_route(
    business_id: int,
    payload: ScenarioCreateRequest,
    db: Session = Depends(get_db),
) -> ScenarioResponse:
    business, transactions, obligations = _load_business_context(db, business_id)
    effective_as_of = payload.as_of_date or date.today()

    baseline_metrics, stressed_metrics, _delta, assumptions, sensitivity = run_scenario_simulation(
        business=business,
        transactions=transactions,
        obligations=obligations,
        params=payload.parameters,
        as_of_date=effective_as_of,
        horizon_days=payload.horizon_days,
        step=payload.step,
    )

    event = BusinessEvent(
        business_id=business_id,
        event_type=payload.parameters.event_type,
        description=payload.description.strip(),
        parameters=payload.parameters.model_dump(mode="json"),
    )
    db.add(event)
    db.flush()

    scenario = Scenario(
        business_id=business_id,
        event_id=event.id,
        scenario_name=payload.scenario_name.strip(),
        horizon_days=payload.horizon_days,
        step=payload.step,
        assumptions=assumptions,
        baseline_results=baseline_metrics.model_dump(mode="json"),
        scenario_results=stressed_metrics.model_dump(mode="json"),
    )
    db.add(scenario)
    db.commit()
    db.refresh(event)
    db.refresh(scenario)
    return _serialize_scenario(scenario, event, sensitivity=sensitivity)


@router.get(
    "/api/businesses/{business_id}/scenarios",
    response_model=list[ScenarioResponse],
)
def list_scenarios_route(business_id: int, db: Session = Depends(get_db)) -> list[ScenarioResponse]:
    business = db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    scenarios = list(
        db.scalars(
            select(Scenario)
            .where(Scenario.business_id == business_id)
            .order_by(Scenario.created_at.desc(), Scenario.id.desc())
        ).all()
    )
    results: list[ScenarioResponse] = []
    for s in scenarios:
        ev = db.get(BusinessEvent, s.event_id)
        if ev is not None:
            results.append(_serialize_scenario(s, ev))
    return results


@router.get("/api/scenarios/{scenario_id}", response_model=ScenarioResponse)
def get_scenario_route(scenario_id: int, db: Session = Depends(get_db)) -> ScenarioResponse:
    scenario = db.get(Scenario, scenario_id)
    if scenario is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario not found.")
    event = db.get(BusinessEvent, scenario.event_id)
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario event not found.")
    return _serialize_scenario(scenario, event)
