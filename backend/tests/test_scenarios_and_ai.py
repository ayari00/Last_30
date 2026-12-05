"""Tests for deterministic scenario simulation and AI provider integration/fallbacks."""

from datetime import date, timedelta
from decimal import Decimal
from typing import TypeVar

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.schemas.scenario import (
    AIExplanation,
    AIInterpretedEvent,
    AIScenarioBundle,
    AIScenarioTrajectoryPoint,
)
from app.services.ai.base import (
    AIOutputValidationError,
    AIProvider,
    AIProviderUnavailableError,
)
from app.services.ai.gemini_provider import GeminiAIProvider, clear_model_cooldowns

T = TypeVar("T", bound=BaseModel)


class StubAIProvider(AIProvider):
    """Test double simulating deterministic structured LLM outputs or errors."""

    def __init__(self, result=None, error: Exception | None = None) -> None:
        self._result = result
        self._error = error
        self.last_user_prompt: str = ""

    @property
    def provider_name(self) -> str:
        return "stub"

    @property
    def model_name(self) -> str:
        return "stub-model"

    def generate_structured_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
        image_bytes: bytes | None = None,
        mime_type: str | None = None,
    ) -> T:
        self.last_user_prompt = user_prompt
        if self._error is not None:
            raise self._error
        return self._result


def _seed_business(client: TestClient) -> tuple[int, date]:
    resp = client.post(
        "/api/businesses",
        json={
            "name": "Cap Bon Citrus Farm",
            "business_type": "agriculture",
            "industry": "agriculture",
            "currency": "TND",
            "opening_cash_balance": "4000.00",
        },
    )
    biz_id = resp.json()["id"]
    as_of = date(2026, 11, 1)

    # Scheduled customer receivable on day 10 (+8000 TND)
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Citrus export batch payment",
            "amount": "8000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=10)).isoformat(),
            "obligation_type": "receivable",
            "status": "pending",
            "category": "harvest_sales",
            "counterparty": "MedExport",
        },
    )
    # Scheduled supplier payable on day 15 (-6000 TND)
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Fertilizer & packaging payable",
            "amount": "6000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=15)).isoformat(),
            "obligation_type": "payable",
            "status": "pending",
            "category": "fertilizer",
            "counterparty": "AgriSupply",
        },
    )
    return biz_id, as_of


def test_deterministic_scenarios_payment_delay_revenue_expense_production(client: TestClient) -> None:
    biz_id, as_of = _seed_business(client)

    # 1. Payment delay by 25 days moves MedExport inflow out of the 30-day window (day 10 -> day 35)
    delay_resp = client.post(
        f"/api/businesses/{biz_id}/scenarios",
        json={
            "scenario_name": "MedExport 25-day delay",
            "description": "MedExport delays payment by 25 days",
            "horizon_days": 30,
            "step": "daily",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "event_type": "payment_delay",
                "target_counterparty": "MedExport",
                "delay_days": 25,
            },
        },
    )
    assert delay_resp.status_code == 201
    delay_data = delay_resp.json()
    assert Decimal(delay_data["baseline_results"]["ending_cash"]) == Decimal("6000.00")
    assert Decimal(delay_data["scenario_results"]["ending_cash"]) == Decimal("-2000.00")
    assert delay_data["scenario_results"]["first_shortfall_date"] == (as_of + timedelta(days=15)).isoformat()
    assert Decimal(delay_data["comparison"]["shortfall_amount"]) == Decimal("2000.00")

    # 2. Production decrease by 50% reduces 8000 -> 4000 inflow -> ending cash 2000
    prod_resp = client.post(
        f"/api/businesses/{biz_id}/scenarios",
        json={
            "scenario_name": "50% yield drop",
            "description": "Agricultural production decreases by 50%",
            "horizon_days": 30,
            "step": "weekly",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "event_type": "production_decrease",
                "percentage_change": "50",
            },
        },
    )
    assert prod_resp.status_code == 201
    assert Decimal(prod_resp.json()["scenario_results"]["ending_cash"]) == Decimal("2000.00")

    # 3. Supplier price increase by 20% increases 6000 -> 7200 outflow -> ending cash 4800
    sup_resp = client.post(
        f"/api/businesses/{biz_id}/scenarios",
        json={
            "scenario_name": "Supplier +20%",
            "description": "AgriSupply increases prices by 20%",
            "horizon_days": 30,
            "step": "daily",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "event_type": "supplier_price_increase",
                "target_counterparty": "AgriSupply",
                "percentage_change": "20",
            },
        },
    )
    assert sup_resp.status_code == 201
    assert Decimal(sup_resp.json()["scenario_results"]["ending_cash"]) == Decimal("4800.00")

    # Scenario history persisted
    hist_resp = client.get(f"/api/businesses/{biz_id}/scenarios")
    assert hist_resp.status_code == 200
    assert len(hist_resp.json()) == 3


