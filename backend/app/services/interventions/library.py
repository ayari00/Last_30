"""Modular catalog of business resilience interventions and default trade-offs."""

from app.schemas.intervention import InterventionCatalogItem, InterventionType

INTERVENTION_CATALOG: dict[InterventionType, InterventionCatalogItem] = {
    "delay_supplier_payment": InterventionCatalogItem(
        intervention_type="delay_supplier_payment",
        label="Negotiate Delayed Supplier Payments",
        description="Move scheduled supplier payment(s) later by a negotiated number of days.",
        default_trade_offs=[
            "Preserves near-term cash, but requires supplier agreement and may affect supplier trust.",
            "May forfeit early-payment discounts or incur late fees if unnegotiated.",
        ],
        supports_days_shifted=True,
        supports_target_counterparty=True,
        supports_target_category=True,
    ),
    "request_customer_advance": InterventionCatalogItem(
        intervention_type="request_customer_advance",
        label="Request Partial Customer Payment / Advance",
        description="Collect a percentage of an upcoming or delayed customer receivable earlier.",
        default_trade_offs=[
            "Improves liquidity quickly without debt, but requires commercial negotiation.",
            "Customer may request a small price discount in exchange for early partial payment.",
        ],
        supports_percentage=True,
        supports_target_counterparty=True,
    ),
    "reduce_discretionary_expenses": InterventionCatalogItem(
        intervention_type="reduce_discretionary_expenses",
        label="Reduce Discretionary Expenses",
        description="Cut discretionary or selected category expenses by a percentage.",
        default_trade_offs=[
            "Directly reduces cash burn without external negotiation.",
            "Excessive cuts can slow sales growth, marketing, or maintenance readiness.",
        ],
        supports_percentage=True,
        supports_target_category=True,
    ),
    "postpone_planned_purchase": InterventionCatalogItem(
        intervention_type="postpone_planned_purchase",
        label="Postpone a Planned Purchase",
        description="Defer a scheduled equipment or non-urgent purchase by a specified number of days.",
        default_trade_offs=[
            "Frees cash immediately during the pressure window.",
            "May delay capacity upgrades, harvest efficiency, or planned operational improvements.",
        ],
        supports_days_shifted=True,
        supports_target_category=True,
    ),
    "accelerate_invoice_collection": InterventionCatalogItem(
        intervention_type="accelerate_invoice_collection",
        label="Accelerate Collection of Outstanding Invoices",
        description="Collect overdue or pending receivables earlier via active follow-up.",
        default_trade_offs=[
            "Converts existing earned revenue into cash without borrowing.",
            "Depends on customer solvency and administrative follow-up capacity.",
        ],
        supports_days_shifted=True,
        supports_percentage=True,
        supports_target_counterparty=True,
    ),
    "adjust_operational_spending": InterventionCatalogItem(
        intervention_type="adjust_operational_spending",
        label="Adjust Planned Operational Spending",
        description="Reduce planned operational outflows by a percentage or fixed amount.",
        default_trade_offs=[
            "Stabilizes cash buffer across recurring outflows.",
            "May constrain production capacity, labor hours, or service delivery.",
        ],
        supports_percentage=True,
        supports_fixed_amount=True,
        supports_target_category=True,
    ),
    "explore_short_term_financing": InterventionCatalogItem(
        intervention_type="explore_short_term_financing",
        label="Explore Short-Term Financing",
        description="Simulate a temporary working-capital bridge facility (simulation only; no borrowing executed).",
        default_trade_offs=[
            "Bridges severe short-term cash shortfalls when inflows are delayed.",
            "Introduces interest/fee costs and creates a future repayment obligation.",
        ],
        supports_fixed_amount=True,
    ),
}


COMBINED_BUNDLE_TRADE_OFF = (
    "Combines multiple financial levers to distribute pressure across suppliers, customers, and internal costs."
)


def list_intervention_catalog() -> list[InterventionCatalogItem]:
    return list(INTERVENTION_CATALOG.values())
