import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, load_settings
from app.main import build_provider, create_app
from app.providers.base import ProviderError
from app.providers.ollama_provider import OllamaProvider
from tests.test_ai_service import AUTH, REQ, TOKEN, FakeProvider, good_report

DIGEST = "sha256:abc"


def ollama(handler):
    return OllamaProvider("http://127.0.0.1:11434", "qwen2.5-coder:7b", DIGEST, transport=httpx.MockTransport(handler))


def run(coro):
    return asyncio.run(coro)


def chat(content, done_reason="stop", status=200):
    return lambda req: httpx.Response(status, json={"message": {"content": content}, "done_reason": done_reason})


def test_ollama_returns_report_and_sends_schema_bound_local_request():
    seen = {}

    def handler(req):
        seen["url"], seen["body"] = str(req.url), json.loads(req.content)
        return chat(json.dumps(good_report()))(req)
    report = run(ollama(handler).generate_report("sys", "user", 5))
    assert report.summary.startswith("Router crashes")
    assert seen["url"] == "http://127.0.0.1:11434/api/chat"
    assert seen["body"]["model"] == "qwen2.5-coder:7b" and seen["body"]["stream"] is False
    assert seen["body"]["format"]["type"] == "object"  # JSON schema, not free text
    assert "tools" not in seen["body"]


@pytest.mark.parametrize("handler", [
    chat("not json"),
    chat(json.dumps(good_report()), done_reason="length"),
    chat("", status=500),
    lambda req: (_ for _ in ()).throw(httpx.ConnectError("down")),
])
def test_ollama_failures_become_provider_errors(handler):
    with pytest.raises(ProviderError):
        run(ollama(handler).generate_report("sys", "user", 5))


def test_ollama_readiness_checks_pinned_model_and_digest():
    tags = lambda models: ollama(lambda req: httpx.Response(200, json={"models": models}))
    run(tags([{"name": "qwen2.5-coder:7b", "digest": DIGEST}]).check())
    for models in ([], [{"name": "qwen2.5-coder:7b", "digest": "sha256:other"}]):
        with pytest.raises(ProviderError):
            run(tags(models).check())


def test_ready_endpoint_reports_ollama_problems():
    p = ollama(lambda req: httpx.Response(200, json={"models": []}))
    c = TestClient(create_app(Settings(service_token=TOKEN), provider=p))
    r = c.get("/ready")
    assert r.status_code == 503 and "not installed" in r.json()["reason"]


@pytest.mark.parametrize("env,message", [
    ({"AI_PROVIDER": "gpt"}, "AI_PROVIDER must be one of"),
    ({"AI_PROVIDER": "claude"}, "CLAUDE_APPROVED=1"),
    ({"AI_PROVIDER": "ollama", "OLLAMA_MODEL": "m", "OLLAMA_URL": "http://10.0.0.5:11434"}, "this machine"),
    ({"AI_PROVIDER": "ollama", "OLLAMA_URL": "http://127.0.0.1:11434"}, "pinned OLLAMA_MODEL"),
])
def test_config_refuses_unsafe_provider_settings(monkeypatch, env, message):
    monkeypatch.setenv("SERVICE_TOKEN", TOKEN)
    for k in ("AI_PROVIDER", "CLAUDE_APPROVED", "OLLAMA_MODEL", "OLLAMA_URL"):
        monkeypatch.setenv(k, env.get(k, "")) if k in env else monkeypatch.delenv(k, raising=False)
    with pytest.raises(RuntimeError, match=message):
        load_settings()


def test_default_is_none_and_never_falls_back(monkeypatch):
    monkeypatch.setenv("SERVICE_TOKEN", TOKEN)
    for k in ("AI_PROVIDER", "CLAUDE_APPROVED"):
        monkeypatch.delenv(k, raising=False)
    s = load_settings()
    assert s.ai_provider == "none" and build_provider(s) is None
    # A failing local provider yields 503, not a call to another provider.
    c = TestClient(create_app(Settings(service_token=TOKEN, ai_provider="ollama"), provider=FakeProvider(error=ProviderError("down"))))
    assert c.post("/internal/v1/analyze", json=REQ, headers=AUTH).status_code == 503


def test_daily_limit_stops_provider_calls():
    provider = FakeProvider(good_report())
    c = TestClient(create_app(Settings(service_token=TOKEN, daily_limit=2), provider=provider))
    codes = [c.post("/internal/v1/analyze", json=REQ, headers=AUTH).status_code for _ in range(3)]
    assert codes == [200, 200, 503]
    assert len(provider.prompts) == 2