def test_ai_event_interpretation_validation_and_unavailable_handling(
    client: TestClient, monkeypatch
) -> None:
    biz_id, as_of = _seed_business(client)

    # AI unavailable -> status reflects unavailable and interpret returns 503 (never fabricated)
    monkeypatch.setattr(
        "app.api.scenarios.get_ai_provider",
        lambda: (_ for _ in ()).throw(AIProviderUnavailableError("No AI key configured")),
    )
    unavailable_resp = client.post(
        f"/api/businesses/{biz_id}/events/interpret",
        json={"prompt": "Customer delays payment by 45 days", "consent_to_send_to_ai": True},
    )
    assert unavailable_resp.status_code == 503

    # Consent missing -> 403
    no_consent = client.post(
        f"/api/businesses/{biz_id}/events/interpret",
        json={"prompt": "Customer delays payment by 45 days", "consent_to_send_to_ai": False},
    )
    assert no_consent.status_code == 403

    # Missing scenario parameters -> triggers clarification request
    incomplete_stub = StubAIProvider(
        result=AIInterpretedEvent(
            event_type="payment_delay",
            target_counterparty=None,
            delay_days=None,
            confidence="low",
            needs_clarification=False,
        )
    )
    monkeypatch.setattr("app.api.scenarios.get_ai_provider", lambda: incomplete_stub)
    clarify_resp = client.post(
        f"/api/businesses/{biz_id}/events/interpret",
        json={"prompt": "My customer will pay late", "consent_to_send_to_ai": True},
    )
    assert clarify_resp.status_code == 200
    clarify_data = clarify_resp.json()
    assert clarify_data["ready_to_simulate"] is False
    assert "delay_days" in clarify_data["interpreted"]["missing_information"]
    assert len(clarify_data["interpreted"]["clarification_questions"]) >= 1

    # Valid complete interpretation
    valid_stub = StubAIProvider(
        result=AIInterpretedEvent(
            event_type="payment_delay",
            target_counterparty="MedExport",
            delay_days=45,
            confidence="high",
            needs_clarification=False,
        )
    )
    monkeypatch.setattr("app.api.scenarios.get_ai_provider", lambda: valid_stub)
    valid_resp = client.post(
        f"/api/businesses/{biz_id}/events/interpret",
        json={"prompt": "MedExport delays payment by 45 days", "consent_to_send_to_ai": True},
    )
    assert valid_resp.status_code == 200
    assert valid_resp.json()["ready_to_simulate"] is True
    assert valid_resp.json()["interpreted"]["delay_days"] == 45

    # Invalid model output -> 422
    bad_stub = StubAIProvider(error=AIOutputValidationError("Schema mismatch"))
    monkeypatch.setattr("app.api.scenarios.get_ai_provider", lambda: bad_stub)
    invalid_resp = client.post(
        f"/api/businesses/{biz_id}/events/interpret",
        json={"prompt": "Something breaks", "consent_to_send_to_ai": True},
    )
    assert invalid_resp.status_code == 422

    # Create scenario and test grounded AI explanation
    sc = client.post(
        f"/api/businesses/{biz_id}/scenarios",
        json={
            "scenario_name": "MedExport delay",
            "description": "MedExport delays payment by 45 days",
            "horizon_days": 30,
            "step": "daily",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "event_type": "payment_delay",
                "target_counterparty": "MedExport",
                "delay_days": 45,
            },
        },
    ).json()

    explain_stub = StubAIProvider(
        result=AIExplanation(
            summary="Delaying MedExport payment by 45 days moves 8000.00 TND outside the 30-day horizon, reducing ending cash from 6000.00 TND to -2000.00 TND.",
            affected_variables=["MedExport receivable (8000.00 TND)"],
            pressure_timing=f"Shortfall begins on {(as_of + timedelta(days=15)).isoformat()}.",
            why_it_matters="Cash drops below zero when the AgriSupply payable falls due.",
            assumptions_used=["Explicit scheduled obligations only."],
            missing_information=[],
        )
    )
    monkeypatch.setattr("app.api.ai.get_ai_provider", lambda: explain_stub)
    exp_resp = client.post(
        "/api/ai/explain",
        json={"scenario_id": sc["id"], "consent_to_send_to_ai": True},
    )
    assert exp_resp.status_code == 200
    assert '"ending_cash": "-2000.00"' in explain_stub.last_user_prompt
    assert '"currency": "TND"' in explain_stub.last_user_prompt
    assert exp_resp.json()["pressure_timing"].startswith("Shortfall begins")


