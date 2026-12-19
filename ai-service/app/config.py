import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

PROVIDERS = ("none", "ollama", "claude")
LOOPBACK = {"127.0.0.1", "localhost", "::1"}


@dataclass(frozen=True)
class Settings:
    service_token: str
    ai_provider: str = "none"          # none | ollama | claude. Never switches by itself.
    claude_model: str = "claude-opus-5-5"
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_model: str = ""
    ollama_model_digest: str = ""
    max_request_bytes: int = 120_000
    inference_timeout_s: float = 50
    max_concurrency: int = 2
    daily_limit: int = 50
    use_refusal_fallback: bool = True


def load_env_file(path: Path) -> None:
    """Copy KEY=value lines from a .env file into os.environ.
    Variables already set in the shell win; empty values (KEY=) are skipped, so they count as "not set"."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        if value:
            os.environ.setdefault(key.strip(), value)


def load_settings() -> Settings:
    load_env_file(Path(__file__).resolve().parent.parent / ".env")  # ai-service/.env
    env = os.environ.get
    token = env("SERVICE_TOKEN", "")
    if len(token) < 32:
        # Refuse to start without a strong shared secret: the endpoints are internal-only.
        raise RuntimeError("SERVICE_TOKEN must be set to at least 32 characters")
    provider = env("AI_PROVIDER", "none").lower()
    if provider not in PROVIDERS:
        raise RuntimeError(f"AI_PROVIDER must be one of {', '.join(PROVIDERS)}")
    if provider == "claude" and env("CLAUDE_APPROVED") != "1":
        # Cloud processing of evidence needs an explicit administrator decision.
        raise RuntimeError("AI_PROVIDER=claude needs CLAUDE_APPROVED=1 (administrator approval)")
    ollama_url = env("OLLAMA_URL", "http://127.0.0.1:11434")
    if provider == "ollama":
        if urlparse(ollama_url).hostname not in LOOPBACK:
            raise RuntimeError("OLLAMA_URL must point to this machine (127.0.0.1, localhost or ::1)")
        if not env("OLLAMA_MODEL"):
            raise RuntimeError("AI_PROVIDER=ollama needs a pinned OLLAMA_MODEL")
    return Settings(
        service_token=token,
        ai_provider=provider,
        claude_model=env("CLAUDE_MODEL", "claude-opus-5-5"),
        ollama_url=ollama_url,
        ollama_model=env("OLLAMA_MODEL", ""),
        ollama_model_digest=env("OLLAMA_MODEL_DIGEST", ""),
        max_request_bytes=int(env("MAX_REQUEST_BYTES", "120000")),
        inference_timeout_s=float(env("INFERENCE_TIMEOUT_S", "50")),
        max_concurrency=int(env("MAX_CONCURRENCY", "2")),
        daily_limit=int(env("AI_DAILY_LIMIT", "50")),
        use_refusal_fallback=env("CLAUDE_REFUSAL_FALLBACK", "1") == "1",
    )
