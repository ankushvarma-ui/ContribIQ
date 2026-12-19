"""What every explanation provider must offer. A provider only rewords supplied evidence: it gets no tools,
no database, no GitHub access, and its output never changes scores, availability or ranking."""
from typing import Protocol

from app.schemas.response import LlmReport


class ProviderError(Exception):
    """Any provider failure (unreachable, timeout, refusal, unreadable output). The message is safe to log."""


class Provider(Protocol):
    name: str

    async def generate_report(self, system_prompt: str, user_prompt: str, timeout_s: float) -> LlmReport: ...
