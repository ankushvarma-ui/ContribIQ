import asyncio

from pydantic import ValidationError

from app.providers.base import LlmProvider, ProviderError
from app.schemas.request import AnalysisRequest
from app.schemas.response import AnalysisReport, AnalysisResponse
from app.services.evidence_validator import ReportRejected, validate_report
from app.services.issue_explainer import SYSTEM_PROMPT, build_user_prompt


class Busy(Exception):
    pass


class AnalysisService:
    def __init__(self, provider: LlmProvider | None, max_concurrency: int, timeout_s: float):
        self.provider = provider
        self.timeout_s = timeout_s
        self._sem = asyncio.Semaphore(max_concurrency)

    @property
    def ready(self) -> bool:
        return self.provider is not None

    async def analyze(self, req: AnalysisRequest) -> AnalysisResponse:
        if self.provider is None:
            raise ProviderError("no LLM provider configured")
        if self._sem.locked():
            raise Busy()  # bounded concurrency: shed load instead of queueing
        async with self._sem:
            try:
                raw = await asyncio.wait_for(
                    self.provider.generate_report(SYSTEM_PROMPT, build_user_prompt(req), self.timeout_s),
                    timeout=self.timeout_s + 5,
                )
            except asyncio.TimeoutError as e:
                raise ProviderError("LLM request timed out") from e
        try:
            report = AnalysisReport.model_validate(raw.model_dump())
        except ValidationError as e:
            raise ReportRejected("LLM output violates the response schema") from e
        return AnalysisResponse(provider=self.provider.name, report=validate_report(report, req))
