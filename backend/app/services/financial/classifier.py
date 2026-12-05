"""Lightweight local text classifier for automatic transaction category suggestions."""

import re

CATEGORY_KEYWORDS: dict[str, tuple[str, ...]] = {
    "harvest_sales": ("harvest", "olive", "citrus", "crop", "yield", "grain", "export batch", "mill"),
    "fertilizer": ("fertilizer", "engrais", "seed", "pesticide", "compost", "agroinputs"),
    "fuel": ("fuel", "diesel", "gasoline", "carburant", "transport", "petrol"),
    "labor": ("labor", "harvest crew", "seasonal worker", "milling", "wages"),
    "payroll": ("salary", "salaries", "payroll", "salaire", "cnss", "staff"),
    "rent": ("rent", "lease", "loyer", "office space", "warehouse"),
    "utilities": ("electricity", "water", "steg", "sonede", "internet", "telecom", "cloud", "hosting", "server"),
    "marketing": ("marketing", "ads", "advertising", "campaign", "trade fair", "expo", "promo"),
    "equipment": ("equipment", "machinery", "tractor", "pump", "hardware", "laptop", "generator"),
    "maintenance": ("repair", "maintenance", "entretien", "service"),
    "supplies": ("packaging", "box", "bag", "supplies", "paper", "material", "clay", "glaze"),
    "taxes": ("tax", "vat", "tva", "impot", "fiscal", "duty"),
    "subscriptions": ("subscription", "saas", "software", "license", "renewal"),
    "sales": ("sale", "sales", "invoice", "order", "client", "revenue", "retail", "wholesale"),
}


def suggest_transaction_category(description: str, transaction_type: str | None) -> str:
    """Suggest a normalized category from transaction description tokens."""
    text = re.sub(r"[^a-z0-9\s]", " ", description.lower())
    best_cat = "sales" if transaction_type == "income" else "operations"
    best_score = 0

    for category, keywords in CATEGORY_KEYWORDS.items():
        score = 0
        for kw in keywords:
            if kw in text:
                score += 2 if " " in kw else 1
        if score > best_score:
            best_score = score
            best_cat = category

    return best_cat
