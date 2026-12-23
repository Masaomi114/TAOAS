"""Tests for the DeepSeek chat-completion adapter without network access."""

import json

import httpx
import pytest

from app.core import config
from app.integrations.base import ExternalServiceError
from app.integrations.deepseek import ChatMessage, DeepSeekProvider
from app.integrations.registry import get_language_provider
from tests.integrations.fake_services import RecordingHandler, client_for

SECRET = "deepseek-test-secret-do-not-log"


def make_provider(handler: RecordingHandler, *, api_key: str | None = SECRET) -> DeepSeekProvider:
    """Build a provider that records requests instead of using the network."""
    return DeepSeekProvider(api_key, http_client=client_for(handler))


def test_sends_chat_request_to_deepseek_and_returns_assistant_text() -> None:
    handler = RecordingHandler([
        httpx.Response(
            200,
            json={"model": "deepseek-flash", "choices": [{"message": {"content": "Hello"}}]},
        )
    ])
    provider = make_provider(handler)

    answer = provider.complete([
        ChatMessage(role="system", content="Reply in the user's language."),
        ChatMessage(role="user", content="你好"),
    ])

    request = handler.requests[0]
    assert answer == "Hello"
    assert request.url == "https://api.deepseek.com/chat/completions"
    assert request.headers["Authorization"] == f"Bearer {SECRET}"
    assert json.loads(request.content) == {
        "model": "deepseek-flash",
        "messages": [
            {"role": "system", "content": "Reply in the user's language."},
            {"role": "user", "content": "你好"},
        ],
        "temperature": 0.3,
        "reasoning_effort": "none",
        "max_tokens": 1200,
    }


def test_deepseek_timeout_applies_to_both_attempts() -> None:
    """Report the provider timeout and keep the shared single retry."""
    handler = RecordingHandler([httpx.ReadTimeout("slow"), httpx.ReadTimeout("slow")])
    with pytest.raises(ExternalServiceError, match="within 60 seconds.*tried 2 times"):
        make_provider(handler).complete([ChatMessage(role="user", content="Hello")])
    assert [request.extensions["timeout"]["read"] for request in handler.requests] == [60.0, 60.0]


def test_can_request_json_output() -> None:
    handler = RecordingHandler([
        httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"reply":"好的"}'}}]},
        )
    ])

    answer = make_provider(handler).complete(
        [ChatMessage(role="user", content="Extract the destination")],
        response_format="json_object",
    )

    assert answer == '{"reply":"好的"}'
    assert json.loads(handler.requests[0].content)["response_format"] == {
        "type": "json_object"
    }


def test_missing_key_fails_without_sending_request() -> None:
    handler = RecordingHandler([])

    with pytest.raises(ExternalServiceError, match="API key is not configured"):
        make_provider(handler, api_key=None).complete([
            ChatMessage(role="user", content="Hello")
        ])

    assert handler.requests == []


def test_invalid_response_shape_is_a_sanitized_error() -> None:
    handler = RecordingHandler([httpx.Response(200, json={"choices": []})])

    with pytest.raises(ExternalServiceError, match="unexpected response format"):
        make_provider(handler).complete([ChatMessage(role="user", content="Hello")])


def test_empty_response_is_rejected() -> None:
    handler = RecordingHandler([
        httpx.Response(200, json={"choices": [{"message": {"content": "  "}}]})
    ])

    with pytest.raises(ExternalServiceError, match="empty response"):
        make_provider(handler).complete([ChatMessage(role="user", content="Hello")])


def test_api_key_is_not_exposed_in_auth_errors_or_logs(caplog: pytest.LogCaptureFixture) -> None:
    handler = RecordingHandler([httpx.Response(401)])

    with caplog.at_level("DEBUG"):
        with pytest.raises(ExternalServiceError) as caught:
            make_provider(handler).complete([ChatMessage(role="user", content="Hello")])

    assert SECRET not in str(caught.value)
    assert SECRET not in caplog.text


def test_server_error_is_retried_once() -> None:
    handler = RecordingHandler([
        httpx.Response(503),
        httpx.Response(200, json={"choices": [{"message": {"content": "Recovered"}}]}),
    ])

    assert make_provider(handler).complete([
        ChatMessage(role="user", content="Hello")
    ]) == "Recovered"
    assert len(handler.requests) == 2


def test_rate_limit_is_reported_without_retry() -> None:
    handler = RecordingHandler([httpx.Response(429)])

    with pytest.raises(ExternalServiceError, match="rate limiting"):
        make_provider(handler).complete([ChatMessage(role="user", content="Hello")])
    assert len(handler.requests) == 1


def test_registry_reads_model_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        config,
        "settings",
        config.Settings(
            deepseek_api_key=SECRET,
            deepseek_model="team-model-alias",
            deepseek_base_url="https://gateway.example/v1/",
            deepseek_reasoning_effort="low",
        ),
    )

    provider = get_language_provider()

    assert provider.api_key == SECRET
    assert provider.model == "team-model-alias"
    assert provider.base_url == "https://gateway.example/v1"
    assert provider.reasoning_effort == "low"


def test_reasoning_effort_defaults_to_none_in_settings() -> None:
    assert config.Settings(_env_file=None).deepseek_reasoning_effort == "none"


def test_invalid_reasoning_effort_setting_is_rejected() -> None:
    with pytest.raises(ValueError):
        config.Settings(_env_file=None, deepseek_reasoning_effort="medium")


def test_configured_reasoning_effort_is_sent_when_caller_does_not_choose() -> None:
    handler = RecordingHandler([
        httpx.Response(200, json={"choices": [{"message": {"content": "OK"}}]})
    ])
    provider = DeepSeekProvider(SECRET, http_client=client_for(handler), reasoning_effort="low")

    provider.complete([ChatMessage(role="user", content="Hello")])

    assert json.loads(handler.requests[0].content)["reasoning_effort"] == "low"


def test_caller_reasoning_effort_overrides_configured_value() -> None:
    handler = RecordingHandler([
        httpx.Response(200, json={"choices": [{"message": {"content": "OK"}}]})
    ])
    provider = DeepSeekProvider(SECRET, http_client=client_for(handler), reasoning_effort="low")

    provider.complete([ChatMessage(role="user", content="Hello")], reasoning_effort="high")

    assert json.loads(handler.requests[0].content)["reasoning_effort"] == "high"
