"""Local Ollama model over HTTP (HTTPX). Config only allows a loopback URL, so no inference leaves the machine."""
import httpx
from pydantic import ValidationError

from app.providers.base import ProviderError
from app.schemas.response import LlmReport


class OllamaProvider:
    name = "ollama"

    def __init__(self, base_url: str, model: str, digest: str | None = None, transport: httpx.AsyncBaseTransport | None = None):
        self.model = model
        self.digest = digest
        self.client = httpx.AsyncClient(base_url=base_url, transport=transport, trust_env=False)  # ignore proxy env vars

    async def check(self) -> None:
        """Ready only when the pinned model (and digest, if configured) is installed locally."""
        try:
            r = await self.client.get("/api/tags", timeout=5)
            r.raise_for_status()
            models = {m.get("name"): m.get("digest") for m in r.json().get("models", [])}
        except (httpx.HTTPError, ValueError) as e:
            raise ProviderError("Ollama unreachable") from e
        if self.model not in models:
            raise ProviderError("pinned Ollama model is not installed")
        if self.digest and models[self.model] != self.digest:
            raise ProviderError("installed Ollama model digest does not match the pinned digest")

    async def generate_report(self, system_prompt: str, user_prompt: str, timeout_s: float) -> LlmReport:
        body = {
            "model": self.model,
            "stream": False,
            "format": LlmReport.model_json_schema(),  # Ollama structured output: answer must match this JSON schema
            "options": {"temperature": 0},
            "messages": [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
        }
        try:
            r = await self.client.post("/api/chat", json=body, timeout=timeout_s)
            r.raise_for_status()
            data = r.json()
        except httpx.TimeoutException as e:
            raise ProviderError("AI request timed out") from e
        except httpx.HTTPStatusError as e:
            raise ProviderError(f"Ollama returned HTTP {e.response.status_code}") from e
        except (httpx.HTTPError, ValueError) as e:
            raise ProviderError("Ollama unreachable or returned non-JSON") from e
        if data.get("done_reason") == "length":
            raise ProviderError("AI output was truncated")
        try:
            return LlmReport.model_validate_json(data.get("message", {}).get("content", ""))
        except ValidationError as e:
            raise ProviderError("AI output could not be parsed") from e
