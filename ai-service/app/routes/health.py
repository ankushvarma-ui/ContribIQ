from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.providers.base import ProviderError
from app.services.issue_explainer import PROMPT_VERSION

router = APIRouter()


@router.get("/health")
async def health():
    return {"status": "ok"}


@router.get("/ready")
async def ready(request: Request):
    analysis = request.app.state.analysis
    if not analysis.ready:
        return JSONResponse({"status": "not_ready", "reason": "no AI provider configured"}, status_code=503)
    check = getattr(analysis.provider, "check", None)
    if check:
        try:
            await check()
        except ProviderError as e:
            return JSONResponse({"status": "not_ready", "reason": str(e)}, status_code=503)
    provider = analysis.provider
    return {"status": "ready", "provider": provider.name, "model": getattr(provider, "model", ""), "prompt_version": PROMPT_VERSION}
