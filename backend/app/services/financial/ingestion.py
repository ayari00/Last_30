"""CSV and Excel transaction ingestion, normalization, validation, and duplicate detection."""

import csv
import io
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.transaction import Transaction
from app.schemas.import_data import (
    ColumnMapping,
    ConfirmedImportRow,
    ImportConfirmResponse,
    ImportPreviewResponse,
    ParsedImportRow,
)
from app.schemas.transaction import PaymentStatus, TransactionSource, TransactionType
from app.services.financial.classifier import suggest_transaction_category

COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    "transaction_date": ("transaction_date", "date", "tx_date", "posting_date", "invoice_date"),
    "due_date": ("due_date", "maturity_date", "payment_due_date"),
    "description": ("description", "label", "memo", "details", "narrative", "item"),
    "amount": ("amount", "montant", "value", "total", "net_amount"),
    "credit": ("credit", "inflow", "deposit", "cash_in"),
    "debit": ("debit", "outflow", "withdrawal", "cash_out"),
    "currency": ("currency", "devise", "curr", "ccy"),
    "transaction_type": ("transaction_type", "type", "direction", "kind"),
    "category": ("category", "cat", "account", "group"),
    "counterparty": ("counterparty", "customer", "supplier", "vendor", "client", "party", "payee"),
    "payment_status": ("payment_status", "status", "state"),
}

DATE_FORMATS = (
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%d-%m-%Y",
    "%Y/%m/%d",
    "%m/%d/%Y",
    "%d.%m.%Y",
)

INCOME_SYNONYMS = {"income", "inflow", "credit", "revenue", "sale", "sales", "receipt", "in"}
EXPENSE_SYNONYMS = {"expense", "outflow", "debit", "cost", "payment", "purchase", "out"}
STATUS_SYNONYMS: dict[str, PaymentStatus] = {
    "paid": "paid",
    "settled": "paid",
    "completed": "paid",
    "pending": "pending",
    "unpaid": "pending",
    "open": "pending",
    "scheduled": "pending",
    "overdue": "overdue",
    "late": "overdue",
}


def detect_column_mapping(headers: list[str]) -> ColumnMapping:
    """Match uploaded column headers against known financial field aliases."""
    normalized = {h.strip().lower().replace(" ", "_"): h for h in headers if h is not None}
    mapping: dict[str, str | None] = {}
    for target_field, aliases in COLUMN_ALIASES.items():
        matched: str | None = None
        for alias in aliases:
            if alias in normalized:
                matched = normalized[alias]
                break
        mapping[target_field] = matched
    return ColumnMapping(**mapping)


def _parse_date_value(raw: Any) -> date | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    text = str(raw).strip()
    if not text:
        return None
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _parse_decimal_value(raw: Any) -> Decimal | None:
    if raw is None:
        return None
    if isinstance(raw, Decimal):
        return raw
    if isinstance(raw, (int, float)):
        return Decimal(str(raw))
    text = str(raw).strip().replace("\u00a0", "").replace(" ", "")
    if not text:
        return None
    # Handle European decimal comma when no dot is present (e.g. "1250,50")
    if "," in text and "." not in text:
        if text.count(",") == 1 and len(text.split(",")[1]) in (1, 2):
            text = text.replace(",", ".")
        else:
            text = text.replace(",", "")
    else:
        text = text.replace(",", "")
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def _read_csv_rows(content: bytes) -> tuple[list[str], list[dict[str, Any]]]:
    text: str | None = None
    for encoding in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            text = content.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ValueError("Unable to decode CSV file. Please save as UTF-8.")

    sample = text[:4096]
    delimiter = ","
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        delimiter = dialect.delimiter
    except csv.Error:
        if ";" in sample and "," not in sample:
            delimiter = ";"

    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    if not reader.fieldnames:
        raise ValueError("CSV file has no header row.")
    headers = [str(col).strip() for col in reader.fieldnames if col is not None]
    rows = [{str(k).strip(): v for k, v in row.items() if k is not None} for row in reader]
    return headers, rows