def test_gemini_provider_model_fallback_and_auth_short_circuit() -> None:
    """GeminiAIProvider retries active fallback models on 503/504/404, but stops immediately on 401/403."""

    class _PingResponse(BaseModel):
        ok: bool

    class _FakeAPIError(Exception):
        def __init__(self, message: str, code: int) -> None:
            super().__init__(message)
            self.code = code

    class _FakeResponse:
        def __init__(self, text: str) -> None:
            self.text = text

    class _FallbackModels:
        def __init__(self) -> None:
            self.attempts: list[str] = []

        def generate_content(self, *, model: str, contents: object, config: object) -> _FakeResponse:
            self.attempts.append(model)
            if model == "gemini-3.8-flash":
                raise _FakeAPIError("503 UNAVAILABLE", 503)
            return _FakeResponse('{"ok": true}')

    class _AuthFailModels:
        def __init__(self) -> None:
            self.attempts: list[str] = []

        def generate_content(self, *, model: str, contents: object, config: object) -> _FakeResponse:
            self.attempts.append(model)
            raise _FakeAPIError("403 PERMISSION_DENIED", 403)

    class _FakeClient:
        def __init__(self, models: object) -> None:
            self.models = models

    clear_model_cooldowns()
    provider = GeminiAIProvider(api_key="test-key", model="gemini-3.8-flash", timeout_seconds=10)
    fallback_models = _FallbackModels()
    provider._client = _FakeClient(fallback_models)

    res = provider.generate_structured_json(
        system_prompt="sys",
        user_prompt="usr",
        response_model=_PingResponse,
    )
    assert res.ok is True
    assert fallback_models.attempts == ["gemini-3.8-flash", "gemini-3.6-flash"]

    # Subsequent call skips the cooled-down primary model and goes straight to the healthy fallback
    res2 = provider.generate_structured_json(
        system_prompt="sys",
        user_prompt="usr",
        response_model=_PingResponse,
    )
    assert res2.ok is True
    assert fallback_models.attempts == ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.6-flash"]

    clear_model_cooldowns()
    auth_fail_models = _AuthFailModels()
    provider._client = _FakeClient(auth_fail_models)
    with pytest.raises(AIProviderUnavailableError):
        provider.generate_structured_json(
            system_prompt="sys",
            user_prompt="usr",
            response_model=_PingResponse,
        )
    assert auth_fail_models.attempts == ["gemini-3.8-flash"]


