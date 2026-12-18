from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

router = APIRouter()


@router.get("/health")
async def health():
    return {"status": "ok"}


@router.get("/ready")
async def ready(request: Request):
    if request.app.state.analysis.ready:
        return {"status": "ready", "provider": request.app.state.analysis.provider.name}
    return JSONResponse({"status": "not_ready", "reason": "no LLM provider configured"}, status_code=503)
