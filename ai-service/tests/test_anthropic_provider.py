import asyncio
from types import SimpleNamespace

import anthropic
import httpx
import pytest

from app.providers.anthropic_provider import AnthropicProvider
from app.providers.base import ProviderError
from app.schemas.response import LlmReport

REPORT = LlmReport(summary="s", claims=[], investigation_steps=[], learning_requirements=[], clarification_questions=[])


class StubMessages:
    def __init__(self, response=None, error=None):
        self.response, self.error, self.kwargs = response, error, None

    async def parse(self, **kwargs):
        self.kwargs = kwargs
        if self.error:
            raise self.error
        return self.response


def provider(response=None, error=None, fallback=True):
    stub = StubMessages(response, error)
    return AnthropicProvider("claude-opus-5-5", fallback, client=SimpleNamespace(messages=stub)), stub


def run(p):
    return asyncio.run(p.generate_report("sys", "user", 5))


def test_returns_parsed_output_and_sends_expected_request():
    p, stub = provider(SimpleNamespace(stop_reason="end_turn", parsed_output=REPORT))
    assert run(p) == REPORT
    assert stub.kwargs["model"] == "claude-opus-5-5"
    assert stub.kwargs["output_format"] is LlmReport
    assert stub.kwargs["extra_body"] == {"fallbacks": "default"}


@pytest.mark.parametrize("stop", ["refusal", "max_tokens"])
def test_refusal_and_truncation_raise(stop):
    p, _ = provider(SimpleNamespace(stop_reason=stop, parsed_output=REPORT))
    with pytest.raises(ProviderError):
        run(p)


def test_sdk_errors_become_provider_errors():
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    for err in [anthropic.APITimeoutError(request=req), anthropic.APIConnectionError(request=req), ValueError("bad json")]:
        p, _ = provider(error=err)
        with pytest.raises(ProviderError):
            run(p)
