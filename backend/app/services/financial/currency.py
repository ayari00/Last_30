"""Verified currency conversion helper enforcing explicit exchange rate and conversion date."""

from datetime import date
from decimal import Decimal

from app.services.financial.calculator import q2


def convert_to_base_currency(
    amount: Decimal,
    currency: str,
    base_currency: str,
    exchange_rate: Decimal | None = None,
    exchange_rate_date: date | None = None,
) -> tuple[Decimal, str, Decimal | None, str | None, Decimal | None, date | None]:
    """
    Validate and convert an amount to the business's base currency.
    Returns (base_amount, base_currency, original_amount, original_currency, rate, rate_date).
    Raises ValueError if currencies differ without both an explicit positive rate and conversion date.
    """
    src_ccy = currency.strip().upper()
    tgt_ccy = base_currency.strip().upper()
    if src_ccy == tgt_ccy:
        return q2(amount), tgt_ccy, None, None, None, None

    if exchange_rate is None or exchange_rate <= 0 or exchange_rate_date is None:
        raise ValueError(
            f"Transaction currency '{src_ccy}' does not match business base currency '{tgt_ccy}'. "
            "Provide both a verified exchange_rate (> 0) and exchange_rate_date to convert."
        )

    converted = q2(amount * exchange_rate)
    return converted, tgt_ccy, q2(amount), src_ccy, exchange_rate, exchange_rate_date
