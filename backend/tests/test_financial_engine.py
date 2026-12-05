"""Tests for deterministic financial calculations, projections, forecasting, and risk rules."""

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient


def _create_business(client: TestClient, opening: str = "10000.00") -> int:
    resp = client.post(
        "/api/businesses",
        json={
            "name": "Sahel Agritech",
            "business_type": "agriculture",
            "industry": "olive_oil",
            "currency": "TND",
            "opening_cash_balance": opening,
        },
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_financial_summary_and_runway_guards(client: TestClient) -> None:
    biz_id = _create_business(client, opening="10000.00")

    # Single-day transaction -> insufficient data for runway
    client.post(
        f"/api/businesses/{biz_id}/transactions",
        json={
            "transaction_date": "2026-11-01",
            "description": "Fertilizer purchase",
            "amount": "2000.00",
            "currency": "TND",
            "transaction_type": "expense",
            "category": "fertilizer",
            "payment_status": "paid",
        },
    )
    summary_short = client.get(
        f"/api/businesses/{biz_id}/financial-summary",
        params={"as_of_date": "2026-11-15"},
    ).json()
    assert Decimal(summary_short["realized_expenses"]) == Decimal("2000.00")
    assert Decimal(summary_short["current_cash_balance"]) == Decimal("8000.00")
    assert summary_short["estimated_runway_days"] is None
    assert summary_short["runway_status"] == "insufficient_data"

    # Add earlier month so >= 2 distinct months exist with net burn -> runway calculated
    client.post(
        f"/api/businesses/{biz_id}/transactions",
        json={
            "transaction_date": "2026-09-15",
            "description": "Irrigation maintenance",
            "amount": "2000.00",
            "currency": "TND",
            "transaction_type": "expense",
            "category": "maintenance",
            "payment_status": "paid",
        },
    )
    summary_long = client.get(
        f"/api/businesses/{biz_id}/financial-summary",
        params={"as_of_date": "2026-11-15"},
    ).json()
    assert Decimal(summary_long["current_cash_balance"]) == Decimal("6000.00")
    assert summary_long["runway_status"] == "calculated"
    assert summary_long["estimated_runway_days"] is not None
    assert summary_long["estimated_runway_days"] > 0


def test_obligations_cash_flow_projection_and_risk_alerts(client: TestClient) -> None:
    biz_id = _create_business(client, opening="5000.00")
    as_of = date(2026, 11, 1)

    # Historical months showing rising expenses & declining income & customer concentration
    records = [
        ("2026-09-05", "Major export batch", "8000.00", "income", "MajorBuyer", "paid"),
        ("2026-09-10", "Small retail", "1000.00", "income", "LocalShop", "paid"),
        ("2026-09-20", "Fuel & packaging", "2000.00", "expense", "FuelCo", "paid"),
        ("2026-10-05", "Reduced sale", "4000.00", "income", "MajorBuyer", "paid"),
        ("2026-10-20", "Cost spike", "4500.00", "expense", "SupplierA", "paid"),
        ("2026-10-10", "Overdue invoice", "1500.00", "income", "LateClient", "overdue"),
    ]
    for tx_date, desc, amt, tx_type, party, status in records:
        r = client.post(
            f"/api/businesses/{biz_id}/transactions",
            json={
                "transaction_date": tx_date,
                "description": desc,
                "amount": amt,
                "currency": "TND",
                "transaction_type": tx_type,
                "category": "operations",
                "counterparty": party,
                "payment_status": status,
            },
        )
        assert r.status_code == 201

    # Add upcoming large payable obligation inside 30-day horizon that triggers shortfall
    ob_resp = client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Seasonal harvest equipment lease",
            "amount": "15000.00",
            "currency": "TND",
            "due_date": (as_of + timedelta(days=12)).isoformat(),
            "obligation_type": "payable",
            "status": "pending",
            "category": "equipment",
            "counterparty": "AgriLease",
        },
    )
    assert ob_resp.status_code == 201

    cf = client.get(
        f"/api/businesses/{biz_id}/cash-flow",
        params={"horizon_days": 30, "step": "daily", "as_of_date": as_of.isoformat()},
    ).json()
    assert cf["first_shortfall_date"] is not None
    assert Decimal(cf["lowest_projected_cash"]) < Decimal("0.00")

    risks = client.get(
        f"/api/businesses/{biz_id}/risks",
        params={"horizon_days": 30, "as_of_date": as_of.isoformat()},
    ).json()
    alert_ids = {a["id"] for a in risks["alerts"]}
    assert "negative_projected_cash" in alert_ids
    assert "obligations_coverage_gap_30d" in alert_ids
    assert "increasing_expenses" in alert_ids
    assert "declining_income" in alert_ids
    assert "overdue_receivables" in alert_ids
    assert "customer_concentration" in alert_ids


