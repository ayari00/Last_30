"""API route handlers for Intervention Comparator."""

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.business import Business
from app.models.intervention import Intervention
from app.models.obligation import FinancialObligation
from app.models.scenario import BusinessEvent, Scenario
from app.models.transaction import Transaction
from app.schemas.intervention import (
    AIInterventionCompareRequest,
    AIInterventionRecommendation,
    InterventionCalculatedResults,
    InterventionCatalogItem,
    InterventionCreateRequest,
    InterventionListResponse,
    InterventionParameters,
    InterventionResponse,
)
from app.schemas.scenario import ScenarioProjectionMetrics
from app.services.ai.base import AIOutputValidationError, AIProviderUnavailableError
from app.services.ai.factory import get_ai_provider
from app.services.interventions.advisor import compare_interventions_with_ai
from app.services.interventions.library import INTERVENTION_CATALOG, list_intervention_catalog
from app.services.interventions.simulator import run_intervention_simulation

router = APIRouter(tags=["interventions"])


def _serialize_intervention(item: Intervention) -> InterventionResponse:
    return InterventionResponse(
        id=item.id,
        business_id=item.business_id,
        scenario_id=item.scenario_id,
        name=item.name,
        intervention_type=item.intervention_type,  # type: ignore[arg-type]
        parameters=InterventionParameters.model_validate(item.parameters),
        calculated_results=InterventionCalculatedResults.model_validate(item.calculated_results),
        trade_offs=item.trade_offs,
        created_at=item.created_at,
    )


@router.get("/api/interventions/catalog", response_model=list[InterventionCatalogItem])
def get_intervention_catalog() -> list[InterventionCatalogItem]:
    return list_intervention_catalog()


@router.post(
    "/api/scenarios/{scenario_id}/interventions",
    response_model=InterventionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_intervention_route(
    scenario_id: int,
    payload: InterventionCreateRequest,
    db: Session = Depends(get_db),
) -> InterventionResponse:
    scenario = db.get(Scenario, scenario_id)
    if scenario is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario not found.")
    business = db.get(Business, scenario.business_id)
    event = db.get(BusinessEvent, scenario.event_id)
    if business is None or event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario context not found.")

    transactions = list(
        db.scalars(select(Transaction).where(Transaction.business_id == business.id)).all()
    )
    obligations = list(
        db.scalars(
            select(FinancialObligation).where(FinancialObligation.business_id == business.id)
        ).all()
    )

    effective_as_of = payload.as_of_date or date.today()
    calculated, trade_offs = run_intervention_simulation(
        business=business,
        transactions=transactions,
        obligations=obligations,
        event=event,
        scenario=scenario,
        params=payload.parameters,
        as_of_date=effective_as_of,
        bundle_actions=payload.bundle_actions,
    )

    if payload.bundle_actions:
        default_label = "Combined Bundle (" + " + ".join(
            INTERVENTION_CATALOG[a.intervention_type].label
            for a in payload.bundle_actions
            if a.intervention_type in INTERVENTION_CATALOG
        ) + ")"
        stored_type = "combined_bundle"
    else:
        default_label = INTERVENTION_CATALOG[payload.parameters.intervention_type].label
        stored_type = payload.parameters.intervention_type

    label = payload.name.strip() if payload.name and payload.name.strip() else default_label[:200]

    item = Intervention(
        business_id=business.id,
        scenario_id=scenario.id,
        name=label,
        intervention_type=stored_type,
        parameters=payload.parameters.model_dump(mode="json"),
        calculated_results=calculated.model_dump(mode="json"),
        trade_offs=trade_offs,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _serialize_intervention(item)


@router.get(
    "/api/scenarios/{scenario_id}/interventions",
    response_model=InterventionListResponse,
)
def list_interventions_route(
    scenario_id: int, db: Session = Depends(get_db)
) -> InterventionListResponse:
    scenario = db.get(Scenario, scenario_id)
    if scenario is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario not found.")
    business = db.get(Business, scenario.business_id)
    if business is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Business not found.")

    items = list(
        db.scalars(
            select(Intervention)
            .where(Intervention.scenario_id == scenario_id)
            .order_by(Intervention.id.asc())
        ).all()
    )
    serialized = [_serialize_intervention(item) for item in items]

    strongest_id: int | None = None
    strongest_note: str | None = None
    if serialized:
        # Rank primarily by highest lowest_cash (shortfall protection), then highest ending_cash
        best = max(
            serialized,
            key=lambda x: (
                Decimal(x.calculated_results.projection_metrics.lowest_cash),
                Decimal(x.calculated_results.projection_metrics.ending_cash),
            ),
        )
        strongest_id = best.id
        strongest_note = (
            f"Under current assumptions, '{best.name}' yields the strongest liquidity trough "
            f"({best.calculated_results.projection_metrics.lowest_cash} {business.currency}) "
            f"and ending cash ({best.calculated_results.projection_metrics.ending_cash} {business.currency}). "
            "Review trade-offs before deciding."
        )

    return InterventionListResponse(
        scenario_id=scenario.id,
        scenario_name=scenario.scenario_name,
        currency=business.currency,
        baseline_results=ScenarioProjectionMetrics.model_validate(scenario.baseline_results),
        stressed_results=ScenarioProjectionMetrics.model_validate(scenario.scenario_results),
        interventions=serialized,
        numerically_strongest_intervention_id=strongest_id,
        numerically_strongest_note=strongest_note,
    )


@router.delete("/api/interventions/{intervention_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_intervention_route(intervention_id: int, db: Session = Depends(get_db)) -> None:
    item = db.get(Intervention, intervention_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Intervention not found.")
    db.delete(item)
    db.commit()


@router.post(
    "/api/scenarios/{scenario_id}/interventions/compare-ai",
    response_model=AIInterventionRecommendation,
)
def compare_interventions_ai_route(
    scenario_id: int,
    payload: AIInterventionCompareRequest,
    db: Session = Depends(get_db),
) -> AIInterventionRecommendation:
    if not payload.consent_to_send_to_ai:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit consent is required before sending calculated intervention metrics to an AI provider.",
        )

    scenario = db.get(Scenario, scenario_id)
    if scenario is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario not found.")
    business = db.get(Business, scenario.business_id)
    event = db.get(BusinessEvent, scenario.event_id)
    if business is None or event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scenario context not found.")

    items = list(
        db.scalars(
            select(Intervention)
            .where(Intervention.scenario_id == scenario_id)
            .order_by(Intervention.id.asc())
        ).all()
    )
    if not items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Simulate at least one intervention before requesting AI comparison.",
        )

    try:
        provider = get_ai_provider()
        return compare_interventions_with_ai(
            provider=provider,
            business=business,
            event=event,
            scenario=scenario,
            interventions=items,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIOutputValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
