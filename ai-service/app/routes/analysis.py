import logging

from fastapi import APIRouter, Depends, HTTPException, Request

from app.providers.base import ProviderError
from app.schemas.request import AnalysisRequest
from app.schemas.response import AnalysisResponse
from app.security.service_auth import require_service_token
from app.services.analysis_service import Busy
from app.services.evidence_validator import ReportRejected

log = logging.getLogger("contribiq.ai")
router = APIRouter(prefix="/internal/v1", dependencies=[Depends(require_service_token)])


@router.post("/analyze", response_model=AnalysisResponse)
async def analyze(body: AnalysisRequest, request: Request) -> AnalysisResponse:
    service = request.app.state.analysis
    try:
        return await service.analyze(body)
    except Busy:
        raise HTTPException(status_code=503, detail="busy")
    except ReportRejected as e:
        log.warning("report rejected: %s", e)
        raise HTTPException(status_code=422, detail="analysis rejected")
    except ProviderError as e:
        log.warning("provider error: %s", e)
        raise HTTPException(status_code=503, detail="analysis unavailable")
