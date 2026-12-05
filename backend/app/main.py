"""LAST 30 FastAPI application entrypoint."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.ai import router as ai_router
from app.api.analysis import router as analysis_router
from app.api.businesses import router as businesses_router
from app.api.documents import router as documents_router
from app.api.interventions import router as interventions_router
from app.api.obligations import router as obligations_router
from app.api.scenarios import router as scenarios_router
from app.api.transactions import router as transactions_router
from app.core.config import get_settings
from app.core.database import init_db


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        description="AI-Powered Business Resilience and Decision Intelligence Platform by NOVIX",
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health", tags=["system"])
    def health_check() -> dict[str, str]:
        return {"status": "ok", "app": settings.app_name}

    app.include_router(businesses_router)
    app.include_router(transactions_router)
    app.include_router(obligations_router)
    app.include_router(documents_router)
    app.include_router(analysis_router)
    app.include_router(scenarios_router)
    app.include_router(interventions_router)
    app.include_router(ai_router)
    return app


app = create_app()
