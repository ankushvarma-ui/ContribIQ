from abc import ABC, abstractmethod

from app.schemas.response import LlmReport


class ProviderError(Exception):
    """Any provider failure (unreachable, timeout, refusal, unparseable output). Message is safe to log."""


class LlmProvider(ABC):
    name: str

    @abstractmethod
    async def generate_report(self, system_prompt: str, user_prompt: str, timeout_s: float) -> LlmReport:
        """Return a structured report or raise ProviderError."""
