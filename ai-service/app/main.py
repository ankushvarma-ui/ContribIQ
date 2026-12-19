"""FastAPI app. Run: uvicorn --factory app.main:create_app --host 127.0.0.1 --port 8001"""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.config import Settings, load_settings
from app.routes import analysis, health
from app.security.payload_validator import body_size_limit
from app.services.analysis_service import AnalysisService

log = logging.getLogger("contribiq.ai")


def build_provider(settings: Settings):
    """Exactly the configured provider, never a different one as a fallback."""
    if settings.ai_provider == "ollama":
        from app.providers.ollama_provider import OllamaProvider
        return OllamaProvider(settings.ollama_url, settings.ollama_model, settings.ollama_model_digest or None)
    if settings.ai_provider == "claude":
        from app.providers.claude_provider import ClaudeProvider
        return ClaudeProvider(settings.claude_model, settings.use_refusal_fallback)
    return None  # "none": /ready says not ready and /analyze returns 503; the backend shows its rule-based report


def create_app(settings: Settings | None = None, provider=None) -> FastAPI:
    settings = settings or load_settings()
    app = FastAPI(title="ContribIQ AI service", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    app.state.analysis = AnalysisService(
        provider or build_provider(settings), settings.max_concurrency, settings.inference_timeout_s, settings.daily_limit)
    app.middleware("http")(body_size_limit(settings.max_request_bytes))

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        return JSONResponse({"detail": "invalid request"}, status_code=422)  # never echo third-party text back

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        log.error("unhandled error: %s", type(exc).__name__)
        return JSONResponse({"detail": "internal error"}, status_code=500)

    app.include_router(health.router)
    app.include_router(analysis.router)
    return app