def test_direct_ai_simulate_one_step_flow(client: TestClient, monkeypatch) -> None:
    """Direct ai-simulate interprets text, simulates cash + Monte Carlo sensitivity, and attaches AI deep analysis."""
    as_of = date(2026, 11, 1)
    biz = client.post(
        "/api/businesses",
        json={
            "name": "Direct AI Olive Co",
            "business_type": "cooperative",
            "currency": "TND",
            "opening_cash_balance": "5000.00",
        },
    ).json()
    biz_id = biz["id"]

    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "MedExport shipment",
            "amount": "8000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=10)).isoformat(),
            "obligation_type": "receivable",
            "status": "pending",
            "counterparty": "MedExport",
        },
    )
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "AgriSupply bill",
            "amount": "7000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=15)).isoformat(),
            "obligation_type": "payable",
            "status": "pending",
            "counterparty": "AgriSupply",
        },
    )

    class _QueuedAIProvider(AIProvider):
        def __init__(self, responses: list[object]) -> None:
            self._responses = list(responses)

        @property
        def provider_name(self) -> str:
            return "stub-direct"

        @property
        def model_name(self) -> str:
            return "stub-model"

        def generate_structured_json(
            self,
            system_prompt: str,
            user_prompt: str,
            response_model: type[T],
            image_bytes: bytes | None = None,
            mime_type: str | None = None,
        ) -> T:
            return response_model.model_validate(self._responses.pop(0))

    queued = _QueuedAIProvider(
        responses=[
            AIInterpretedEvent(
                event_type="payment_delay",
                target_counterparty="MedExport",
                delay_days=45,
                confidence="high",
                needs_clarification=False,
            ),
            AIScenarioBundle(
                explanation=AIExplanation(
                    summary="A 45-day MedExport delay drops ending cash from 6000.00 TND to -2000.00 TND.",
                    affected_variables=["MedExport shipment (8000.00 TND)"],
                    pressure_timing=f"Shortfall starts on {(as_of + timedelta(days=15)).isoformat()}.",
                    why_it_matters="You miss the AgriSupply bill unless cash arrives sooner.",
                    assumptions_used=["Explicit scheduled obligations only."],
                    missing_information=[],
                    risk_severity="critical",
                    graph_insight="Normal cash climbs to 6000.00 TND while stressed cash dips below zero on day 15.",
                    cascading_effects=["Late payment penalty risk with AgriSupply."],
                    mitigation_actions=["Request a 50% advance from MedExport before day 15."],
                ),
                ai_graph_points=[
                    AIScenarioTrajectoryPoint(
                        period_label=(as_of + timedelta(days=1)).isoformat(),
                        baseline_cash="5000.00",
                        stressed_cash="5000.00",
                        low_cash="4800.00",
                        high_cash="5200.00",
                    ),
                    AIScenarioTrajectoryPoint(
                        period_label=(as_of + timedelta(days=30)).isoformat(),
                        baseline_cash="6000.00",
                        stressed_cash="-2000.00",
                        low_cash="-2500.00",
                        high_cash="1000.00",
                    ),
                ],
            ),
        ]
    )
    monkeypatch.setattr("app.api.scenarios.get_ai_provider", lambda: queued)

    resp = client.post(
        f"/api/businesses/{biz_id}/scenarios/ai-simulate",
        json={
            "prompt": "MedExport delays payment by 45 days",
            "horizon_days": 30,
            "step": "daily",
            "as_of_date": as_of.isoformat(),
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "simulated"
    assert Decimal(data["scenario"]["scenario_results"]["ending_cash"]) == Decimal("-2000.00")
    assert data["scenario"]["sensitivity"]["trials"] == 250
    assert data["scenario"]["ai_explanation"]["risk_severity"] == "critical"
    assert len(data["scenario"]["ai_explanation"]["cascading_effects"]) == 1
    assert len(data["scenario"]["ai_explanation"]["mitigation_actions"]) == 1
    assert len(data["ai_graph_points"]) == 2
