"""Tests for AI-assisted Radar Brief, Forecast Review, and Decision Lab suggestions."""

from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.schemas.ai_assist import (
    AIAssistantExplainResponse,
    AIChartPoint,
    AIForecastReview,
    AIRadarBrief,
    AIRadarDashboardResponse,
    AIRiskWarning,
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

    # 6. Full AI Radar Dashboard (AI chart points + chart readings + risk summary + stress tests)
    assert (
        client.post(
            f"/api/businesses/{biz_id}/radar/ai-dashboard",
            json={"consent_to_send_to_ai": False, "horizon_days": 30, "step": "weekly"},
        ).status_code
        == 403
    )

    dash_stub = StubAIProvider(
        result=AIRadarDashboardResponse(
            executive_summary="You have 4500.00 TND on hand today, with a 6000.00 TND bill due before MedBuyer pays 9000.00 TND.",
            cash_flow_graph_points=[
                AIChartPoint(
                    period_label="2026-11-02",
                    projected_cash="4500.00",
                    low_cash="4200.00",
                    high_cash="4800.00",
                ),
                AIChartPoint(
                    period_label="2026-11-09",
                    projected_cash="-1500.00",
                    low_cash="-2200.00",
                    high_cash="500.00",
                ),
            ],
            cash_flow_graph_insight="Cash dips below zero in week 2 when MillCo's bill comes due before MedBuyer pays.",
            monthly_trend_graph_insight="No completed historical months are recorded yet; add past invoices for stronger trend insight.",
            risk_alerts_summary="Prioritize covering or rescheduling the 6000.00 TND MillCo bill before day 8.",
            risk_alerts=[
                AIRiskWarning(
                    id="millco_shortfall",
                    title="Upcoming MillCo Bill Exceeds Cash on Hand",
                    severity="high",
                    category="obligations",
                    evidence="6000.00 TND due to MillCo in 8 days while cash on hand is 4500.00 TND.",
                    explanation="For an olive exporter, waiting until MedBuyer pays on day 12 creates a temporary 1500.00 TND cash crunch.",
                    affected_period="Next 12 days",
                    recommended_action="interventions",
                    action_label="Compare Action Plans",
                )
            ],
            key_vulnerabilities=["Timing mismatch between day-8 supplier bill and day-12 customer payment."],
            data_gaps=["Add 2+ months of past paid transactions to unlock runway calculation."],
            suggested_scenarios=[
                SuggestedWhatIf(
                    title="MedBuyer pays 15 days late",
                    prompt="MedBuyer delays payment by 15 days.",
                    rationale="Checks how much extra cash buffer you need if MedBuyer pays late.",
                )
            ],
            disclaimer="AI guidance grounded in your recorded figures.",
        )
    )
    monkeypatch.setattr("app.api.ai.get_ai_provider", lambda: dash_stub)
    dash_resp = client.post(
        f"/api/businesses/{biz_id}/radar/ai-dashboard",
        params={"as_of_date": as_of.isoformat()},
        json={"consent_to_send_to_ai": True, "horizon_days": 30, "step": "weekly"},
    )
    assert dash_resp.status_code == 200
    body = dash_resp.json()
    assert len(body["cash_flow_graph_points"]) == 2
    assert len(body["risk_alerts"]) == 1
    assert body["risk_alerts"][0]["title"] == "Upcoming MillCo Bill Exceeds Cash on Hand"
    assert "MillCo" in body["cash_flow_graph_insight"]
    assert '"cash_on_hand": "4500.00"' in dash_stub.last_user_prompt
    assert '"business_type": "agriculture"' in dash_stub.last_user_prompt

    # 7. Multilingual 3D AI Avatar Voice-Over Assistant endpoint (en / fr / ar / tn)
    assistant_stub = StubAIProvider(
        result=AIAssistantExplainResponse(
            language="fr",
            headline="Point sur votre trésorerie",
            spoken_script="Votre solde actuel est de 4500.00 TND avec une facture MillCo de 6000.00 TND avant le paiement de MedBuyer.",
            key_highlights=["Solde actuel : 4500.00 TND", "Facture MillCo : 6000.00 TND"],
            mood="caution",
            suggested_followups=["Que faire avant le 8ème jour ?"],
        )
    )
    monkeypatch.setattr("app.api.ai.get_ai_provider", lambda: assistant_stub)
    ast_resp = client.post(
        f"/api/businesses/{biz_id}/assistant/explain",
        json={
            "page": "dashboard",
            "language": "fr",
            "horizon_days": 30,
            "step": "daily",
            "as_of_date": as_of.isoformat(),
        },
    )
    assert ast_resp.status_code == 200
    ast_data = ast_resp.json()
    assert ast_data["language"] == "fr"
    assert ast_data["mood"] == "caution"
    assert "4500.00 TND" in ast_data["spoken_script"]
