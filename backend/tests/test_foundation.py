"""Foundation tests for app startup, business profiles, and transactions."""

from fastapi.testclient import TestClient


def test_health_endpoint(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["app"] == "LAST 30"


def test_business_crud_and_currency_guard(client: TestClient) -> None:
    create_resp = client.post(
        "/api/businesses",
        json={
            "name": "Olive Grove Cooperative",
            "business_type": "cooperative",
            "industry": "agriculture",
            "currency": "tnd",
            "opening_cash_balance": "15000.00",
        },
    )
    assert create_resp.status_code == 201
    business = create_resp.json()
    assert business["currency"] == "TND"
    assert business["business_type"] == "cooperative"

    list_resp = client.get("/api/businesses")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 1

    # Valid transaction matching business currency
    tx_resp = client.post(
        f"/api/businesses/{business['id']}/transactions",
        json={
            "transaction_date": "2026-10-15",
            "description": "Olive oil harvest batch sale",
            "amount": "8500.00",
            "currency": "TND",
            "transaction_type": "income",
            "category": "harvest_sales",
            "counterparty": "MedExport",
            "payment_status": "paid",
            "source": "manual",
            "is_estimate": False,
        },
    )
    assert tx_resp.status_code == 201
    assert tx_resp.json()["amount"] == "8500.00"

    # Mismatched currency must be rejected cleanly
    bad_tx_resp = client.post(
        f"/api/businesses/{business['id']}/transactions",
        json={
            "transaction_date": "2026-10-16",
            "description": "Foreign software invoice",
            "amount": "200.00",
            "currency": "EUR",
            "transaction_type": "expense",
            "category": "software",
        },
    )
    assert bad_tx_resp.status_code == 422
