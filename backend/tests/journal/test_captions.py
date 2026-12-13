from unittest.mock import Mock

import httpx
from pydantic import SecretStr

from app.journal import captions


def test_caption_request_and_provider_errors(client, trip, monkeypatch):
    path = f"/api/journal/trip/{trip['id']}/caption"
    data = {"place": "George Town", "details": "food, friends"}
    request = httpx.Request("POST", "https://api.deepseek.com/chat/completions")
    success = httpx.Response(200, request=request, json={"choices": [
        {"message": {"content": "A night in George Town."}, "finish_reason": "stop"}
    ]})
    provider = Mock(side_effect=[success, httpx.Response(402, request=request)])
    monkeypatch.setattr(captions.httpx, "post", provider)
    monkeypatch.setattr(captions.settings, "deepseek_api_key", None)
    assert client.post(path, json=data).status_code == 503
    assert client.post(path, json={**data, "place": " "}).status_code == 422
    assert client.post("/api/journal/trip/999999/caption", json=data).status_code == 404
    provider.assert_not_called()

    monkeypatch.setattr(captions.settings, "deepseek_api_key", SecretStr("test-key"))
    assert client.post(path, json=data).json() == {"caption": "A night in George Town."}
    payload = provider.call_args.kwargs["json"]
    assert payload["model"] == "deepseek-flash"
    assert payload["messages"][1]["content"] == "Location: George Town\nDetails: food, friends"
    assert client.post(path, json=data).status_code == 503
