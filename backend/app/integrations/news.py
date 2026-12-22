"""News and official travel advisories from configured public providers."""

from abc import ABC, abstractmethod
from datetime import date, datetime, time, timezone
from urllib.parse import urlparse

import httpx

from pydantic import BaseModel

from app.integrations.base import ExternalServiceError, get_json
from app.integrations.cache import TTLCache


class NewsArticle(BaseModel):
    """One news article."""

    title: str
    url: str
    source: str
    published_at: datetime | None
    advisory_level: int | None = None
    advisory_label: str | None = None
    regional_warning: bool = False


class NewsProvider(ABC):
    """What every news provider must offer."""

    @abstractmethod
    def search(self, location: str, from_date: date, to_date: date) -> list[NewsArticle]:
        """Return relevant news or current advisories about `location`.

        News providers use the requested date range; current advisory providers
        may return the latest guidance regardless of the trip dates. An empty
        list means no matching item was found, not that a destination is safe.
        If the service fails, ExternalServiceError is raised instead.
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


class GdeltNewsProvider(NewsProvider):
    """Search recent international reporting with the free GDELT DOC API.

    GDELT requires no API key. Its results are news coverage, not official
    government travel advisories and must not be interpreted as proof of safety.
    """

    SOURCE = "GDELT DOC API"
    PROVIDER_ID = "gdelt"
    URL = "https://api.gdeltproject.org/api/v2/doc/doc"
    KEYWORDS = (
        "conflict OR war OR attack OR terrorism OR protest OR unrest OR "
        "security OR safety OR travel advisory OR diplomatic relations"
    )

    def __init__(
        self,
        http_client: httpx.Client | None = None,
        cache: TTLCache | None = None,
    ) -> None:
        self.http_client = http_client
        self.cache = cache

    def search(self, location: str, from_date: date, to_date: date) -> list[NewsArticle]:
        """Return the most recent matching articles in an inclusive date range."""
        clean_location = location.strip()
        if not clean_location:
            return []
        if to_date < from_date:
            raise ValueError("to_date must not be before from_date")

        cache_params = {"location": clean_location.casefold(), "from": from_date, "to": to_date}
        if self.cache is not None:
            cached = self.cache.get("news", self.PROVIDER_ID, cache_params)
            if cached is not None:
                return cached

        query = f'"{clean_location}" ({self.KEYWORDS})'
        data = get_json(
            self.SOURCE,
            self.URL,
            {
                "query": query,
                "mode": "ArtList",
                "format": "json",
                "maxrecords": 20,
                "startdatetime": f"{from_date:%Y%m%d}000000",
                "enddatetime": f"{to_date:%Y%m%d}235959",
                "sort": "DateDesc",
            },
            client=self.http_client,
        )
        articles = self._parse_articles(data)
        if self.cache is not None:
            self.cache.set("news", self.PROVIDER_ID, cache_params, articles)
        return articles

    def _parse_articles(self, data: object) -> list[NewsArticle]:
        """Validate GDELT's article list and retain title, source and date."""
        if not isinstance(data, dict) or not isinstance(data.get("articles", []), list):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")

        articles: list[NewsArticle] = []
        for item in data.get("articles", []):
            try:
                url = str(item["url"])
                title = str(item["title"]).strip()
                published = datetime.strptime(item["seendate"], "%Y%m%dT%H%M%SZ").replace(
                    tzinfo=timezone.utc
                )
                domain = str(item.get("domain") or urlparse(url).netloc)
                if not title or not urlparse(url).scheme or not domain:
                    continue
                articles.append(
                    NewsArticle(
                        title=title[:500],
                        url=url,
                        source=domain,
                        published_at=published,
                    )
                )
            except (KeyError, TypeError, ValueError):
                continue
        return articles


