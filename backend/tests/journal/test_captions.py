from unittest.mock import create_autospec

import pytest

from app.integrations import registry
from app.integrations.base import ExternalServiceError
from app.integrations.deepseek import ChatMessage, LanguageProvider


@pytest.fixture
def provider(monkeypatch):
    mock = create_autospec(LanguageProvider, instance=True)
    monkeypatch.setattr(registry, "get_language_provider", lambda: mock)
    return mock


def test_caption_request(client, trip, provider):
    path = f"/api/journal/trip/{trip['id']}/caption"
    data = {"place": "George Town", "details": "food, friends"}
    assert client.post(path, json={**data, "place": " "}).status_code == 422
    assert client.post("/api/journal/trip/999999/caption", json=data).status_code == 404
    provider.complete.assert_not_called()

    provider.complete.return_value = " A night in George Town.\n"
    assert client.post(path, json=data).json() == {"caption": "A night in George Town."}
    provider.complete.assert_called_once()
    messages, = provider.complete.call_args.args
    assert provider.complete.call_args.kwargs["max_tokens"] == 250
    assert len(messages) == 2
    assert messages[0].role == "system"
    assert messages[1] == ChatMessage(role="user", content="Location: George Town\nDetails: food, friends")


@pytest.mark.parametrize("error", ["API key is not configured", "rejected the request (HTTP 402)"])
def test_caption_provider_error(client, trip, provider, error):
    provider.complete.side_effect = ExternalServiceError("DeepSeek", error)
    response = client.post(
        f"/api/journal/trip/{trip['id']}/caption",
        json={"place": "George Town", "details": "food, friends"},
    )
    assert response.status_code == 503
    assert error not in response.text


def test_empty_caption_is_unavailable(client, trip, provider):
    provider.complete.return_value = "  "
    response = client.post(
        f"/api/journal/trip/{trip['id']}/caption",
        json={"place": "George Town", "details": "food, friends"},
    )
    assert response.status_code == 503


def test_regeneration_uses_original_details_without_previous_results(client, trip, provider):
    """Repeated requests can return fresh wording for the same trip details."""
    path = f"/api/journal/trip/{trip['id']}/caption"
    data = {"place": "Penang Hill", "details": "morning walk"}
    provider.complete.side_effect = ["First caption", "Another caption"]
    assert client.post(path, json=data).json() == {"caption": "First caption"}
    assert client.post(path, json=data).json() == {"caption": "Another caption"}
    first, second = provider.complete.call_args_list
    assert first == second
    assert second.args[0][-1].content == "Location: Penang Hill\nDetails: morning walk"
    assert second.kwargs["temperature"] == 0.8
