"""Tests for Intervention Comparator: supplier delay, early customer payment, expense reduction, and multi-intervention comparison."""

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient

from app.schemas.intervention import AIInterventionRecommendation
from test_scenarios_and_ai import StubAIProvider


def _seed_stressed_scenario(client: TestClient) -> tuple[int, int, date]:
    biz = client.post(
        "/api/businesses",
        json={
            "name": "Nabeul Ceramics SME",
            "business_type": "sme",
            "industry": "manufacturing",
            "currency": "TND",
            "opening_cash_balance": "3000.00",
        },
    ).json()
    biz_id = biz["id"]
    as_of = date(2026, 11, 1)

    # Receivable of 10,000 TND due day 5
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Hotel export invoice",
            "amount": "10000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=5)).isoformat(),
            "obligation_type": "receivable",
            "status": "pending",
            "category": "sales",
            "counterparty": "AzuraHotels",
        },
    )
    # Supplier payable of 8,000 TND due day 15
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Clay & glaze supplier",
            "amount": "8000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=15)).isoformat(),
            "obligation_type": "payable",
            "status": "pending",
            "category": "materials",
            "counterparty": "ClayCo",
        },
    )
    # Discretionary marketing outflow of 2,000 TND due day 20
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Trade fair marketing campaign",
            "amount": "2000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=20)).isoformat(),
            "obligation_type": "payable",
            "status": "pending",
            "category": "marketing",
            "counterparty": "ExpoAgency",
        },
    )

    # Stressed event: AzuraHotels delays payment by 40 days -> pushes 10,000 TND outside 30-day window
    # Resulting stressed ending cash = 3000 - 8000 - 2000 = -7000 TND
    scenario = client.post(
        f"/api/businesses/{biz_id}/scenarios",
        json={
            "scenario_name": "AzuraHotels 40-day delay",
            "description": "AzuraHotels delays 10,000 TND payment by 40 days",
            "horizon_days": 30,
            "step": "daily",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "event_type": "payment_delay",
                "target_counterparty": "AzuraHotels",
                "delay_days": 40,
            },
        },
    ).json()
    assert Decimal(scenario["scenario_results"]["ending_cash"]) == Decimal("-7000.00")
    return biz_id, scenario["id"], as_of


def test_interventions_supplier_delay_customer_advance_expense_cut_and_comparison(
    client: TestClient, monkeypatch
) -> None:
    _biz_id, scenario_id, as_of = _seed_stressed_scenario(client)

    # Intervention A: Delay ClayCo payment by 20 days (day 15 -> day 35, outside 30-day window)
    # New ending cash = 3000 - 2000 = +1000 TND
    int_a = client.post(
        f"/api/scenarios/{scenario_id}/interventions",
        json={
            "name": "Delay ClayCo 20 days",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "intervention_type": "delay_supplier_payment",
                "target_counterparty": "ClayCo",
                "days_shifted": 20,
            },
        },
    )
    assert int_a.status_code == 201
    a_data = int_a.json()
    assert Decimal(a_data["calculated_results"]["projection_metrics"]["ending_cash"]) == Decimal("1000.00")
    assert Decimal(a_data["calculated_results"]["impact"]["cash_improvement_vs_stressed"]) == Decimal("8000.00")

    # Intervention B: Request 30% advance from AzuraHotels (+3000 TND on day 3)
    # New ending cash = -7000 + 3000 = -4000 TND
    int_b = client.post(
        f"/api/scenarios/{scenario_id}/interventions",
        json={
            "name": "Request 30% customer advance",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "intervention_type": "request_customer_advance",
                "target_counterparty": "AzuraHotels",
                "percentage": "30",
                "advance_offset_days": 3,
            },
        },
    )
    assert int_b.status_code == 201
    b_data = int_b.json()
    assert Decimal(b_data["calculated_results"]["projection_metrics"]["ending_cash"]) == Decimal("-4000.00")
    assert Decimal(b_data["calculated_results"]["impact"]["cash_improvement_vs_stressed"]) == Decimal("3000.00")

    # Intervention C: Reduce discretionary expenses (marketing 2000) by 50% -> saves 1000 TND
    # New ending cash = -6000 TND
    int_c = client.post(
        f"/api/scenarios/{scenario_id}/interventions",
        json={
            "name": "Cut marketing by 50%",
            "as_of_date": as_of.isoformat(),
            "parameters": {
                "intervention_type": "reduce_discretionary_expenses",
                "percentage": "50",
            },
        },
    )
    assert int_c.status_code == 201
    c_data = int_c.json()
    assert Decimal(c_data["calculated_results"]["projection_metrics"]["ending_cash"]) == Decimal("-6000.00")

    # Compare all interventions
    list_resp = client.get(f"/api/scenarios/{scenario_id}/interventions")
    assert list_resp.status_code == 200
    comp = list_resp.json()
    assert len(comp["interventions"]) == 3
    assert comp["numerically_strongest_intervention_id"] == a_data["id"]

    # AI recommendation layer grounded in calculated results
    rec_stub = StubAIProvider(
        result=AIInterventionRecommendation(
            strongest_option_name="Delay ClayCo 20 days",
            numerical_rationale="Shifting the 8000.00 TND ClayCo payable moves ending cash from -7000.00 TND to 1000.00 TND.",
            trade_off_analysis=[
                "Delaying ClayCo preserves 8000.00 TND but requires supplier renegotiation.",
                "30% customer advance adds 3000.00 TND without debt.",
            ],
            missing_information=["Whether ClayCo accepts a 20-day deferral without penalty."],
            additional_suggested_actions=["Combine partial customer advance with partial supplier deferral."],
            disclaimer="Decision-support only; LAST 30 does not execute payments or contact suppliers.",
        )
    )
    monkeypatch.setattr("app.api.interventions.get_ai_provider", lambda: rec_stub)
    ai_resp = client.post(
        f"/api/scenarios/{scenario_id}/interventions/compare-ai",
        json={"consent_to_send_to_ai": True},
    )
    assert ai_resp.status_code == 200
    assert ai_resp.json()["strongest_option_name"] == "Delay ClayCo 20 days"
    assert '"ending_cash": "1000.00"' in rec_stub.last_user_prompt
