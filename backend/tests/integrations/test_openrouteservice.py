"""Tests for the openrouteservice route provider (no real network requests)."""

import httpx
import pytest

from app.integrations.base import ExternalServiceError
from app.integrations.cache import TTLCache
from app.integrations.registry import build_route_provider
from app.integrations.routes import MockRouteProvider, OpenRouteServiceProvider
from tests.integrations.fake_services import FIXED_NOW, RecordingHandler, client_for, fixed_now


def directions_body(distance_m: float, duration_s: float) -> dict:
    """A trimmed openrouteservice GeoJSON directions answer."""
    return {
        "type": "FeatureCollection",
        "features": [
            {"properties": {"summary": {"distance": distance_m, "duration": duration_s}}}
        ],
    }


def provider(handler: RecordingHandler, cache: TTLCache | None = None) -> OpenRouteServiceProvider:
    """A provider answered by the handler instead of the internet."""
    return OpenRouteServiceProvider(
        api_key="test-key", http_client=client_for(handler), cache=cache, now=fixed_now
    )


def test_route_is_read_from_the_summary() -> None:
    """Metres become km and seconds become minutes; lng,lat order is used."""
    handler = RecordingHandler([httpx.Response(200, json=directions_body(18300.0, 1530.0))])
    route = provider(handler).get_route(5.4141, 100.3288, 5.2971, 100.2770, "driving")
    assert route.route_status == "available"
    assert route.distance_km == 18.3
    assert route.duration_min == 25.5
    assert route.source == "openrouteservice"
    assert route.retrieved_at == FIXED_NOW
    request = handler.requests[0]
    assert request.url.host == "api.heigit.org"
    assert request.url.path == "/openrouteservice/v2/directions/driving-car"
    assert request.url.params["start"] == "100.328800,5.414100"
    assert request.url.params["api_key"] == "test-key"


def test_transit_is_unavailable_without_a_request() -> None:
    """openrouteservice has no public transport."""
    handler = RecordingHandler([])
    route = provider(handler).get_route(5.4, 100.3, 5.3, 100.2, "transit")
    assert route.route_status == "unavailable"
    assert route.duration_min is None
    assert handler.requests == []


def test_answers_are_cached_without_the_key() -> None:
    """The second identical question is answered from the cache."""
    handler = RecordingHandler([httpx.Response(200, json=directions_body(1000.0, 120.0))])
    cache = TTLCache()
    first = provider(handler, cache).get_route(5.4, 100.3, 5.3, 100.2, "walking")
    second = provider(handler, cache).get_route(5.4, 100.3, 5.3, 100.2, "walking")
    assert first == second
    assert len(handler.requests) == 1
    assert "test-key" not in repr(cache._entries)


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(403, json={"error": "Access to this API has been disallowed"}),
        httpx.Response(200, json={"unexpected": True}),
        httpx.Response(200, text="not json"),
    ],
)
def test_bad_answers_raise_readable_errors_without_the_key(answer: httpx.Response) -> None:
    """Rejections and odd data become ExternalServiceError, never leaking the key."""
    with pytest.raises(ExternalServiceError) as error:
        provider(RecordingHandler([answer])).get_route(5.4, 100.3, 5.3, 100.2, "driving")
    assert "test-key" not in str(error.value)


def test_empty_feature_list_is_unavailable() -> None:
    """No route found is "unavailable", not zero minutes."""
    handler = RecordingHandler([httpx.Response(200, json={"features": []})])
    route = provider(handler).get_route(5.4, 100.3, 5.3, 100.2, "cycling")
    assert route.route_status == "unavailable"


def test_registry_builds_openrouteservice_only_with_a_key() -> None:
    """Without a key the registry falls back to the mock provider."""
    assert isinstance(build_route_provider("openrouteservice", "key"), OpenRouteServiceProvider)
    assert isinstance(build_route_provider("openrouteservice", None), MockRouteProvider)
    assert isinstance(build_route_provider("mock", None), MockRouteProvider)
