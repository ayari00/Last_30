# LAST 30

**AI-Powered Business Resilience and Decision Intelligence Platform** — developed by **NOVIX** for the AI Impact Challenge 3.0.

> *"Know your risk. Simulate your options. Act before it's too late."*

## Core Capabilities

1. **Business Resilience Radar:** Real financial metrics (cash position, net cash flow, receivables/payables, 30/90-day obligations, guarded runway), monthly actual vs. estimate trends, daily/weekly cash-flow projections, statistical anomaly detection, and transparent evidence-backed risk alerts.
2. **What-if Decision Lab:** Natural-language event interpretation via a modular AI provider, clarification requests for missing/ambiguous parameters, deterministic scenario simulation across 8 event types (including agricultural harvest delays and yield drops), scenario history, and grounded AI explanations.
3. **Intervention Comparator:** Modular intervention library (supplier payment deferral, customer advances, discretionary expense cuts, purchase postponement, accelerated collection, operational adjustments, short-term financing simulation), side-by-side trajectory comparison, trade-offs, and AI recommendation layer.
4. **Data Ingestion & Document Intelligence:** CSV/Excel upload with column mapping, validation, duplicate detection, and preview confirmation; PDF/image/text invoice extraction with prompt-injection boundaries and mandatory user confirmation.

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Recharts, Lucide Icons (`frontend/`)
- **Backend:** Python, FastAPI, Pydantic, SQLAlchemy, Alembic, PyMuPDF, OpenPyXL (`backend/`)
- **Database:** SQLite for local development (`DATABASE_URL=sqlite:///...`), configurable for PostgreSQL (`postgresql+psycopg2://...`)

## Local Setup

### 1. Configure Environment
Copy `.env.example` to `.env` at the repository root:
```powershell
Copy-Item .env.example .env
```
Configure `GEMINI_API_KEY` (or `OPENAI_API_KEY` + `AI_PROVIDER=openai_compatible`) if you want live LLM interpretation and explanations. Leave keys blank or set `AI_PROVIDER=none` to use manual builders and deterministic analysis offline.

### 2. Backend Setup & Startup
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

### 3. Frontend Setup & Startup
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` (Vite proxies `/api` requests to `http://127.0.0.1:8000`).

## Sample Synthetic Test Fixtures

Clearly labeled synthetic CSV fixtures for manual testing live in `docs/sample_fixtures/`:
- `docs/sample_fixtures/sample_sme_transactions.csv`
- `docs/sample_fixtures/sample_agriculture_cooperative.csv`

These files are never auto-loaded into the application database; upload them manually via **Financial Data → CSV / Excel Import** after creating a business profile.

## Running Automated Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

Frontend build & lint verification:
```powershell
cd frontend
npm run build
npm run lint
```

For architecture, formulas, and AI safety details, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
