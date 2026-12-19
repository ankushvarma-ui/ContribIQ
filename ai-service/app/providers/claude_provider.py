"""Claude via the official SDK. Optional and off by default: used only when AI_PROVIDER=claude and CLAUDE_APPROVED=1."""
import anthropic

from app.providers.base import ProviderError
from app.schemas.response import LlmReport


class ClaudeProvider:
    """Claude via the official SDK. Credentials come from ANTHROPIC_API_KEY (or an `ant auth login` profile)."""

    name = "claude"

    def __init__(self, model: str, use_refusal_fallback: bool = True, client=None):
        self.model = model
        self.use_refusal_fallback = use_refusal_fallback
        # The SDK retries transient errors itself; keep it to one retry so our deadline holds.
        self.client = client or anthropic.AsyncAnthropic(max_retries=1)

    async def generate_report(self, system_prompt: str, user_prompt: str, timeout_s: float) -> LlmReport:
        extra = {}
        if self.use_refusal_fallback:
            # If the model declines, the API re-runs the request on a fallback model.
            extra = {"extra_headers": {"anthropic-beta": "server-side-fallback-2026-07-01"}, "extra_body": {"fallbacks": "default"}}
        try:
            response = await self.client.messages.parse(
                model=self.model,
                max_tokens=16000,
                system=system_prompt,
                messages=[{"role": "user", "content": user_prompt}],
                output_format=LlmReport,
                timeout=timeout_s,
                **extra,
            )
        except anthropic.APITimeoutError as e:
            raise ProviderError("LLM request timed out") from e
        except anthropic.RateLimitError as e:
            raise ProviderError("LLM rate limited") from e
        except anthropic.AuthenticationError as e:
            raise ProviderError("LLM credentials rejected") from e
        except anthropic.APIStatusError as e:
            raise ProviderError(f"LLM returned HTTP {e.status_code}") from e
        except anthropic.APIConnectionError as e:
            raise ProviderError("LLM unreachable") from e
        except Exception as e:  # the SDK could not parse the model output into LlmReport
            raise ProviderError("LLM output could not be parsed") from e

        if response.stop_reason == "refusal":
            raise ProviderError("LLM declined the request")
        if response.stop_reason == "max_tokens":
            raise ProviderError("LLM output was truncated")
        if response.parsed_output is None:
            raise ProviderError("LLM returned no structured output")
        return response.parsed_output