def _read_xlsx_rows(content: bytes) -> tuple[list[str], list[dict[str, Any]]]:
    try:
        wb = load_workbook(filename=io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise ValueError("Invalid or unsupported Excel (.xlsx) file.") from exc

    sheet = wb.active
    if sheet is None:
        raise ValueError("Excel workbook contains no worksheets.")

    rows_iter = sheet.iter_rows(values_only=True)
    try:
        raw_headers = next(rows_iter)
    except StopIteration as exc:
        raise ValueError("Excel worksheet is empty.") from exc

    headers = [str(h).strip() if h is not None else f"column_{idx+1}" for idx, h in enumerate(raw_headers)]
    rows: list[dict[str, Any]] = []
    for raw_row in rows_iter:
        if all(cell is None or str(cell).strip() == "" for cell in raw_row):
            continue
        row_dict = {
            headers[idx]: raw_row[idx] if idx < len(raw_row) else None
            for idx in range(len(headers))
        }
        rows.append(row_dict)
    wb.close()
    return headers, rows


def _duplicate_key(
    tx_date: date,
    description: str,
    amount: Decimal,
    tx_type: str,
    counterparty: str | None,
) -> tuple[date, str, Decimal, str, str]:
    return (
        tx_date,
        description.strip().lower(),
        amount.quantize(Decimal("0.01")),
        tx_type,
        (counterparty or "").strip().lower(),
    )


def preview_transaction_import(
    db: Session,
    business_id: int,
    business_currency: str,
    filename: str,
    content: bytes,
    override_mapping: ColumnMapping | None = None,
) -> ImportPreviewResponse:
    """Parse CSV/XLSX, validate every row without discarding errors, and flag duplicates."""
    lower_name = filename.lower()
    if lower_name.endswith(".csv"):
        file_type = "csv"
        headers, raw_rows = _read_csv_rows(content)
    elif lower_name.endswith(".xlsx"):
        file_type = "xlsx"
        headers, raw_rows = _read_xlsx_rows(content)
    else:
        raise ValueError("Unsupported file format. Upload a .csv or .xlsx file.")

    suggested = detect_column_mapping(headers)
    mapping = override_mapping if override_mapping is not None else suggested

    existing_txs = db.scalars(
        select(Transaction).where(Transaction.business_id == business_id)
    ).all()
    seen_keys = {
        _duplicate_key(
            tx.transaction_date,
            tx.description,
            Decimal(tx.amount),
            tx.transaction_type,
            tx.counterparty,
        )
        for tx in existing_txs
    }

    parsed_rows: list[ParsedImportRow] = []
    valid_count = 0
    duplicate_count = 0
    invalid_count = 0

    for idx, raw in enumerate(raw_rows, start=1):
        errors: list[str] = []

        raw_date = raw.get(mapping.transaction_date) if mapping.transaction_date else None
        tx_date = _parse_date_value(raw_date)
        if tx_date is None:
            errors.append("Missing or invalid transaction date.")

        due_date: date | None = None
        if mapping.due_date and raw.get(mapping.due_date) not in (None, ""):
            due_date = _parse_date_value(raw.get(mapping.due_date))
            if due_date is None:
                errors.append("Invalid due date format.")

        raw_desc = raw.get(mapping.description) if mapping.description else None
        description = str(raw_desc).strip() if raw_desc is not None else ""
        if not description:
            errors.append("Missing description.")

        tx_type: TransactionType | None = None
        amount: Decimal | None = None

        if mapping.credit or mapping.debit:
            credit_val = _parse_decimal_value(raw.get(mapping.credit)) if mapping.credit else None
            debit_val = _parse_decimal_value(raw.get(mapping.debit)) if mapping.debit else None
            if credit_val and credit_val > 0 and (not debit_val or debit_val == 0):
                tx_type = "income"
                amount = credit_val
            elif debit_val and debit_val > 0 and (not credit_val or credit_val == 0):
                tx_type = "expense"
                amount = debit_val

        if amount is None and mapping.amount:
            parsed_amt = _parse_decimal_value(raw.get(mapping.amount))
            if parsed_amt is not None:
                if parsed_amt < 0:
                    tx_type = "expense"
                    amount = abs(parsed_amt)
                elif parsed_amt > 0:
                    amount = parsed_amt

        if mapping.transaction_type:
            raw_type = str(raw.get(mapping.transaction_type) or "").strip().lower()
            if raw_type in INCOME_SYNONYMS:
                tx_type = "income"
            elif raw_type in EXPENSE_SYNONYMS:
                tx_type = "expense"
            elif raw_type:
                errors.append(f"Unrecognized transaction type '{raw_type}'.")

        if tx_type is None and amount is not None:
            tx_type = "income"

        if amount is None or amount <= 0:
            errors.append("Missing or non-positive amount.")

        raw_currency = raw.get(mapping.currency) if mapping.currency else None
        currency = str(raw_currency).strip().upper() if raw_currency not in (None, "") else business_currency
        if not currency.isalpha() or len(currency) < 3:
            errors.append(f"Invalid currency '{currency}'.")
        elif currency != business_currency:
            errors.append(
                f"Currency '{currency}' does not match business base currency '{business_currency}'."
            )

        raw_cat = raw.get(mapping.category) if mapping.category else None
        if raw_cat not in (None, "") and str(raw_cat).strip().lower() != "uncategorized":
            category = str(raw_cat).strip().lower()
        else:
            category = suggest_transaction_category(description, tx_type) if description else "uncategorized"

        raw_party = raw.get(mapping.counterparty) if mapping.counterparty else None
        counterparty = str(raw_party).strip() if raw_party not in (None, "") else None

        raw_status = raw.get(mapping.payment_status) if mapping.payment_status else None
        payment_status: PaymentStatus = "paid"
        if raw_status not in (None, ""):
            normalized_status = str(raw_status).strip().lower()
            if normalized_status in STATUS_SYNONYMS:
                payment_status = STATUS_SYNONYMS[normalized_status]
            else:
                errors.append(f"Unrecognized payment status '{raw_status}'.")

        is_duplicate = False
        if not errors and tx_date is not None and amount is not None and tx_type is not None:
            key = _duplicate_key(tx_date, description, amount, tx_type, counterparty)
            if key in seen_keys:
                is_duplicate = True
            else:
                seen_keys.add(key)

        if errors:
            row_status = "invalid"
            invalid_count += 1
        elif is_duplicate:
            row_status = "duplicate"
            duplicate_count += 1
        else:
            row_status = "valid"
            valid_count += 1

        parsed_rows.append(
            ParsedImportRow(
                row_number=idx,
                status=row_status,
                errors=errors,
                is_duplicate=is_duplicate,
                raw_data={k: (v.isoformat() if isinstance(v, (date, datetime)) else v) for k, v in raw.items()},
                transaction_date=tx_date,
                due_date=due_date,
                description=description or None,
                amount=amount.quantize(Decimal("0.01")) if amount is not None else None,
                currency=currency,
                transaction_type=tx_type,
                category=category,
                counterparty=counterparty,
                payment_status=payment_status,
                is_estimate=False,
            )
        )

    return ImportPreviewResponse(
        filename=filename,
        file_type=file_type,
        detected_columns=headers,
        suggested_mapping=mapping,
        total_rows=len(parsed_rows),
        valid_count=valid_count,
        duplicate_count=duplicate_count,
        invalid_count=invalid_count,
        rows=parsed_rows,
    )


def confirm_transaction_import(
    db: Session,
    business_id: int,
    business_currency: str,
    rows: list[ConfirmedImportRow],
    source: TransactionSource,
    skip_duplicates: bool = True,
) -> ImportConfirmResponse:
    """Persist user-confirmed import rows while enforcing currency and duplicate rules."""
    existing_txs = db.scalars(
        select(Transaction).where(Transaction.business_id == business_id)
    ).all()
    seen_keys = {
        _duplicate_key(
            tx.transaction_date,
            tx.description,
            Decimal(tx.amount),
            tx.transaction_type,
            tx.counterparty,
        )
        for tx in existing_txs
    }

    accepted = 0
    skipped_duplicates = 0
    rejected = 0
    rejected_reasons: list[str] = []
    created_records: list[Transaction] = []

    for idx, row in enumerate(rows, start=1):
        row_currency = row.currency.strip().upper()
        if row_currency != business_currency:
            rejected += 1
            rejected_reasons.append(
                f"Row {idx} ({row.description}): currency '{row_currency}' != '{business_currency}'."
            )
            continue

        key = _duplicate_key(
            row.transaction_date,
            row.description,
            row.amount,
            row.transaction_type,
            row.counterparty,
        )
        if skip_duplicates and key in seen_keys:
            skipped_duplicates += 1
            continue
        seen_keys.add(key)

        tx = Transaction(
            business_id=business_id,
            transaction_date=row.transaction_date,
            due_date=row.due_date,
            description=row.description.strip(),
            amount=row.amount.quantize(Decimal("0.01")),
            currency=row_currency,
            transaction_type=row.transaction_type,
            category=row.category.strip().lower() or "uncategorized",
            counterparty=row.counterparty.strip() if row.counterparty else None,
            payment_status=row.payment_status,
            source="user_estimate" if row.is_estimate else source,
            is_estimate=row.is_estimate,
        )
        db.add(tx)
        created_records.append(tx)
        accepted += 1

    db.commit()
    for tx in created_records:
        db.refresh(tx)

    return ImportConfirmResponse(
        accepted_count=accepted,
        skipped_duplicate_count=skipped_duplicates,
        rejected_count=rejected,
        rejected_reasons=rejected_reasons,
        created_ids=[tx.id for tx in created_records],
    )
