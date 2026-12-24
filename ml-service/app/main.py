from datetime import UTC, datetime

from fastapi import FastAPI

from app.core.config import settings


def create_app() -> FastAPI:
    app = FastAPI(
        title="DukaanIQ ML Service",
        version=settings.ml_service_version,
        description=(
            "Phase 1 foundation for DukaanIQ's internal forecasting service. "
            "No ML models or prediction endpoints are implemented yet."
        ),
    )

    @app.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": settings.ml_service_name,
            "version": settings.ml_service_version,
            "environment": settings.ml_service_env,
            "timestamp": datetime.now(UTC).isoformat(),
        }

    return app


app = create_app()
