"""Tests for stacked multi-intervention bundles, Monte Carlo P10-P90 sensitivity, and CSV auto-categorizer."""

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient

from test_interventions import _seed_stressed_scenario


def test_combined_intervention_bundle_and_action_timeline(client: TestClient) -> None:
    _biz_id, scenario_id, as_of = _seed_stressed_scenario(client)

    # Stack 30% customer advance (+3000) + 50% marketing cut (+1000) + 20-day supplier deferral (+8000)
    # Stressed was -7000 -> bundle should reach +5000 TND (or +12000 improvement)
    resp = client.post(
        f"/api/scenarios/{scenario_id}/interventions",
        json={
            "name": "Survival Bundle (Advance + Cut + Deferral)",
            "as_of_date": as_of.isoformat(),
            "parameters": {"intervention_type": "combined_bundle"},
            "bundle_actions": [
                {
                    "intervention_type": "request_customer_advance",
                    "target_counterparty": "AzuraHotels",
                    "percentage": "30",
                    "advance_offset_days": 3,
                },
                {
                    "intervention_type": "reduce_discretionary_expenses",
                    "percentage": "50",
                },
                {
                    "intervention_type": "delay_supplier_payment",
                    "target_counterparty": "ClayCo",
                    "days_shifted": 20,
                },
            ],
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["intervention_type"] == "combined_bundle"
    assert Decimal(data["calculated_results"]["projection_metrics"]["ending_cash"]) == Decimal("5000.00")
    assert len(data["calculated_results"]["action_timeline"]) == 3


def test_monte_carlo_sensitivity_band_and_csv_auto_categorization(client: TestClient) -> None:
    biz = client.post(
        "/api/businesses",
        json={
            "name": "Siliana Grain Cooperative",
            "business_type": "cooperative",
            "industry": "agriculture",
            "currency": "TND",
            "opening_cash_balance": "6000.00",
        },
    ).json()
    biz_id = biz["id"]

    # CSV with NO category column -> auto-categorizer assigns domain categories
    csv_bytes = (
        "date,description,amount,type,counterparty,status\n"
        "2026-10-02,Fertilizer batch autumn,-1200.00,expense,AgroInputs,paid\n"
        "2026-10-05,Diesel fuel for tractor,-400.00,expense,FuelCo,paid\n"
        "2026-11-15,Grain harvest export batch,9000.00,income,MedGrain,pending\n"
    ).encode("utf-8")
    preview = client.post(
        f"/api/businesses/{biz_id}/transactions/import/preview",
        files={"file": ("no_cat.csv", csv_bytes, "text/csv")},
    ).json()
    cats = [r["category"] for r in preview["rows"]]
    assert cats == ["fertilizer", "fuel", "harvest_sales"]

    # Confirm and run scenario -> verify P10-P90 sensitivity band
    client.post(
        f"/api/businesses/{biz_id}/transactions/import",
        json={
            "source": "csv_import",
            "rows": [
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
                for r in preview["rows"]
            ],
        },
    )
    as_of = date(2026, 11, 1)
    sc = client.post(
        f"/api/businesses/{biz_id}/scenarios",
        json={
            "scenario_name": "25% harvest yield drop",
            "description": "What if agricultural production decreases by 25%?",
            "horizon_days": 30,
            "step": "daily",
            "as_of_date": as_of.isoformat(),
            "parameters": {"event_type": "production_decrease", "percentage_change": "25"},
        },
    ).json()
    assert sc["sensitivity"] is not None
    assert sc["sensitivity"]["trials"] == 250
    assert Decimal(sc["sensitivity"]["p10_ending_cash"]) <= Decimal(sc["sensitivity"]["p50_ending_cash"]) <= Decimal(sc["sensitivity"]["p90_ending_cash"])
