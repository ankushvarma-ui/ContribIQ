import logging

from fastapi import APIRouter, Depends, HTTPException, Request

from app.providers.base import ProviderError
from app.schemas.request import AnalysisRequest
from app.schemas.response import AnalysisResponse
from app.security.service_auth import require_service_token
from app.services.analysis_service import Busy, DailyLimitReached
from app.services.evidence_validator import ReportRejected

log = logging.getLogger("contribiq.ai")
router = APIRouter()


@router.post("/internal/v1/analyze", response_model=AnalysisResponse, dependencies=[Depends(require_service_token)])
async def analyze(body: AnalysisRequest, request: Request) -> AnalysisResponse:
    try:
        return await request.app.state.analysis.analyze(body)
    except (Busy, DailyLimitReached) as e:
        raise HTTPException(status_code=503, detail="daily limit reached" if isinstance(e, DailyLimitReached) else "busy")
    except ReportRejected as e:
        log.warning("report rejected: %s", e)
        raise HTTPException(status_code=422, detail="analysis rejected")
    except ProviderError as e:
        log.warning("provider error: %s", e)
        raise HTTPException(status_code=503, detail="analysis unavailable")
