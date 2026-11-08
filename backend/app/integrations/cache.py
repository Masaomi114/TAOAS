"""A small in-memory cache with a time limit (TTL = "time to live").

Weather for the same place and dates does not change every second, so we keep
an answer for 30 minutes instead of asking the outside service again.

The cache lives in the memory of one backend process. It is emptied when the
backend restarts, and the Data Sources page clears a service's entries
whenever its provider or API key changes.

The clock is a parameter, so tests can move time forward without waiting.
"""

import copy
import time
from collections.abc import Callable
from typing import Any

DEFAULT_TTL_SECONDS = 30 * 60


def make_cache_key(service: str, provider: str, params: dict[str, Any]) -> tuple[Any, ...]:
    """Build a key from the service, the provider and the request parameters.

    The parameters are sorted, so {"a": 1, "b": 2} and {"b": 2, "a": 1} give
    the same key. Values are turned into text (dates become "2026-12-01").
    """
    sorted_params = tuple(sorted((name, str(value)) for name, value in params.items()))
    return (service, provider, sorted_params)


class TTLCache:
    """Remember values for `ttl_seconds`, then forget them."""

    def __init__(
        self,
        ttl_seconds: float = DEFAULT_TTL_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self.clock = clock
        # key -> (time when it expires, value)
        self._entries: dict[tuple[Any, ...], tuple[float, Any]] = {}

    def get(self, service: str, provider: str, params: dict[str, Any]) -> Any | None:
        """Return a copy of the saved value, or None if missing or expired."""
        key = make_cache_key(service, provider, params)
        entry = self._entries.get(key)
        if entry is None:
            return None
        expires_at, value = entry
        if self.clock() >= expires_at:
            del self._entries[key]
            return None
        # A copy, so a caller changing the result cannot change the cache.
        return copy.deepcopy(value)

    def set(self, service: str, provider: str, params: dict[str, Any], value: Any) -> None:
        """Save a copy of `value` until the time limit runs out."""
        key = make_cache_key(service, provider, params)
        self._entries[key] = (self.clock() + self.ttl_seconds, copy.deepcopy(value))

    def clear_service(self, service: str) -> None:
        """Forget everything saved for one service, e.g. "weather"."""
        for key in list(self._entries):
            if key[0] == service:
                del self._entries[key]

    def clear(self) -> None:
        """Forget everything."""
        self._entries.clear()

    def __len__(self) -> int:
        """Number of saved entries (expired ones may still be counted)."""
        return len(self._entries)


# The cache shared by all providers in this backend process.
shared_cache = TTLCache()
