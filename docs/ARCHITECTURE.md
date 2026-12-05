# LAST 30 — Architecture & Methodology

## Overview
LAST 30 is an AI-powered business resilience and decision-intelligence MVP developed by **NOVIX** for the AI Impact Challenge 3.0.

It is built around three core workflows:
1. **Business Resilience Radar** (`DashboardPage.tsx`, `calculator.py`, `baseline.py`, `risk/engine.py`)
2. **What-if Decision Lab** (`DecisionLabPage.tsx`, `interpreter.py`, `simulator.py`, `explainer.py`)
3. **Intervention Comparator** (`InterventionsPage.tsx`, `library.py`, `interventions/simulator.py`, `advisor.py`)

Plus supporting capabilities:
- **CSV / Excel Ledger Ingestion** (`ingestion.py`) with column detection, validation, duplicate detection, preview, and explicit confirmation.
- **Document Intelligence** (`extractor.py`) for PDF/image/text invoices and receipts with prompt-injection boundaries (`<UNTRUSTED_DOCUMENT_CONTENT>`) and mandatory user confirmation.

## Financial Methodology & Formulas

- **Net Realized Cash Flow:**
  `Net Realized Cash Flow = Realized Paid Inflows - Realized Paid Outflows`
- **Current Cash Balance:**
  `Current Cash Balance = Opening Cash Balance + All Paid Actual Inflows (<= as_of_date) - All Paid Actual Outflows (<= as_of_date)`
- **Projected Cash Balance:**
  `Ending Cash(t) = Starting Cash(t) + Expected Inflows(t) - Expected Outflows(t)`
- **Cash Runway Guardrails:**
  Runway is only calculated when at least 2 distinct months or 30 days of historical paid actual records exist AND historical net burn is positive. Otherwise, LAST 30 explicitly reports `insufficient_data` or `cash_positive`.
- **Data Integrity Separation:**
  Historical actual records (`is_estimate=False`), user-entered future estimates (`is_estimate=True`), scheduled obligations (`FinancialObligation`), and system baseline projections (`system_forecast`) are tracked and labeled separately. Overdue receivables are never assumed to settle automatically in future projections.
- **Statistical Anomaly Detection:**
  Uses robust Median + MAD (`|modified Z| >= 3.5`, falling back to median multiple when MAD is zero) per transaction type, activating only when at least 5 actual records of that type exist. Outliers are flagged for review and never labeled as fraud or failure.
- **Out-of-Sample Forecast Evaluation:**
  When 3 or more distinct actual historical months exist, walk-forward evaluation compares naive last-month persistence against a 2-month moving average using out-of-sample MAE.

## AI Architecture & Responsible AI

- **Provider Abstraction:** `AIProvider` (`backend/app/services/ai/base.py`) supports Google Gemini (`gemini`) and OpenAI-compatible HTTP APIs (`openai_compatible`), or explicit offline mode (`none`).
- **Deterministic Boundary:** The LLM never computes cash balances or projections. It only parses natural-language events into Pydantic schemas (`AIInterpretedEvent`), extracts invoice fields (`ExtractedInvoiceData`), and explains deterministic Python engine outputs (`AIExplanation`, `AIInterventionRecommendation`).
- **Graceful Unavailability:** If credentials are missing or the upstream AI call fails/times out, API routes return HTTP `503` without fabricating fake AI output, while manual simulation builders and deterministic text parsing remain usable.
- **Externalized Prompts:** System prompts live in `backend/app/prompts/` outside API handlers.
- **Privacy & Consent:** External AI calls require explicit user consent flags and send only scenario context and aggregated numerical results—never API keys or unrelated raw database dumps.
