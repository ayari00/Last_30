"""Tests for AI-assisted Radar Brief, Forecast Review, and Decision Lab suggestions."""

from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.schemas.ai_assist import (
    AIForecastReview,
    AIRadarBrief,
    AIScenarioSuggestionsResponse,
    SuggestedWhatIf,
)
from app.services.ai.base import AIProviderUnavailableError
from test_scenarios_and_ai import StubAIProvider


def _seed_business(client: TestClient) -> tuple[int, date]:
    biz = client.post(
        "/api/businesses",
        json={
            "name": "Bizerte Olive Export",
            "business_type": "agriculture",
            "industry": "agriculture",
            "currency": "TND",
            "opening_cash_balance": "4500.00",
        },
    ).json()
    biz_id = biz["id"]
    as_of = date(2026, 11, 1)

    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Bulk export receivable",
            "amount": "9000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=12)).isoformat(),
            "obligation_type": "receivable",
            "status": "pending",
            "category": "harvest_sales",
            "counterparty": "MedBuyer",
        },
    )
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Packaging & press fees",
            "amount": "6000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=8)).isoformat(),
            "obligation_type": "payable",
            "status": "pending",
            "category": "operations",
            "counterparty": "MillCo",
        },
    )
    return biz_id, as_of


def test_ai_radar_brief_forecast_review_and_scenario_suggestions(
    client: TestClient, monkeypatch
) -> None:
    biz_id, as_of = _seed_business(client)

    # 1. Unavailable AI returns 503 cleanly
    monkeypatch.setattr(
        "app.api.ai.get_ai_provider",
        lambda: (_ for _ in ()).throw(AIProviderUnavailableError("Missing key")),
    )
    r_503 = client.post(
        f"/api/businesses/{biz_id}/radar/ai-brief",
        json={"consent_to_send_to_ai": True, "horizon_days": 30},
    )
    assert r_503.status_code == 503

    # 2. Missing consent returns 403
    r_403 = client.post(
        f"/api/businesses/{biz_id}/forecast/ai-review",
        json={"consent_to_send_to_ai": False, "horizon_days": 30},
    )
    assert r_403.status_code == 403

    # 3. AI Radar Brief grounded in computed figures
    radar_stub = StubAIProvider(
        result=AIRadarBrief(
            executive_summary="Current cash is 4500.00 TND with 6000.00 TND due before MedBuyer's 9000.00 TND payment arrives.",
            key_vulnerabilities=["30-day obligation coverage gap before day 12 inflow."],
            data_gaps=["Fewer than 2 months of historical transactions for runway calculation."],
            suggested_scenarios=[
                SuggestedWhatIf(
                    title="MedBuyer 30-day delay",
                    prompt="MedBuyer delays payment by 30 days.",
                    rationale="Tests impact if primary export buyer pays late.",
                )
            ],
            disclaimer="Decision-support only.",
        )
    )
    monkeypatch.setattr("app.api.ai.get_ai_provider", lambda: radar_stub)
    brief_resp = client.post(
        f"/api/businesses/{biz_id}/radar/ai-brief",
        params={"as_of_date": as_of.isoformat()},
        json={"consent_to_send_to_ai": True, "horizon_days": 30, "step": "daily"},
    )
    assert brief_resp.status_code == 200
    assert '"current_cash_balance": "4500.00"' in radar_stub.last_user_prompt
    assert len(brief_resp.json()["suggested_scenarios"]) == 1

    # 4. AI Forecast Review grounded in projection summary
    forecast_stub = StubAIProvider(
        result=AIForecastReview(
            trajectory_assessment="Cash dips to -1500.00 TND on day 8 before recovering to 7500.00 TND after day 12.",
            forecast_reliability="Based solely on explicit scheduled obligations; no historical run-rate included.",
            seasonality_and_timing_notes=["MillCo payable on day 8 precedes MedBuyer inflow on day 12."],
            suggested_forecast_refinements=["Add recurring monthly fuel and labor estimates."],
            disclaimer="Decision-support only.",
        )
    )
    monkeypatch.setattr("app.api.ai.get_ai_provider", lambda: forecast_stub)
    fc_resp = client.post(
        f"/api/businesses/{biz_id}/forecast/ai-review",
        params={"as_of_date": as_of.isoformat()},
        json={"consent_to_send_to_ai": True, "horizon_days": 30, "step": "daily"},
    )
    assert fc_resp.status_code == 200
    assert '"lowest_projected_cash": "-1500.00"' in forecast_stub.last_user_prompt
    assert "day 8" in fc_resp.json()["trajectory_assessment"]

    # 5. AI Scenario Suggestions for Decision Lab
    sugg_stub = StubAIProvider(
        result=AIScenarioSuggestionsResponse(
            suggestions=[
                SuggestedWhatIf(
                    title="Harvest delayed 30 days",
                    prompt="What if the harvest is delayed by 30 days?",
                    rationale="Checks liquidity resilience under seasonal harvest delay.",
                )
            ]
        )
    )
    monkeypatch.setattr("app.api.ai.get_ai_provider", lambda: sugg_stub)
    sugg_resp = client.post(
        f"/api/businesses/{biz_id}/scenarios/ai-suggestions",
        params={"as_of_date": as_of.isoformat()},
        json={"consent_to_send_to_ai": True, "horizon_days": 30},
    )
    assert sugg_resp.status_code == 200
    assert sugg_resp.json()["suggestions"][0]["title"] == "Harvest delayed 30 days"
