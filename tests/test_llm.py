"""Provider error handling, with the Anthropic client and the Ollama HTTP API both mocked.
No test here sends a real request."""

import json
from types import SimpleNamespace

import anthropic
import httpx
import pytest
from pydantic import BaseModel

from learnassist.llm import (
    AnthropicProvider,
    OllamaProvider,
    ProviderOutputError,
    ProviderRegistry,
    ProviderUnavailable,
)


class Answer(BaseModel):
    text: str


def anthropic_client(result=None, error=None):
    def parse(**kwargs):
        anthropic_client.last_kwargs = kwargs
        if error:
            raise error
        return result

    return SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(parse=parse)))


def response(parsed, stop_reason="end_turn"):
    return SimpleNamespace(parsed_output=parsed, stop_reason=stop_reason,
                           usage=SimpleNamespace(input_tokens=10, output_tokens=5))


REQUEST = httpx.Request("POST", "https://api.anthropic.com/v1/messages")


def status_error(cls, code):
    return cls("boom", response=httpx.Response(code, request=REQUEST), body=None)


def test_anthropic_success_requests_structured_output_and_fallback():
    provider = AnthropicProvider("claude-opus-5-5", 30, client=anthropic_client(response(Answer(text="hi"))))
    assert provider.generate("sys", "prompt", Answer).text == "hi"
    sent = anthropic_client.last_kwargs
    assert sent["output_format"] is Answer and sent["system"] == "sys"
    assert sent["fallbacks"] == "default" and sent["betas"] == ["server-side-fallback-2026-07-01"]
    assert provider.last_usage.output_tokens == 5


def test_haiku_requests_omit_the_fallback_beta():
    provider = AnthropicProvider("claude-haiku-5-5", 30, client=anthropic_client(response(Answer(text="hi"))))
    provider.generate("sys", "prompt", Answer)
    assert "fallbacks" not in anthropic_client.last_kwargs


@pytest.mark.parametrize("error, message", [
    (status_error(anthropic.AuthenticationError, 401), "rejected the API key"),
    (status_error(anthropic.RateLimitError, 429), "rate limiting"),
    (status_error(anthropic.InternalServerError, 500), "returned an error \\(500\\)"),
    (anthropic.APIConnectionError(request=REQUEST), "Could not reach"),
])
def test_anthropic_failures_become_provider_unavailable(error, message):
    provider = AnthropicProvider("claude-opus-5-5", 30, client=anthropic_client(error=error))
    with pytest.raises(ProviderUnavailable, match=message):
        provider.generate("sys", "prompt", Answer)


@pytest.mark.parametrize("stop_reason, parsed, message", [
    ("refusal", None, "declined"),
    ("max_tokens", None, "incomplete"),
    ("end_turn", None, "incomplete"),
])
def test_anthropic_unusable_responses_become_output_errors(stop_reason, parsed, message):
    provider = AnthropicProvider("claude-opus-5-5", 30, client=anthropic_client(response(parsed, stop_reason)))
    with pytest.raises(ProviderOutputError, match=message):
        provider.generate("sys", "prompt", Answer)


def ollama(handler) -> OllamaProvider:
    return OllamaProvider("http://ollama.test", "llama3.2", 5, http=httpx.Client(transport=httpx.MockTransport(handler)))


def chat_reply(content: str) -> httpx.Response:
    return httpx.Response(200, json={"message": {"content": content}, "prompt_eval_count": 3, "eval_count": 2})


def test_ollama_sends_the_schema_and_validates_the_reply():
    def handler(request):
        body = json.loads(request.content)
        assert body["format"]["properties"]["text"]["type"] == "string"
        assert body["messages"][0] == {"role": "system", "content": "sys"}
        return chat_reply('{"text": "local answer"}')

    assert ollama(handler).generate("sys", "prompt", Answer).text == "local answer"


def test_ollama_retries_once_after_invalid_output():
    replies = iter(['{"wrong": 1}', '{"text": "fixed"}'])
    assert ollama(lambda request: chat_reply(next(replies))).generate("s", "p", Answer).text == "fixed"


def test_ollama_gives_up_after_two_invalid_outputs():
    with pytest.raises(ProviderOutputError):
        ollama(lambda request: chat_reply("not json")).generate("s", "p", Answer)


def test_ollama_missing_model_and_unreachable_server():
    with pytest.raises(ProviderUnavailable, match="ollama pull llama3.2"):
        ollama(lambda request: httpx.Response(404)).generate("s", "p", Answer)

    def refuse(request):
        raise httpx.ConnectError("refused", request=request)

    with pytest.raises(ProviderUnavailable, match="ollama serve"):
        ollama(refuse).generate("s", "p", Answer)
    assert ollama(refuse).is_reachable() is False


def test_registry_falls_back_to_extractive_when_nothing_is_configured(settings, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    registry = ProviderRegistry(settings)
    registry._ollama_checked_at = float("inf")  # skip the network probe
    status = {p["name"]: p for p in registry.status()}
    assert status["extractive"]["available"] and not status["anthropic"]["available"]
    assert registry.default_name() == "extractive"
    with pytest.raises(ProviderUnavailable, match="cannot generate study tools"):
        registry.get("extractive")
    with pytest.raises(ProviderUnavailable, match="Unknown provider"):
        registry.get("gpt-17")


def test_registry_uses_anthropic_when_a_key_is_set(settings, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")
    registry = ProviderRegistry(settings)
    provider = registry.get("anthropic")
    assert isinstance(provider, AnthropicProvider) and provider.model == settings.anthropic_model
