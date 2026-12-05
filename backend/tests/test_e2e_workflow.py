"""End-to-end integration test covering the complete LAST 30 MVP workflow with CSV fixtures."""

from datetime import date
from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient

from app.schemas.intervention import AIInterventionRecommendation
from app.schemas.scenario import AIExplanation, AIInterpretedEvent
from test_scenarios_and_ai import StubAIProvider

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "docs" / "sample_fixtures"


def test_complete_e2e_workflow_from_csv_to_interventions_and_reproducibility(
    client: TestClient, monkeypatch
) -> None:
    # 1. Create business profile
    biz_resp = client.post(
        "/api/businesses",
        json={
            "name": "Olive Valley Cooperative",
            "business_type": "cooperative",
            "industry": "agriculture",
            "currency": "TND",
            "opening_cash_balance": "3000.00",
        },
    )
    assert biz_resp.status_code == 201
    biz_id = biz_resp.json()["id"]

    # 2. Preview & confirm actual agricultural CSV fixture
    csv_bytes = (FIXTURES_DIR / "sample_agriculture_cooperative.csv").read_bytes()
    preview = client.post(
        f"/api/businesses/{biz_id}/transactions/import/preview",
        files={"file": ("sample_agriculture_cooperative.csv", csv_bytes, "text/csv")},
    )
    assert preview.status_code == 200
    preview_data = preview.json()
    assert preview_data["total_rows"] == 6
    assert preview_data["valid_count"] == 6

    rows_to_save = [
        {
            "transaction_date": r["transaction_date"],
            "due_date": r["due_date"],
            "description": r["description"],
            "amount": r["amount"],
            "currency": r["currency"],
            "transaction_type": r["transaction_type"],
            "category": r["category"],
            "counterparty": r["counterparty"],
            "payment_status": r["payment_status"],
            "is_estimate": False,
        }
        for r in preview_data["rows"]
    ]
    confirm = client.post(
        f"/api/businesses/{biz_id}/transactions/import",
        json={"source": "csv_import", "rows": rows_to_save, "skip_duplicates": True},
    )
    assert confirm.status_code == 201
    assert confirm.json()["accepted_count"] == 6

    # 3. Check Financial Summary, Cash Flow, and Risk Indicators as of 2026-11-01
    as_of = date(2026, 11, 1)
    summary = client.get(
        f"/api/businesses/{biz_id}/financial-summary",
        params={"as_of_date": as_of.isoformat()},
    ).json()
    # Paid actuals: 3000 + 5200 - (1100 + 2800 + 950) = 3350.00
    assert Decimal(summary["current_cash_balance"]) == Decimal("3350.00")
    assert Decimal(summary["upcoming_obligations_30d"]) == Decimal("8500.00")

    risks = client.get(
        f"/api/businesses/{biz_id}/risks",
        params={"horizon_days": 30, "as_of_date": as_of.isoformat()},
    ).json()
    alert_ids = {a["id"] for a in risks["alerts"]}
    assert "obligations_coverage_gap_30d" in alert_ids

    # 4. Natural-language interpretation + Deterministic Scenario Simulation + Reproducibility check
    interpret_stub = StubAIProvider(
        result=AIInterpretedEvent(
            event_type="harvest_delay",
            delay_days=30,
            confidence="high",
            needs_clarification=False,
        )
    )
    monkeypatch.setattr("app.api.scenarios.get_ai_provider", lambda: interpret_stub)
    interp = client.post(
        f"/api/businesses/{biz_id}/events/interpret",
        json={"prompt": "What if the harvest is delayed by 30 days?", "consent_to_send_to_ai": True},
    )
    assert interp.status_code == 200
    assert interp.json()["ready_to_simulate"] is True

    sc_payload = {
        "scenario_name": "30-day harvest delay",
        "description": "What if the harvest is delayed by 30 days?",
        "horizon_days": 30,
        "step": "daily",
        "as_of_date": as_of.isoformat(),
        "parameters": {"event_type": "harvest_delay", "delay_days": 30},
    }
    sc1 = client.post(f"/api/businesses/{biz_id}/scenarios", json=sc_payload).json()
    sc2 = client.post(f"/api/businesses/{biz_id}/scenarios", json=sc_payload).json()
    # Reproducibility: identical inputs yield identical numbers
    assert sc1["baseline_results"]["ending_cash"] == sc2["baseline_results"]["ending_cash"]
    assert sc1["scenario_results"]["ending_cash"] == sc2["scenario_results"]["ending_cash"]
    assert Decimal(sc1["scenario_results"]["ending_cash"]) < Decimal("0.00")

    # Grounded AI explanation
    explain_stub = StubAIProvider(
        result=AIExplanation(
            summary="A 30-day harvest delay shifts the 14,000.00 TND OliveExport receipt past the 30-day window.",
            affected_variables=["Main seasonal harvest delivery"],
            pressure_timing="Shortfall occurs when MillCoop labor & milling payable falls due.",
            why_it_matters="Liquidity turns negative before harvest inflows arrive.",
            assumptions_used=sc1["assumptions"],
            missing_information=[],
        )
    )
    monkeypatch.setattr("app.api.ai.get_ai_provider", lambda: explain_stub)
    exp = client.post("/api/ai/explain", json={"scenario_id": sc1["id"], "consent_to_send_to_ai": True})
    assert exp.status_code == 200

    # 5. Simulate interventions & compare
    int_a = client.post(
        f"/api/scenarios/{sc1['id']}/interventions",
        json={
            "name": "Delay MillCoop 20 days",
            "as_of_date": as_of.isoformat(),
            "parameters": {"intervention_type": "delay_supplier_payment", "days_shifted": 20},
        },
    )
    int_b = client.post(
        f"/api/scenarios/{sc1['id']}/interventions",
        json={
            "name": "Request 40% OliveExport advance",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "intervention_type": "request_customer_advance",
                "target_counterparty": "OliveExport",
                "percentage": "40",
                "advance_offset_days": 5,
            },
        },
    )
    assert int_a.status_code == 201
    assert int_b.status_code == 201

    comp = client.get(f"/api/scenarios/{sc1['id']}/interventions").json()
    assert len(comp["interventions"]) == 2
    assert comp["numerically_strongest_intervention_id"] is not None

    rec_stub = StubAIProvider(
        result=AIInterventionRecommendation(
            strongest_option_name="Delay MillCoop 20 days",
            numerical_rationale="Deferring the MillCoop payable eliminates the 30-day shortfall.",
            trade_off_analysis=["Requires cooperative/labor agreement to defer payment."],
            missing_information=[],
            additional_suggested_actions=["Combine with partial buyer advance."],
            disclaimer="Decision-support only.",
        )
    )
    monkeypatch.setattr("app.api.interventions.get_ai_provider", lambda: rec_stub)
    ai_comp = client.post(
        f"/api/scenarios/{sc1['id']}/interventions/compare-ai",
        json={"consent_to_send_to_ai": True},
    )
    assert ai_comp.status_code == 200
