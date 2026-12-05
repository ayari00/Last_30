"""Tests for CSV and Excel data import, validation, duplicate detection, and currency rules."""

import io

from fastapi.testclient import TestClient
from openpyxl import Workbook


def _create_business(client: TestClient) -> int:
    resp = client.post(
        "/api/businesses",
        json={
            "name": "Medina Roastery",
            "business_type": "sme",
            "industry": "food_beverage",
            "currency": "TND",
            "opening_cash_balance": "5000.00",
        },
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_csv_import_preview_validation_duplicates_and_confirm(client: TestClient) -> None:
    biz_id = _create_business(client)

    csv_content = (
        "date,description,amount,type,currency,counterparty,status\n"
        "2026-10-01,Wholesale coffee order,3200.00,income,TND,Cafe Tunis,paid\n"
        "2026-10-01,Wholesale coffee order,3200.00,income,TND,Cafe Tunis,paid\n"
        "not-a-date,Broken date row,150.00,expense,TND,SupplierX,paid\n"
        "2026-10-03,Missing description,,expense,TND,SupplierY,paid\n"
        "2026-10-04,Foreign currency bill,400.00,expense,EUR,EuroRoast,paid\n"
    ).encode("utf-8")

    preview_resp = client.post(
        f"/api/businesses/{biz_id}/transactions/import/preview",
        files={"file": ("ledger.csv", csv_content, "text/csv")},
    )
    assert preview_resp.status_code == 200
    preview = preview_resp.json()
    assert preview["total_rows"] == 5
    assert preview["valid_count"] == 1
    assert preview["duplicate_count"] == 1
    assert preview["invalid_count"] == 3

    # Confirm valid row
    valid_rows = [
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
        if r["status"] == "valid"
    ]
    confirm_resp = client.post(
        f"/api/businesses/{biz_id}/transactions/import",
        json={"source": "csv_import", "rows": valid_rows, "skip_duplicates": True},
    )
    assert confirm_resp.status_code == 201
    confirm = confirm_resp.json()
    assert confirm["accepted_count"] == 1
    assert confirm["rejected_count"] == 0

    # Re-preview same CSV -> first row should now be flagged as duplicate against DB
    repreview = client.post(
        f"/api/businesses/{biz_id}/transactions/import/preview",
        files={"file": ("ledger.csv", csv_content, "text/csv")},
    ).json()
    assert repreview["valid_count"] == 0
    assert repreview["duplicate_count"] == 2


def test_excel_import_and_unsupported_file_rejection(client: TestClient) -> None:
    biz_id = _create_business(client)

    wb = Workbook()
    ws = wb.active
    ws.append(["Date", "Description", "Amount", "Type", "Counterparty"])
    ws.append(["15/10/2026", "Packaging bags", "-450.50", "", "PackTN"])
    ws.append(["18/10/2026", "Corporate gift boxes", "2100.00", "income", "TechCo"])
    buf = io.BytesIO()
    wb.save(buf)

    preview_resp = client.post(
        f"/api/businesses/{biz_id}/transactions/import/preview",
        files={
            "file": (
                "records.xlsx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert preview_resp.status_code == 200
    preview = preview_resp.json()
    assert preview["file_type"] == "xlsx"
    assert preview["valid_count"] == 2
    assert preview["rows"][0]["transaction_type"] == "expense"
    assert preview["rows"][0]["amount"] == "450.50"

    bad_resp = client.post(
        f"/api/businesses/{biz_id}/transactions/import/preview",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_resp.status_code == 400
