"""Tests for zero-API-key local ML forecasting, walk-forward model selection, and Radar intelligence."""

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient


def test_local_ml_forecasting_model_selection_confidence_bands_and_radar_intelligence(
    client: TestClient,
) -> None:
    biz = client.post(
        "/api/businesses",
        json={
            "name": "Tunis Artisanal Foods",
            "business_type": "sme",
            "industry": "food",
            "currency": "TND",
            "opening_cash_balance": "12000.00",
        },
    ).json()
    biz_id = biz["id"]

    # Seed 4 months of regular paid history (> 90 days span)
    start = date(2026, 7, 1)
    for m in range(4):
        base_d = start + timedelta(days=m * 30)
        client.post(
            f"/api/businesses/{biz_id}/transactions",
            json={
                "transaction_date": (base_d + timedelta(days=2)).isoformat(),
                "description": f"Retail wholesale batch {m + 1}",
                "amount": str(4000 + m * 350),
                "currency": "TND",
                "transaction_type": "income",
                "category": "sales",
                "counterparty": "CarrefourTN",
                "payment_status": "paid",
            },
        )
        client.post(
            f"/api/businesses/{biz_id}/transactions",
            json={
                "transaction_date": (base_d + timedelta(days=14)).isoformat(),
                "description": f"Raw ingredients & utilities {m + 1}",
                "amount": str(2800 + m * 150),
                "currency": "TND",
                "transaction_type": "expense",
                "category": "operations",
                "counterparty": "PackSupplier",
                "payment_status": "paid",
            },
        )

    as_of = date(2026, 11, 1)
    cf = client.get(
        f"/api/businesses/{biz_id}/cash-flow",
        params={"horizon_days": 30, "step": "daily", "as_of_date": as_of.isoformat()},
    ).json()

    assert cf["forecast_evaluation"]["evaluated"] is True
    assert len(cf["forecast_evaluation"]["model_comparisons"]) >= 3
    selected = [m for m in cf["forecast_evaluation"]["model_comparisons"] if m["selected"]]
    assert len(selected) == 1

    # Verify uncertainty band bounds exist and bracket ending_cash
    last_pt = cf["projection"][-1]
    assert last_pt["confidence_low"] is not None
    assert last_pt["confidence_high"] is not None
    assert Decimal(last_pt["confidence_low"]) <= Decimal(last_pt["ending_cash"]) <= Decimal(last_pt["confidence_high"])

    # Verify zero-API-key radar intelligence endpoint works directly
    intel_resp = client.get(
        f"/api/businesses/{biz_id}/radar-intelligence",
        params={"horizon_days": 30, "step": "daily", "as_of_date": as_of.isoformat()},
    )
    assert intel_resp.status_code == 200
    intel = intel_resp.json()
    assert len(intel["model_comparisons"]) >= 3
    assert intel["executive_summary"]
    assert len(intel["suggested_scenarios"]) >= 2
    assert any("CarrefourTN" in s["prompt"] for s in intel["suggested_scenarios"])
