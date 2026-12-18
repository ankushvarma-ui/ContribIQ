import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.config import Settings, load_settings
from app.providers.base import LlmProvider
from app.routes import analysis, health
from app.security.payload_validator import BodySizeLimitMiddleware
from app.services.analysis_service import AnalysisService


def build_provider(settings: Settings) -> LlmProvider | None:
    if settings.llm_provider == "anthropic":
        from app.providers.anthropic_provider import AnthropicProvider
        return AnthropicProvider(settings.model, settings.use_refusal_fallback)
    return None  # "none": service runs, readiness reports not ready, analyze returns 503


def create_app(settings: Settings | None = None, provider: LlmProvider | None = None) -> FastAPI:
    settings = settings or load_settings()
    app = FastAPI(title="ContribIQ AI service", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    app.state.analysis = AnalysisService(provider or build_provider(settings), settings.max_concurrency, settings.inference_timeout_s)
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_request_bytes)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        # Do not echo the payload back (it contains third-party text).
        return JSONResponse({"detail": "invalid request"}, status_code=422)

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        logging.getLogger("contribiq.ai").error("unhandled error: %s", type(exc).__name__)
        return JSONResponse({"detail": "internal error"}, status_code=500)

    app.include_router(health.router)
    app.include_router(analysis.router)
    return app
# Run: uvicorn --factory app.main:create_app --host 127.0.0.1 --port 8001
