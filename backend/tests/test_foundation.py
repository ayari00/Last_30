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


def test_reset_business_data_and_reset_all_workspace(client: TestClient) -> None:
    biz1 = client.post(
        "/api/businesses",
        json={"name": "Biz One", "business_type": "sme", "currency": "TND", "opening_cash_balance": "1000.00"},
    ).json()
    biz2 = client.post(
        "/api/businesses",
        json={"name": "Biz Two", "business_type": "startup", "currency": "EUR", "opening_cash_balance": "2000.00"},
    ).json()

    client.post(
        f"/api/businesses/{biz1['id']}/transactions",
        json={
            "transaction_date": "2026-11-01",
            "description": "Sale 1",
            "amount": "500.00",
            "currency": "TND",
            "transaction_type": "income",
            "category": "sales",
        },
    )
    client.post(
        f"/api/businesses/{biz2['id']}/transactions",
        json={
            "transaction_date": "2026-11-02",
            "description": "Sale 2",
            "amount": "700.00",
            "currency": "EUR",
            "transaction_type": "income",
            "category": "sales",
        },
    )

    # Confirmation guard
    assert client.post(f"/api/businesses/{biz1['id']}/reset", json={"confirm": False}).status_code == 400
    assert client.post("/api/businesses/reset-all", json={"confirm": False}).status_code == 400

    # Reset single business preserves profile and sibling business
    single = client.post(f"/api/businesses/{biz1['id']}/reset", json={"confirm": True})
    assert single.status_code == 200
    assert single.json()["scope"] == "business"
    assert single.json()["deleted_transactions"] == 1
    assert single.json()["deleted_businesses"] == 0
    assert client.get(f"/api/businesses/{biz1['id']}/transactions").json() == []
    assert len(client.get(f"/api/businesses/{biz2['id']}/transactions").json()) == 1

    # Reset everything clears all businesses and records
    full = client.post("/api/businesses/reset-all", json={"confirm": True})
    assert full.status_code == 200
    assert full.json()["scope"] == "workspace"
    assert full.json()["deleted_businesses"] == 2
    assert full.json()["deleted_transactions"] == 1
    assert client.get("/api/businesses").json() == []
