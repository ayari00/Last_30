"""Tests for persisted forecast error tracking and verified multi-currency conversion."""

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient


def test_forecast_snapshot_persistence_and_accuracy_tracking(client: TestClient) -> None:
    biz = client.post(
        "/api/businesses",
        json={
            "name": "Monastir Textile Workshop",
            "business_type": "sme",
            "industry": "textile",
            "currency": "TND",
            "opening_cash_balance": "10000.00",
        },
    ).json()
    biz_id = biz["id"]

    snap_date = date(2026, 9, 1)
    # Scheduled inflow (+4000) and outflow (-1500) inside 30d window
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Export batch invoice",
            "amount": "4000.00",
            "currency": "TND",
            "due_date": (snap_date + timedelta(days=10)).isoformat(),
            "obligation_type": "receivable",
            "status": "pending",
            "category": "sales",
        },
    )
    client.post(
        f"/api/businesses/{biz_id}/obligations",
        json={
            "description": "Thread supplier",
            "amount": "1500.00",
            "currency": "TND",
            "due_date": (snap_date + timedelta(days=20)).isoformat(),
            "obligation_type": "payable",
            "status": "pending",
            "category": "materials",
        },
    )

    # Calling cash-flow on 2026-09-01 saves a 30-day forecast snapshot targeting 2026-10-01
    # Projected ending cash = 10000 + 4000 - 1500 = 12500.00 TND
    cf = client.get(
        f"/api/businesses/{biz_id}/cash-flow",
        params={"horizon_days": 30, "as_of_date": snap_date.isoformat()},
    ).json()
    assert Decimal(cf["projected_ending_cash"]) == Decimal("12500.00")

    # On 2026-09-15, snapshot is still pending (target 2026-10-01 hasn't matured)
    acc_pending = client.get(
        f"/api/businesses/{biz_id}/forecast-accuracy",
        params={"as_of_date": "2026-09-15"},
    ).json()
    assert acc_pending["matured_count"] == 0
    assert acc_pending["pending_count"] == 1

    # Actual outcomes happen by 2026-10-01: +3500 inflow, -1500 outflow -> actual ending = 12000.00 TND
    client.post(
        f"/api/businesses/{biz_id}/transactions",
        json={
            "transaction_date": "2026-09-11",
            "description": "Partial export settlement",
            "amount": "3500.00",
            "currency": "TND",
            "transaction_type": "income",
            "category": "sales",
            "payment_status": "paid",
        },
    )
    client.post(
        f"/api/businesses/{biz_id}/transactions",
        json={
            "transaction_date": "2026-09-21",
            "description": "Thread supplier paid",
            "amount": "1500.00",
            "currency": "TND",
            "transaction_type": "expense",
            "category": "materials",
            "payment_status": "paid",
        },
    )

    # Check forecast accuracy on 2026-10-05 -> snapshot matured, error = |12000 - 12500| = 500.00 TND
    acc_matured = client.get(
        f"/api/businesses/{biz_id}/forecast-accuracy",
        params={"as_of_date": "2026-10-05"},
    ).json()
    assert acc_matured["matured_count"] == 1
    assert Decimal(acc_matured["realized_mae"]) == Decimal("500.00")
    assert Decimal(acc_matured["snapshots"][0]["actual_ending_cash"]) == Decimal("12000.00")


def test_verified_multi_currency_conversion_audit_and_guard(client: TestClient) -> None:
    biz = client.post(
        "/api/businesses",
        json={
            "name": "Export Olive Co",
            "business_type": "sme",
            "industry": "agriculture",
            "currency": "TND",
            "opening_cash_balance": "5000.00",
        },
    ).json()
    biz_id = biz["id"]

    # EUR without rate_date must still fail with 422
    no_date = client.post(
        f"/api/businesses/{biz_id}/transactions",
        json={
            "transaction_date": "2026-10-10",
            "description": "EU buyer invoice",
            "amount": "1000.00",
            "currency": "EUR",
            "exchange_rate": "3.35",
            "transaction_type": "income",
            "category": "sales",
        },
    )
    assert no_date.status_code == 422

    # EUR with verified exchange_rate AND exchange_rate_date converts cleanly to TND
    converted = client.post(
        f"/api/businesses/{biz_id}/transactions",
        json={
            "transaction_date": "2026-10-10",
            "description": "EU buyer invoice",
            "amount": "1000.00",
            "currency": "EUR",
            "exchange_rate": "3.35",
            "exchange_rate_date": "2026-10-10",
            "transaction_type": "income",
            "category": "sales",
            "payment_status": "paid",
        },
    )
    assert converted.status_code == 201
    tx = converted.json()
    assert tx["currency"] == "TND"
    assert Decimal(tx["amount"]) == Decimal("3350.00")
    assert Decimal(tx["original_amount"]) == Decimal("1000.00")
    assert tx["original_currency"] == "EUR"
    assert Decimal(tx["exchange_rate"]) == Decimal("3.35")
