"""Runs one analysis: daily cap, bounded concurrency, timeout, schema check, evidence check."""
import asyncio
import datetime

from pydantic import ValidationError

from app.providers.base import ProviderError
from app.schemas.request import AnalysisRequest
from app.schemas.response import AnalysisReport, AnalysisResponse
from app.services.evidence_validator import ReportRejected, validate_report
from app.services.issue_explainer import SYSTEM_PROMPT, build_user_prompt


class Busy(Exception):
    """All analysis slots are in use."""


class DailyLimitReached(Exception):
    """The configured number of provider calls for today (UTC) has been used."""


class AnalysisService:
    def __init__(self, provider, max_concurrency: int, timeout_s: float, daily_limit: int):
        self.provider = provider  # None when AI_PROVIDER=none
        self.timeout_s = timeout_s
        self.daily_limit = daily_limit
        self._slots = asyncio.Semaphore(max_concurrency)
        # shortcut: the daily count lives in this process and resets on restart; persist it before running several instances.
        self._day, self._used = None, 0

    @property
    def ready(self) -> bool:
        return self.provider is not None

    def _take_daily_slot(self) -> None:
        today = datetime.datetime.now(datetime.timezone.utc).date()
        if self._day != today:
            self._day, self._used = today, 0
        if self._used >= self.daily_limit:
            raise DailyLimitReached()
        self._used += 1

    async def analyze(self, req: AnalysisRequest) -> AnalysisResponse:
        if self.provider is None:
            raise ProviderError("no AI provider configured")
        if self._slots.locked():
            raise Busy()  # refuse instead of queueing: the backend shows "unavailable"
        self._take_daily_slot()
        async with self._slots:
            try:
                raw = await asyncio.wait_for(
                    self.provider.generate_report(SYSTEM_PROMPT, build_user_prompt(req), self.timeout_s),
                    timeout=self.timeout_s + 5,
                )
            except asyncio.TimeoutError as e:
                raise ProviderError("AI request timed out") from e
        try:
            report = AnalysisReport.model_validate(raw.model_dump())
        except ValidationError as e:
            raise ReportRejected("AI output violates the response schema") from e
        return AnalysisResponse(provider=self.provider.name, report=validate_report(report, req))
