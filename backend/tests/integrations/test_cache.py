"""Tests for the in-memory TTL cache, using a fake clock."""

from app.integrations.cache import DEFAULT_TTL_SECONDS, TTLCache


class FakeClock:
    """A clock that only moves when the test says so."""

    def __init__(self) -> None:
        self.seconds = 1000.0

    def __call__(self) -> float:
        return self.seconds


def test_default_time_limit_is_30_minutes() -> None:
    """The default TTL is 30 minutes."""
    assert DEFAULT_TTL_SECONDS == 1800
    assert TTLCache().ttl_seconds == 1800


def test_value_is_kept_until_it_expires() -> None:
    """A value is returned before the time limit and forgotten after it."""
    clock = FakeClock()
    cache = TTLCache(ttl_seconds=60, clock=clock)
    cache.set("weather", "open-meteo", {"lat": 1.0}, ["sunny"])

    clock.seconds += 59
    assert cache.get("weather", "open-meteo", {"lat": 1.0}) == ["sunny"]

    clock.seconds += 1
    assert cache.get("weather", "open-meteo", {"lat": 1.0}) is None
    assert len(cache) == 0


def test_key_uses_service_provider_and_params() -> None:
    """Different services, providers or parameters never share an entry."""
    cache = TTLCache(clock=FakeClock())
    cache.set("weather", "open-meteo", {"lat": 1.0, "lng": 2.0}, "A")

    # Parameter order does not matter.
    assert cache.get("weather", "open-meteo", {"lng": 2.0, "lat": 1.0}) == "A"
    assert cache.get("weather", "mock", {"lat": 1.0, "lng": 2.0}) is None
    assert cache.get("geocoding", "open-meteo", {"lat": 1.0, "lng": 2.0}) is None
    assert cache.get("weather", "open-meteo", {"lat": 1.5, "lng": 2.0}) is None


def test_clear_service_only_clears_that_service() -> None:
    """Changing the weather setting keeps geocoding results."""
    cache = TTLCache(clock=FakeClock())
    cache.set("weather", "open-meteo", {"a": 1}, "weather data")
    cache.set("weather", "mock", {"a": 1}, "mock weather")
    cache.set("geocoding", "open-meteo", {"a": 1}, "place")

    cache.clear_service("weather")

    assert cache.get("weather", "open-meteo", {"a": 1}) is None
    assert cache.get("weather", "mock", {"a": 1}) is None
    assert cache.get("geocoding", "open-meteo", {"a": 1}) == "place"

    cache.clear()
    assert len(cache) == 0


def test_cached_values_are_copies() -> None:
    """Changing a returned value does not change the cache."""
    cache = TTLCache(clock=FakeClock())
    cache.set("news", "mock", {}, [{"title": "A"}])

    first = cache.get("news", "mock", {})
    first[0]["title"] = "changed"

    assert cache.get("news", "mock", {}) == [{"title": "A"}]
