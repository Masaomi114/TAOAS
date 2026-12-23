"""The one helper every provider uses to call an outside HTTP API.

Rules this file enforces, so providers do not have to remember them:

- Requests default to a 10-second timeout and use the User-Agent
  "TAOAS/0.1 (university project)".
- A network error or a 5xx answer is retried once, after waiting 0.5 seconds.
- Every problem becomes an ExternalServiceError with a readable message.
  Raw httpx exceptions never reach module code.
- API keys and full URLs (which may contain keys) are never logged and never
  put in error messages. Only the host and path are logged.

We use the synchronous httpx.Client on purpose: it is easier to read than
async code, and FastAPI runs normal "def" endpoints in a thread pool.
"""

import json
import logging
import time
from typing import Any

import httpx

logger = logging.getLogger(__name__)

USER_AGENT = "TAOAS/0.1 (university project)"
TIMEOUT_SECONDS = 10.0
# 1 first try + 1 retry.
MAX_ATTEMPTS = 2
# How long to wait before the retry, so a short hiccup can pass.
RETRY_DELAY_SECONDS = 0.5


class ExternalServiceError(Exception):
    """An outside service could not give us an answer.

    `service` is the outside service's name, e.g. "Open-Meteo".
    `message` explains the problem in plain words and never contains a key.
    Modules should catch this error and report the data as "unavailable".
    """

    def __init__(self, service: str, message: str) -> None:
        super().__init__(f"{service}: {message}")
        self.service = service
        self.message = message


def make_client() -> httpx.Client:
    """Create a new HTTP client.

    Tests replace this function so that no test ever reaches the internet.
    """
    return httpx.Client(timeout=TIMEOUT_SECONDS, headers={"User-Agent": USER_AGENT})


def pause(seconds: float) -> None:
    """Wait before retrying.

    Tests replace this function (tests/conftest.py) so they never really wait.
    """
    time.sleep(seconds)


def safe_url(url: httpx.URL | str) -> str:
    """Return the URL without its query string, so keys never end up in logs."""
    return str(httpx.URL(str(url)).copy_with(query=None))


def get_json(
    service: str,
    url: str,
    params: dict[str, Any],
    client: httpx.Client | None = None,
) -> Any:
    """Send a GET request and return the decoded JSON body.

    `service` is the outside service's name, used in error messages.
    `client` lets tests pass an httpx.Client with a MockTransport; normally
    leave it out and a new client is created and closed for this request.

    Raises ExternalServiceError for every kind of failure.
    """
    if client is not None:
        return _get_json_with_retry(service, url, params, client)
    with make_client() as own_client:
        return _get_json_with_retry(service, url, params, own_client)


def post_json(
    service: str,
    url: str,
    body: dict[str, Any],
    headers: dict[str, str] | None = None,
    client: httpx.Client | None = None,
    *,
    timeout_seconds: float = TIMEOUT_SECONDS,
) -> Any:
    """Send a JSON POST with the same timeout on each attempt.

    Sensitive headers such as Authorization are never logged or included in
    errors. A client argument lets tests use MockTransport without the network.
    """
    if client is not None:
        return _post_json_with_retry(service, url, body, headers or {}, client, timeout_seconds)
    with make_client() as own_client:
        return _post_json_with_retry(service, url, body, headers or {}, own_client, timeout_seconds)


def _get_json_with_retry(
    service: str, url: str, params: dict[str, Any], client: httpx.Client
) -> Any:
    """Do the request, retrying once after a network error or a 5xx answer."""
    error_message = "could not be reached"
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if attempt > 1:
            pause(RETRY_DELAY_SECONDS)
        try:
            response = client.get(
                url,
                params=params,
                headers={"User-Agent": USER_AGENT},
                timeout=TIMEOUT_SECONDS,
            )
        except httpx.TimeoutException:
            error_message = f"did not answer within {TIMEOUT_SECONDS:.0f} seconds"
            logger.warning("%s timed out (attempt %d): %s", service, attempt, safe_url(url))
            continue
        except httpx.TransportError:
            # Do not log the exception text: it may contain the full URL.
            error_message = "could not be reached (network error)"
            logger.warning("%s network error (attempt %d): %s", service, attempt, safe_url(url))
            continue
        except httpx.HTTPError:
            # Any other httpx problem, e.g. an invalid URL. Retrying will not help.
            raise ExternalServiceError(service, "the request could not be sent")

        if response.status_code >= 500:
            error_message = f"had a server problem (HTTP {response.status_code})"
            logger.warning(
                "%s answered HTTP %d (attempt %d): %s",
                service,
                response.status_code,
                attempt,
                safe_url(url),
            )
            continue

        return _decode_response(service, url, response)

    raise ExternalServiceError(service, f"{error_message}; tried {MAX_ATTEMPTS} times")


def _post_json_with_retry(
    service: str,
    url: str,
    body: dict[str, Any],
    headers: dict[str, str],
    client: httpx.Client,
    timeout_seconds: float,
) -> Any:
    """Send a POST, retrying once after a network error or a 5xx answer."""
    error_message = "could not be reached"
    request_headers = {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        **headers,
    }
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if attempt > 1:
            pause(RETRY_DELAY_SECONDS)
        try:
            response = client.post(
                url,
                json=body,
                headers=request_headers,
                timeout=timeout_seconds,
            )
        except httpx.TimeoutException:
            error_message = f"did not answer within {timeout_seconds:.0f} seconds"
            logger.warning("%s timed out (attempt %d): %s", service, attempt, safe_url(url))
            continue
        except httpx.TransportError:
            error_message = "could not be reached (network error)"
            logger.warning("%s network error (attempt %d): %s", service, attempt, safe_url(url))
            continue
        except httpx.HTTPError:
            raise ExternalServiceError(service, "the request could not be sent")

        if response.status_code >= 500:
            error_message = f"had a server problem (HTTP {response.status_code})"
            logger.warning(
                "%s answered HTTP %d (attempt %d): %s",
                service,
                response.status_code,
                attempt,
                safe_url(url),
            )
            continue

        return _decode_response(service, url, response)

    raise ExternalServiceError(service, f"{error_message}; tried {MAX_ATTEMPTS} times")


def _decode_response(service: str, url: str, response: httpx.Response) -> Any:
    """Turn a non-5xx response into JSON, or raise a readable error."""
    if response.status_code in (401, 403):
        raise ExternalServiceError(
            service, f"rejected the request (HTTP {response.status_code}); check the API key"
        )
    if response.status_code == 429:
        raise ExternalServiceError(service, "is rate limiting us (HTTP 429); try again later")
    if response.status_code >= 400:
        logger.warning("%s answered HTTP %d: %s", service, response.status_code, safe_url(url))
        raise ExternalServiceError(
            service, f"rejected the request (HTTP {response.status_code})"
        )
    try:
        return response.json()
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise ExternalServiceError(service, "sent data that is not valid JSON")
