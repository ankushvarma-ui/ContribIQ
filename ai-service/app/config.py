import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    service_token: str
    llm_provider: str          # "anthropic" or "none"
    model: str
    max_request_bytes: int
    inference_timeout_s: float
    max_concurrency: int
    use_refusal_fallback: bool


def load_settings() -> Settings:
    token = os.environ.get("SERVICE_TOKEN", "")
    if len(token) < 32:
        # Refuse to start without a strong shared secret: the endpoints are internal-only.
        raise RuntimeError("SERVICE_TOKEN must be set to at least 32 characters")
    return Settings(
        service_token=token,
        llm_provider=os.environ.get("LLM_PROVIDER", "none").lower(),
        model=os.environ.get("ANTHROPIC_MODEL", "claude-opus-5-5"),
        max_request_bytes=int(os.environ.get("MAX_REQUEST_BYTES", "120000")),
        inference_timeout_s=float(os.environ.get("INFERENCE_TIMEOUT_S", "50")),
        max_concurrency=int(os.environ.get("MAX_CONCURRENCY", "2")),
        use_refusal_fallback=os.environ.get("ANTHROPIC_REFUSAL_FALLBACK", "1") == "1",
    )