class USStateTravelAdvisoryProvider(NewsProvider):
    """Read country travel advisories from the U.S. State Department's public ArcGIS layer.

    This is current official guidance for U.S. citizens, not a forecast and not
    a substitute for the travel advice issued by the traveller's own country.
    """

    SOURCE = "U.S. Department of State Travel Advisories"
    PROVIDER_ID = "us-travel-advisories"
    LAYER_URL = (
        "https://services6.arcgis.com/R6wlO6UHmSzqm9Vs/ArcGIS/rest/services/"
        "Travel_Advisory_Levels__%282024%29_View_Layer/FeatureServer/54/query"
    )
    ADVISORY_URL = "https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html"
    LEVEL_LABELS = {
        1: "Exercise normal precautions",
        2: "Exercise increased caution",
        3: "Reconsider travel",
        4: "Do not travel",
        10: "Normal precautions; some areas have higher risk",
        20: "Increased caution; some areas have higher risk",
        30: "Reconsider travel; some areas have higher risk",
    }
    COUNTRY_ALIASES = {
        "中国": "China", "中华人民共和国": "China", "马来西亚": "Malaysia",
        "日本": "Japan", "韩国": "South Korea", "南韩": "South Korea",
        "朝鲜": "North Korea", "新加坡": "Singapore", "泰国": "Thailand",
        "越南": "Vietnam", "印度尼西亚": "Indonesia", "印尼": "Indonesia",
        "菲律宾": "Philippines", "柬埔寨": "Cambodia", "老挝": "Laos",
        "缅甸": "Burma", "文莱": "Brunei", "美国": "United States",
        "英国": "United Kingdom", "俄罗斯": "Russia", "乌克兰": "Ukraine",
        "澳大利亚": "Australia", "新西兰": "New Zealand", "加拿大": "Canada",
        "法国": "France", "德国": "Germany", "意大利": "Italy",
        "西班牙": "Spain", "土耳其": "Türkiye", "印度": "India",
        "阿联酋": "United Arab Emirates", "沙特阿拉伯": "Saudi Arabia",
        "斯里兰卡": "Sri Lanka", "尼泊尔": "Nepal", "巴基斯坦": "Pakistan",
        "孟加拉国": "Bangladesh", "伊朗": "Iran", "以色列": "Israel",
    }

    def __init__(
        self,
        http_client: httpx.Client | None = None,
        cache: TTLCache | None = None,
    ) -> None:
        self.http_client = http_client
        self.cache = cache

    def search(self, location: str, from_date: date, to_date: date) -> list[NewsArticle]:
        """Return the official advisory for the country named in the location."""
        if to_date < from_date:
            raise ValueError("to_date must not be before from_date")
        all_advisories = self._get_advisories()
        known_countries = {
            self._normalize(str(item.get("country") or "")):
            str(item.get("country") or "")
            for item in all_advisories
        }
        country = self._country_name(location, known_countries)
        if not country:
            return []

        for item in all_advisories:
            if self._normalize(str(item.get("country") or "")) != self._normalize(country):
                continue
            code = item.get("level_code")
            if not isinstance(code, int) or code not in self.LEVEL_LABELS:
                raise ExternalServiceError(self.SOURCE, "returned an unknown advisory level")
            level = code // 10 if code in {10, 20, 30} else code
            regional_warning = code in {10, 20, 30}
            date_value = item.get("advisory_date")
            published_at = date_value if isinstance(date_value, datetime) else None
            label = self.LEVEL_LABELS[code]
            title = f"{country} travel advisory Level {level} — {label}"
            if regional_warning:
                title += "; check whether the higher-risk areas overlap your itinerary"
            return [NewsArticle(
                title=title,
                url=str(item.get("url") or self.ADVISORY_URL),
                source=self.SOURCE,
                published_at=published_at,
                advisory_level=level,
                advisory_label=label,
                regional_warning=regional_warning,
            )]
        return []

    def _get_advisories(self) -> list[dict[str, object]]:
        """Fetch and cache the small public country advisory layer."""
        cache_params = {"layer": 54}
        if self.cache is not None:
            cached = self.cache.get("news", self.PROVIDER_ID, cache_params)
            if cached is not None:
                return cached

        data = get_json(
            self.SOURCE,
            self.LAYER_URL,
            {
                "where": "1=1",
                "outFields": "NAME,LEVEL_,URL,ADVDATE,ISO_3",
                "returnGeometry": "false",
                "f": "json",
            },
            client=self.http_client,
        )
        if not isinstance(data, dict) or not isinstance(data.get("features"), list):
            raise ExternalServiceError(self.SOURCE, "sent data in an unexpected format")

        advisories: list[dict[str, object]] = []
        for feature in data["features"]:
            if not isinstance(feature, dict) or not isinstance(feature.get("attributes"), dict):
                continue
            attributes = feature["attributes"]
            name = attributes.get("NAME")
            level_code = attributes.get("LEVEL_")
            if not isinstance(name, str) or not isinstance(level_code, int):
                continue
            raw_date = attributes.get("ADVDATE")
            advisory_date = None
            if isinstance(raw_date, (int, float)):
                try:
                    advisory_date = datetime.fromtimestamp(raw_date / 1000, tz=timezone.utc)
                except (OverflowError, OSError, ValueError):
                    advisory_date = None
            advisories.append({
                "country": name,
                "level_code": level_code,
                "advisory_date": advisory_date,
                "url": attributes.get("URL"),
                "iso3": attributes.get("ISO_3"),
            })
        if not advisories:
            raise ExternalServiceError(self.SOURCE, "returned no country advisories")
        if self.cache is not None:
            self.cache.set("news", self.PROVIDER_ID, cache_params, advisories)
        return advisories

    @classmethod
    def _country_name(
        cls, location: str, known_countries: dict[str, str] | None = None
    ) -> str | None:
        """Resolve a country in a destination string without treating cities as countries."""
        parts = [
            part.strip()
            for part in location.replace("/", ",").replace("—", ",").replace("-", ",").split(",")
            if part.strip()
        ]
        for part in reversed(parts):
            alias = cls.COUNTRY_ALIASES.get(part) or cls.COUNTRY_ALIASES.get(part.casefold())
            if alias:
                return alias
            normalized = cls._normalize(part)
            if known_countries and normalized in known_countries:
                return known_countries[normalized]
        return None

    @staticmethod
    def _normalize(value: str) -> str:
        """Compare country labels without case or surrounding whitespace."""
        return " ".join(value.casefold().strip().split())
