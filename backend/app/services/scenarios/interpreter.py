"""Natural-language business event interpretation and completeness checks."""

from sqlalchemy.orm import Session

from app.models.business import Business
from app.models.obligation import FinancialObligation
from app.models.transaction import Transaction
from app.prompts.event_interpretation import EVENT_INTERPRETATION_SYSTEM_PROMPT
from app.schemas.scenario import AIInterpretedEvent, EventInterpretResponse
from app.services.ai.base import AIProvider


def _validate_completeness(
    parsed: AIInterpretedEvent,
    customers: list[str],
    suppliers: list[str],
) -> tuple[list[str], list[str]]:
    """Enforce deterministic parameter completeness without fabricating missing numbers."""
    missing = list(parsed.missing_information)
    questions = list(parsed.clarification_questions)

    if parsed.event_type in ("payment_delay", "harvest_delay"):
        if parsed.delay_days is None or parsed.delay_days <= 0:
            if "delay_days" not in missing:
                missing.append("delay_days")
            questions.append("How many days is the payment or harvest delayed?")

        if parsed.event_type == "payment_delay" and not parsed.target_counterparty and len(customers) > 1:
            if "target_counterparty" not in missing:
                missing.append("target_counterparty")
            questions.append(
                f"Which customer is delaying payment (e.g., {', '.join(customers[:5])}, or your major customer)?"
            )

    elif parsed.event_type in ("revenue_decrease", "production_decrease"):
        if parsed.percentage_change is None and parsed.amount_change is None:
            missing.append("percentage_change or amount_change")
            questions.append("By what percentage (or exact amount) will revenue/production decrease?")

    elif parsed.event_type in ("expense_increase", "supplier_price_increase"):
        if parsed.percentage_change is None and parsed.amount_change is None:
            missing.append("percentage_change or amount_change")
            questions.append("By what percentage or fixed amount will expenses/prices increase?")
        if parsed.event_type == "supplier_price_increase" and not parsed.target_counterparty and not parsed.target_category and len(suppliers) > 1:
            # Helpful clarification without blocking if user wants all suppliers
            pass

    elif parsed.event_type == "unexpected_expense":
        if parsed.amount_change is None or parsed.amount_change <= 0:
            missing.append("amount_change")
            questions.append("What is the expected amount of this unexpected expense?")

    elif parsed.event_type == "custom_event":
        if parsed.direction is None:
            missing.append("direction")
            questions.append("Does this custom event affect inflows (income) or outflows (expenses)?")
        if parsed.amount_change is None and parsed.percentage_change is None:
            missing.append("amount_change or percentage_change")
            questions.append("What amount or percentage change should be applied?")

    # Deduplicate questions cleanly
    dedup_questions = list(dict.fromkeys(questions))
    dedup_missing = list(dict.fromkeys(missing))
    return dedup_missing, dedup_questions


def interpret_business_event(
    provider: AIProvider,
    business: Business,
    transactions: list[Transaction],
    obligations: list[FinancialObligation],
    user_prompt: str,
) -> EventInterpretResponse:
    """Interpret natural language into validated scenario parameters and highlight missing info."""
    customers = sorted(
        {
            tx.counterparty.strip()
            for tx in transactions
            if tx.counterparty and tx.transaction_type == "income"
        }
        | {
            ob.counterparty.strip()
            for ob in obligations
            if ob.counterparty and ob.obligation_type == "receivable"
        }
    )
    suppliers = sorted(
        {
            tx.counterparty.strip()
            for tx in transactions
            if tx.counterparty and tx.transaction_type == "expense"
        }
        | {
            ob.counterparty.strip()
            for ob in obligations
            if ob.counterparty and ob.obligation_type == "payable"
        }
    )
    categories = sorted(
        {tx.category for tx in transactions if tx.category}
        | {ob.category for ob in obligations if ob.category}
    )

    unpaid_items = [
        f"{tx.description} ({tx.counterparty or 'unknown'}, {tx.amount} {business.currency}, {tx.transaction_type}, due {(tx.due_date or tx.transaction_date).isoformat()}, {tx.payment_status})"
        for tx in transactions
        if tx.payment_status != "paid"
    ] + [
        f"{ob.description} ({ob.counterparty or 'unknown'}, {ob.amount} {business.currency}, {ob.obligation_type}, due {ob.due_date.isoformat()}, {ob.status})"
        for ob in obligations
        if ob.status != "paid"
    ]

    context_prompt = (
        f"Business context: name='{business.name}', type='{business.business_type}', "
        f"currency='{business.currency}', opening_cash='{business.opening_cash_balance}', "
        f"notes='{business.notes or ''}'.\n"
        f"Known customer names (for matching only): {customers[:15]}\n"
        f"Known supplier names (for matching only): {suppliers[:15]}\n"
        f"Known categories: {categories[:15]}\n"
        f"Unpaid / pending items: {unpaid_items[:12]}\n\n"
        f"User event description:\n{user_prompt}"
    )

    parsed = provider.generate_structured_json(
        system_prompt=EVENT_INTERPRETATION_SYSTEM_PROMPT,
        user_prompt=context_prompt,
        response_model=AIInterpretedEvent,
    )

    missing, questions = _validate_completeness(parsed, customers, suppliers)
    parsed.missing_information = missing
    parsed.clarification_questions = questions
    parsed.needs_clarification = len(missing) > 0

    return EventInterpretResponse(
        interpreted=parsed,
        ready_to_simulate=not parsed.needs_clarification,
        available_customers=customers,
        available_suppliers=suppliers,
        available_categories=categories,
    )
