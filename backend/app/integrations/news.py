"""News articles about a destination.

Only the interface and a mock provider exist so far.
TODO: add a real provider (for example NewsAPI, https://newsapi.org). It needs
an API key: read it from the api_key the registry passes in (saved on the Data
Sources page or NEWS_API_KEY in .env), never from code. Then set
implemented=True for it in catalog.py and build it in registry.py.
"""

from abc import ABC, abstractmethod
from datetime import date, datetime, time, timezone

from pydantic import BaseModel


class NewsArticle(BaseModel):
    """One news article."""

    title: str
    url: str
    source: str
    published_at: datetime


class NewsProvider(ABC):
    """What every news provider must offer."""

    @abstractmethod
    def search(self, location: str, from_date: date, to_date: date) -> list[NewsArticle]:
        """Return articles about `location` published between the two dates.

        An empty list means "no news found", not "no data": if the service
        fails, ExternalServiceError is raised instead.
        """


class MockNewsProvider(NewsProvider):
    """Two fixed, harmless articles about any location. No internet needed."""

    SOURCE = "Mock data"

    def search(self, location: str, from_date: date, to_date: date) -> list[NewsArticle]:
        """Return two example articles dated within the requested range."""
        place = location.strip() or "the destination"
        first_day = datetime.combine(from_date, time(9, 0), tzinfo=timezone.utc)
        last_day = datetime.combine(to_date, time(15, 30), tzinfo=timezone.utc)
        return [
            NewsArticle(
                title=f"Weekend night market returns to {place}",
                url="https://example.com/news/night-market",
                source=self.SOURCE,
                published_at=first_day,
            ),
            NewsArticle(
                title=f"Road repairs may slow traffic near {place}",
                url="https://example.com/news/road-repairs",
                source=self.SOURCE,
                published_at=last_day,
            ),
        ]
