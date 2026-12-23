"""Tests for the shared HTTP helper in app/integrations/base.py."""

import logging

import httpx
import pytest

from app.integrations import base
from app.integrations.base import ExternalServiceError, get_json
from tests.integrations.fake_services import RecordingHandler, client_for

URL = "https://api.example.com/v1/data"
SECRET = "super-secret-key-1234"


def test_returns_json_and_sends_user_agent() -> None:
    """A normal answer is decoded; the User-Agent identifies the project."""
    handler = RecordingHandler([httpx.Response(200, json={"hello": "world"})])

    data = get_json("Example", URL, {"q": "Penang"}, client=client_for(handler))

    assert data == {"hello": "world"}
    assert handler.requests[0].headers["User-Agent"] == "TAOAS/0.1 (university project)"
    assert handler.requests[0].url.params["q"] == "Penang"
    assert handler.requests[0].extensions["timeout"]["read"] == 10.0


def test_post_defaults_to_ten_seconds() -> None:
    """POST providers must explicitly opt in to a longer timeout."""
    handler = RecordingHandler([httpx.Response(200, json={})])
    base.post_json("Example", URL, {}, client=client_for(handler))
    assert handler.requests[0].extensions["timeout"]["read"] == 10.0


def test_server_error_is_retried_once_then_succeeds() -> None:
    """A 500 answer is retried, and the second answer is used."""
    handler = RecordingHandler([httpx.Response(500), httpx.Response(200, json={"ok": True})])

    assert get_json("Example", URL, {}, client=client_for(handler)) == {"ok": True}
    assert len(handler.requests) == 2


def test_waits_half_a_second_before_the_retry_only(monkeypatch: pytest.MonkeyPatch) -> None:
    """One 0.5 s pause before the retry; none after success or the last try."""
    pauses: list[float] = []
    monkeypatch.setattr(base, "pause", pauses.append)

    get_json("Example", URL, {}, client=client_for(RecordingHandler([httpx.Response(200, json={})])))
    assert pauses == []

    handler = RecordingHandler([httpx.Response(500), httpx.Response(200, json={})])
    get_json("Example", URL, {}, client=client_for(handler))
    assert pauses == [0.5]

    pauses.clear()
    handler = RecordingHandler([httpx.ConnectError("down"), httpx.ConnectError("down")])
    with pytest.raises(ExternalServiceError):
        get_json("Example", URL, {}, client=client_for(handler))
    assert pauses == [base.RETRY_DELAY_SECONDS] == [0.5]


def test_two_server_errors_raise_external_service_error() -> None:
    """After the one retry, a readable error is raised."""
    handler = RecordingHandler([httpx.Response(503), httpx.Response(502)])

    with pytest.raises(ExternalServiceError) as caught:
        get_json("Example", URL, {}, client=client_for(handler))

    assert caught.value.service == "Example"
    assert "server problem (HTTP 502)" in caught.value.message
    assert len(handler.requests) == 2


def test_timeout_is_retried_and_becomes_external_service_error() -> None:
    """Raw httpx timeouts never reach module code."""
    handler = RecordingHandler(
        [httpx.ReadTimeout("slow"), httpx.ConnectTimeout("slow")]
    )

    with pytest.raises(ExternalServiceError, match="did not answer within 10 seconds"):
        get_json("Example", URL, {}, client=client_for(handler))
    assert len(handler.requests) == 2


def test_network_error_then_success() -> None:
    """A dropped connection is retried once."""
    handler = RecordingHandler(
        [httpx.ConnectError("refused"), httpx.Response(200, json=[1, 2])]
    )

    assert get_json("Example", URL, {}, client=client_for(handler)) == [1, 2]


def test_client_error_is_not_retried() -> None:
    """A 4xx answer will not change on retry, so it fails at once."""
    handler = RecordingHandler([httpx.Response(400, json={"reason": "bad date"})])

    with pytest.raises(ExternalServiceError, match="rejected the request \\(HTTP 400\\)"):
        get_json("Example", URL, {}, client=client_for(handler))
    assert len(handler.requests) == 1


def test_rejected_key_message() -> None:
    """401 and 403 point at the API key."""
    handler = RecordingHandler([httpx.Response(401)])

    with pytest.raises(ExternalServiceError, match="check the API key"):
        get_json("Example", URL, {"apikey": SECRET}, client=client_for(handler))


def test_malformed_json() -> None:
    """A body that is not JSON gives a readable error."""
    handler = RecordingHandler([httpx.Response(200, text="<html>oops</html>")])

    with pytest.raises(ExternalServiceError, match="not valid JSON"):
        get_json("Example", URL, {}, client=client_for(handler))


def test_keys_never_appear_in_errors_or_logs(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Neither the error message nor the log contains the key or the query string."""
    # Alembic tests switch existing loggers off (logging.config.fileConfig); switch it on.
    monkeypatch.setattr(base.logger, "disabled", False)
    handler = RecordingHandler([httpx.ConnectError(f"{URL}?apikey={SECRET}")] * 2)

    with caplog.at_level(logging.DEBUG):
        with pytest.raises(ExternalServiceError) as caught:
            get_json("Example", URL, {"apikey": SECRET}, client=client_for(handler))

    assert SECRET not in str(caught.value)
    assert SECRET not in caplog.text
    assert "apikey" not in caplog.text
    assert URL in caplog.text


def test_default_client_is_created_and_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    """Without a client argument, get_json uses make_client()."""
    handler = RecordingHandler([httpx.Response(200, json={"a": 1})])
    created = []

    def fake_make_client() -> httpx.Client:
        client = client_for(handler)
        created.append(client)
        return client

    monkeypatch.setattr(base, "make_client", fake_make_client)

    assert get_json("Example", URL, {}) == {"a": 1}
    assert len(created) == 1
    assert created[0].is_closed


def test_safe_url_drops_the_query() -> None:
    """safe_url keeps the host and path only."""
    assert base.safe_url(f"{URL}?apikey={SECRET}&q=1") == URL