def test_statistical_anomaly_detection_and_walk_forward_eval(client: TestClient) -> None:
    biz_id = _create_business(client, opening="20000.00")

    # 3 distinct months of expenses + 1 sharp outlier (total 6 expense records)
    expenses = [
        ("2026-08-05", "Regular supplies Aug", "500.00"),
        ("2026-08-18", "Utilities Aug", "520.00"),
        ("2026-09-05", "Regular supplies Sep", "510.00"),
        ("2026-09-18", "Utilities Sep", "490.00"),
        ("2026-10-05", "Regular supplies Oct", "505.00"),
        ("2026-10-20", "Emergency generator repair", "6500.00"),
    ]
    for tx_date, desc, amt in expenses:
        client.post(
            f"/api/businesses/{biz_id}/transactions",
            json={
                "transaction_date": tx_date,
                "description": desc,
                "amount": amt,
                "currency": "TND",
                "transaction_type": "expense",
                "category": "operations",
                "payment_status": "paid",
            },
        )

    cf = client.get(
        f"/api/businesses/{biz_id}/cash-flow",
        params={"as_of_date": "2026-11-01"},
    ).json()
    assert cf["forecast_evaluation"]["evaluated"] is True
    assert cf["forecast_evaluation"]["baseline_mae"] is not None

    risks = client.get(
        f"/api/businesses/{biz_id}/risks",
        params={"as_of_date": "2026-11-01"},
    ).json()
    assert risks["anomaly_detection_active"] is True
    assert len(risks["anomalies"]) == 1
    assert risks["anomalies"][0]["description"] == "Emergency generator repair"


def test_radar_resilience_overdue_payables_and_single_customer_concentration(
    client: TestClient,
) -> None:
    """Verify overdue supplier bills and 100% single-customer dependence trigger Radar risk alerts."""
    biz_id = _create_business(client, opening="3000.00")
    as_of = date(2026, 12, 5)

    txs = [
        ("2026-10-10", "First batch", "1200.00", "income", "OliveExport", "paid", None),
        ("2026-10-20", "Fuel", "850.00", "expense", "FuelCo", "paid", None),
        ("2026-11-12", "Main seasonal harvest delivery", "14000.00", "income", "OliveExport", "pending", "2026-11-18"),
        ("2026-11-20", "Seasonal labor & milling", "8500.00", "expense", "MillCoop", "pending", "2026-11-24"),
    ]
    for tx_date, desc, amt, tx_type, party, status, due in txs:
        payload = {
            "transaction_date": tx_date,
            "description": desc,
            "amount": amt,
            "currency": "TND",
            "transaction_type": tx_type,
            "category": "operations",
            "counterparty": party,
            "payment_status": status,
        }
        if due is not None:
            payload["due_date"] = due
        resp = client.post(f"/api/businesses/{biz_id}/transactions", json=payload)
        assert resp.status_code == 201

    summary = client.get(
        f"/api/businesses/{biz_id}/financial-summary",
        params={"as_of_date": as_of.isoformat()},
    ).json()
    assert Decimal(summary["current_cash_balance"]) == Decimal("3350.00")
    assert Decimal(summary["overdue_receivables"]) == Decimal("14000.00")
    assert Decimal(summary["overdue_payables"]) == Decimal("8500.00")
    assert Decimal(summary["upcoming_obligations_30d"]) == Decimal("0.00")

    risks = client.get(
        f"/api/businesses/{biz_id}/risks",
        params={"horizon_days": 30, "as_of_date": as_of.isoformat()},
    ).json()
    by_id = {a["id"]: a for a in risks["alerts"]}
    assert "overdue_receivables" in by_id
    assert by_id["overdue_receivables"]["severity"] == "high"
    assert "overdue_payables" in by_id
    assert by_id["overdue_payables"]["severity"] == "high"
    assert "customer_concentration" in by_id
