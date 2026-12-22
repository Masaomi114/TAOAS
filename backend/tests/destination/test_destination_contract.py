"""Contract tests for /api/destination.

These tests check the API contract, not the example values, so they must keep
passing after the stub logic in app/destination/service.py is replaced.
"""

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.destination.schemas import (
    AlternativeDestination,
    AlternativesResponse,
    AnalyzeResponse,
    DestinationSummary,
    SuggestWeightsResponse,
    FactorCatalog,
)
from app.destination import service
from app.integrations.base import ExternalServiceError
from app.destination.service import (
    NO_BETTER_ALTERNATIVE_MESSAGE,
    build_alternatives_response,
)
from tests.contract_helpers import assert_matches_schema

VALID_FACTORS = [
    {"name": "natural_attractions", "weight": 0.4},
    {"name": "cultural_sites", "weight": 0.3},
    {"name": "weather", "weight": 0.2},
    {"name": "safety_news", "weight": 0.1},
]


def check_weather(result: AnalyzeResponse | DestinationSummary) -> None:
    """weather_summary is null exactly when weather_summary_status is unavailable."""
    if result.weather_summary_status == "unavailable":
        assert result.weather_summary is None
    else:
        assert result.weather_summary is not None
        assert result.weather_summary.source


# ----- POST /suggest-weights -----


class FakeWeightProvider:
    """Return controlled JSON while capturing the factors sent in the prompt."""

    response = json.dumps({
        "factors": [
            {"name": "natural_attractions", "category": "natural", "suggested_weight": 0.4, "matched_keywords": ["nature", "invented"]},
            {"name": "cultural_sites", "category": "cultural", "suggested_weight": 0.3, "matched_keywords": ["culture"]},
            {"name": "weather", "category": "weather", "suggested_weight": 0.2, "matched_keywords": ["rain"]},
            {"name": "safety_news", "category": "news", "suggested_weight": 0.1, "matched_keywords": ["safety"]},
        ]
    })

    def complete(self, messages, **kwargs) -> str:
        self.messages = messages
        assert kwargs["response_format"] == "json_object"
        return self.response


def test_suggest_weights_uses_factor_analysis_and_returns_normalized_suggestions(
    client: TestClient, monkeypatch
) -> None:
    provider = FakeWeightProvider()
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)
    response = client.post(
        "/api/destination/suggest-weights",
        json={"request_text": "Penang, 3 days, nature and food, avoid rain"},
    )

    assert response.status_code == 200
    result = assert_matches_schema(response.json(), SuggestWeightsResponse)
    assert [item.name for item in result.factors] == [
        "natural_attractions", "cultural_sites", "weather", "safety_news"
    ]
    assert [item.suggested_weight for item in result.factors] == [0.4, 0.3, 0.2, 0.1]
    assert sum(item.suggested_weight for item in result.factors) == pytest.approx(1)
    assert result.factors[0].matched_keywords == ["nature"]
    system_prompt = provider.messages[0].content
    assert "seasonal natural phenomena and landscapes" in system_prompt
    assert "local culture, heritage, festivals and special holidays" in system_prompt
    assert "war, armed conflict" in system_prompt
    assert "keep weather separate" in system_prompt


def test_suggest_weights_normalizes_model_values_to_total_one(
    client: TestClient, monkeypatch
) -> None:
    provider = FakeWeightProvider()
    provider.response = json.dumps({
        "factors": [
            {"name": "natural_attractions", "category": "natural", "suggested_weight": 0.5, "matched_keywords": []},
            {"name": "cultural_sites", "category": "cultural", "suggested_weight": 0.25, "matched_keywords": []},
            {"name": "weather", "category": "weather", "suggested_weight": 0.15, "matched_keywords": []},
            {"name": "safety_news", "category": "news", "suggested_weight": 0.05, "matched_keywords": []},
        ]
    })
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)
    response = client.post("/api/destination/suggest-weights", json={"request_text": "Trip"})
    result = assert_matches_schema(response.json(), SuggestWeightsResponse)
    assert sum(item.suggested_weight for item in result.factors) == 1
    assert result.factors[0].suggested_weight == 0.53


def test_suggest_weights_reports_provider_failure_as_503(
    client: TestClient, monkeypatch
) -> None:
    def fail():
        raise ExternalServiceError("DeepSeek", "API key is not configured")

    monkeypatch.setattr(service, "get_language_provider", fail)
    response = client.post(
        "/api/destination/suggest-weights", json={"request_text": "Trip to Penang"}
    )
    assert response.status_code == 503
    assert response.json()["detail"] == "API key is not configured"


def test_suggest_weights_rejects_empty_text(client: TestClient) -> None:
    """request_text is required and cannot be empty."""
    response = client.post("/api/destination/suggest-weights", json={"request_text": ""})
    assert response.status_code == 422


def test_trip_api_accepts_destinations_outside_module_catalog(
    client: TestClient, make_trip
) -> None:
    """The shared trips endpoint accepts a place that destination analysis does not."""
    trip = make_trip(destination="Bangkok")

    response = client.post("/api/destination/analyze", json={
        "trip_id": trip["id"],
        "factors": [{"name": "natural_attractions", "weight": 1}],
    })

    assert response.status_code == 422
    assert "currently supports" in response.json()["detail"]


def test_analyze_accepts_every_catalog_destination(client: TestClient, make_trip) -> None:
    """Destinations beyond the first six (e.g. Ipoh) are analysed, with catalog scores."""
    trip = make_trip(destination="Ipoh")
    response = client.post("/api/destination/analyze", json={
        "trip_id": trip["id"],
        "factors": [{"name": "natural_attractions", "weight": 0.5},
                    {"name": "cultural_sites", "weight": 0.5}],
    })
    assert response.status_code == 200
    for factor in response.json()["factors"]:
        assert factor["status"] == "available"
        assert 0 <= factor["normalized_score"] <= 1
        assert "catalog attractions for Ipoh" in factor["explanation"]
        assert "Example data" not in factor["source"]
        assert factor["retrieved_at"]


# ----- POST /analyze -----


def test_analyze(client: TestClient, trip: dict[str, Any]) -> None:
    """Every requested factor is returned, with null scores only when unavailable."""
    response = client.post(
        "/api/destination/analyze", json={"trip_id": trip["id"], "factors": VALID_FACTORS}
    )

    assert response.status_code == 200
    result = assert_matches_schema(response.json(), AnalyzeResponse)
    assert result.trip_id == trip["id"]
    assert result.destination == trip["destination"]
    assert [f.name for f in result.factors] == [f["name"] for f in VALID_FACTORS]
    assert [f.weight for f in result.factors] == [f["weight"] for f in VALID_FACTORS]
    for factor in result.factors:
        if factor.status == "unavailable":
            assert factor.normalized_score is None
        else:
            assert factor.normalized_score is not None
            assert factor.source
            assert factor.retrieved_at is not None
    if all(factor.status == "unavailable" for factor in result.factors):
        assert result.total_score is None
    check_weather(result)


def test_analyze_accepts_weights_within_tolerance(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Weights summing to 1.005 are close enough to 1."""
    factors = [{"name": "weather", "weight": 0.505}, {"name": "cultural_sites", "weight": 0.5}]
    response = client.post(
        "/api/destination/analyze", json={"trip_id": trip["id"], "factors": factors}
    )
    assert response.status_code == 200


@pytest.mark.parametrize(
    "factors",
    [
        [{"name": "weather", "weight": 0.5}, {"name": "cultural_sites", "weight": 0.4}],
        [{"name": "weather", "weight": 0.7}, {"name": "cultural_sites", "weight": 0.4}],
        [{"name": "weather", "weight": 1.2}, {"name": "cultural_sites", "weight": -0.2}],
        [],
    ],
    ids=["sum-too-low", "sum-too-high", "negative", "empty"],
)
def test_analyze_rejects_invalid_weights(
    client: TestClient, trip: dict[str, Any], factors: list[dict[str, Any]]
) -> None:
    """Negative weights or weights not summing to 1 return 422."""
    response = client.post(
        "/api/destination/analyze", json={"trip_id": trip["id"], "factors": factors}
    )
    assert response.status_code == 422


# ----- POST /alternatives -----


def test_alternatives_are_better_and_sorted(
    client: TestClient, trip: dict[str, Any]
) -> None:
    """Only higher-scoring destinations are listed, best first."""
    response = client.post("/api/destination/alternatives", json={"trip_id": trip["id"]})

    assert response.status_code == 200
    result = assert_matches_schema(response.json(), AlternativesResponse)
    scores = [alternative.total_score for alternative in result.better_alternatives]
    assert scores == sorted(scores, reverse=True)
    if result.better_alternatives:
        assert result.original_score is not None
        assert all(score > result.original_score for score in scores)
    if result.original_score is not None and not result.better_alternatives:
        assert result.message == NO_BETTER_ALTERNATIVE_MESSAGE


def test_build_alternatives_filters_and_sorts() -> None:
    """Lower or equal scores are dropped and the rest are sorted descending."""
    candidates = [
        AlternativeDestination(destination="A", total_score=0.70, reasons=[]),
        AlternativeDestination(destination="B", total_score=0.90, reasons=[]),
        AlternativeDestination(destination="C", total_score=0.60, reasons=[]),
        AlternativeDestination(destination="D", total_score=0.65, reasons=[]),
    ]

    result = build_alternatives_response(0.65, candidates)

    assert [a.destination for a in result.better_alternatives] == ["B", "A"]


def test_build_alternatives_without_better_option() -> None:
    """When nothing is higher, the list is empty with the documented message."""
    candidates = [AlternativeDestination(destination="A", total_score=0.5, reasons=[])]

    result = build_alternatives_response(0.8, candidates)

    assert result.better_alternatives == []
    assert result.message == "No better alternative found"


# ----- GET /{trip_id}/summary -----


def test_summary(client: TestClient, trip: dict[str, Any]) -> None:
    """The summary repeats the trip's destination and interests."""
    response = client.get(f"/api/destination/{trip['id']}/summary")

    assert response.status_code == 200
    result = assert_matches_schema(response.json(), DestinationSummary)
    assert result.trip_id == trip["id"]
    assert result.destination == trip["destination"]
    assert result.interests == trip["interests"]
    check_weather(result)


# ----- 404 and 401 -----


def trip_requests(trip_id: int) -> list[tuple[str, str, dict[str, Any] | None]]:
    """Every endpoint that takes a trip_id, as (method, url, json body)."""
    return [
        ("POST", "/api/destination/analyze", {"trip_id": trip_id, "factors": VALID_FACTORS}),
        ("POST", "/api/destination/alternatives", {"trip_id": trip_id}),
        ("GET", f"/api/destination/{trip_id}/summary", None),
    ]


def test_missing_trip_returns_404(client: TestClient) -> None:
    """An unknown trip returns 404 "Trip not found"."""
    for method, url, body in trip_requests(999999):
        response = client.request(method, url, json=body)
        assert response.status_code == 404, url
        assert response.json() == {"detail": "Trip not found"}


def test_other_users_trip_returns_404(
    client: TestClient, other_users_trip_id: int
) -> None:
    """Another user's trip behaves as if it does not exist."""
    for method, url, body in trip_requests(other_users_trip_id):
        response = client.request(method, url, json=body)
        assert response.status_code == 404, url


def test_endpoints_require_login(client: TestClient, logged_out: None) -> None:
    """Without login every endpoint except ping returns 401."""
    requests = trip_requests(1) + [
        ("POST", "/api/destination/suggest-weights", {"request_text": "nature"}),
        ("GET", "/api/destination/factors", None),
    ]
    for method, url, body in requests:
        assert client.request(method, url, json=body).status_code == 401, url
    assert client.get("/api/destination/ping").status_code == 200


# ----- GET /factors -----


def test_factor_catalog(client: TestClient) -> None:
    """The factor catalog follows the v1 contract."""
    response = client.get("/api/destination/factors")

    assert response.status_code == 200
    result = assert_matches_schema(response.json(), FactorCatalog)

    assert result.algorithm_version == "weighted-v1"

    expected_factors = {
        "natural_attractions": "natural",
        "cultural_sites": "cultural",
        "weather": "weather",
        "safety_news": "news",
    }

    assert len(result.factors) == 4

    for factor in result.factors:
        assert factor.name in expected_factors
        assert factor.category == expected_factors[factor.name]
        assert factor.default_weight == 0.25
        assert factor.description.strip()
        assert factor.supported is False

    assert abs(sum(f.default_weight for f in result.factors) - 1.0) < 1e-8


# ----- K10 (AT03 & AT04): No stub pollution, distinct weights, honest alternatives -----


def test_analyze_and_summary_do_not_expose_stub_weather_or_news_without_providers(
    client: TestClient, make_trip
) -> None:
    """K10 / AT03 & AT04: without live weather/news providers, no 31C or stub news is returned."""
    ipoh_trip = make_trip(
        destination="Ipoh",
        start_date="2027-01-08",
        end_date="2027-01-10",
        interests=["heritage", "local markets"],
    )

    # Ipoh has distinct cultural (1.0) vs natural (0.1) catalog scores so weight swaps prove effect.
    cultural_heavy = client.post(
        "/api/destination/analyze",
        json={
            "trip_id": ipoh_trip["id"],
            "factors": [
                {"name": "cultural_sites", "weight": 0.7},
                {"name": "natural_attractions", "weight": 0.3},
            ],
        },
    )
    assert cultural_heavy.status_code == 200
    cultural_body = assert_matches_schema(cultural_heavy.json(), AnalyzeResponse)
    assert cultural_body.weather_summary is None
    assert cultural_body.weather_summary_status == "unavailable"
    assert cultural_body.news == []
    assert cultural_body.total_score == pytest.approx(0.73)

    natural_heavy = client.post(
        "/api/destination/analyze",
        json={
            "trip_id": ipoh_trip["id"],
            "factors": [
                {"name": "cultural_sites", "weight": 0.3},
                {"name": "natural_attractions", "weight": 0.7},
            ],
        },
    )
    assert natural_heavy.status_code == 200
    natural_body = assert_matches_schema(natural_heavy.json(), AnalyzeResponse)
    assert natural_body.total_score == pytest.approx(0.37)
    assert natural_body.total_score != cultural_body.total_score

    # Missing non-catalog factors re-scale available weights; all-missing returns null score.
    with_missing = client.post(
        "/api/destination/analyze",
        json={
            "trip_id": ipoh_trip["id"],
            "factors": [
                {"name": "natural_attractions", "weight": 0.4},
                {"name": "weather", "weight": 0.4},
                {"name": "safety_news", "weight": 0.2},
            ],
        },
    )
    assert with_missing.status_code == 200
    missing_body = assert_matches_schema(with_missing.json(), AnalyzeResponse)
    by_name = {f.name: f for f in missing_body.factors}
    assert by_name["weather"].status == "unavailable"
    assert by_name["weather"].normalized_score is None
    assert by_name["weather"].source is None
    assert by_name["safety_news"].status == "unavailable"
    assert missing_body.total_score == by_name["natural_attractions"].normalized_score

    all_missing = client.post(
        "/api/destination/analyze",
        json={
            "trip_id": ipoh_trip["id"],
            "factors": [
                {"name": "weather", "weight": 0.6},
                {"name": "safety_news", "weight": 0.4},
            ],
        },
    )
    assert all_missing.status_code == 200
    assert all_missing.json()["total_score"] is None

    summary = client.get(f"/api/destination/{ipoh_trip['id']}/summary")
    assert summary.status_code == 200
    summary_body = assert_matches_schema(summary.json(), DestinationSummary)
    assert summary_body.weather_summary is None
    assert summary_body.weather_summary_status == "unavailable"


def test_alternatives_use_real_catalog_scores_with_identical_weights(
    client: TestClient, make_trip
) -> None:
    """K10 / AT04: Penang (1.0) has no fake higher alternative; lower-scoring places get strictly higher ones."""
    penang_trip = make_trip(destination="Penang", interests=["culture", "nature"], request_text=None)
    penang_alt = assert_matches_schema(
        client.post("/api/destination/alternatives", json={"trip_id": penang_trip["id"]}).json(),
        AlternativesResponse,
    )
    assert penang_alt.original_score == 1.0
    assert penang_alt.better_alternatives == []
    assert penang_alt.message == NO_BETTER_ALTERNATIVE_MESSAGE

    cameron_trip = make_trip(
        destination="Cameron Highlands",
        interests=["culture", "nature"],
        request_text=None,
    )
    cameron_alt = assert_matches_schema(
        client.post("/api/destination/alternatives", json={"trip_id": cameron_trip["id"]}).json(),
        AlternativesResponse,
    )
    assert cameron_alt.original_score == pytest.approx(0.3)
    assert len(cameron_alt.better_alternatives) >= 2
    scores = [item.total_score for item in cameron_alt.better_alternatives]
    assert scores == sorted(scores, reverse=True)
    assert all(score > cameron_alt.original_score for score in scores)
    assert "Cameron Highlands" not in {item.destination for item in cameron_alt.better_alternatives}


def test_analyze_attaches_live_weather_and_unverified_news_provenance_when_configured(
    client: TestClient, make_trip, monkeypatch
) -> None:
    """K10 / AT04: configured integrations supply real source/timestamps and mark GDELT news unverified."""
    from datetime import date, datetime, timezone
    from types import SimpleNamespace
    from app.integrations.geocoding import GeocodingResult
    from app.integrations.news import NewsArticle
    from app.integrations.weather import DailyWeather

    now = datetime(2026, 12, 18, 9, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(
        service,
        "resolve_setting",
        lambda _session, name: SimpleNamespace(
            provider="open-meteo" if name in {"weather", "geocoding"} else "gdelt"
        ),
    )
    monkeypatch.setattr(
        service,
        "get_geocoding_provider",
        lambda _session: SimpleNamespace(
            geocode=lambda _q: GeocodingResult(
                name="Penang",
                country="Malaysia",
                lat=5.4141,
                lng=100.3288,
                source="Open-Meteo",
                retrieved_at=now,
            )
        ),
    )
    monkeypatch.setattr(
        service,
        "get_weather_provider",
        lambda _session: SimpleNamespace(
            get_forecast=lambda _lat, _lng, _s, _e: [
                DailyWeather(
                    date=date(2026, 12, 20),
                    condition="Light rain",
                    temp_min_c=24.0,
                    temp_max_c=30.0,
                    precipitation_mm=6.0,
                    warnings=[],
                    weather_status="available",
                    source="Open-Meteo",
                    retrieved_at=now,
                )
            ]
        ),
    )
    monkeypatch.setattr(
        service,
        "get_news_provider",
        lambda _session: SimpleNamespace(
            search=lambda _loc, _f, _t: [
                NewsArticle(
                    title="Traffic advisory near George Town ferry terminal",
                    url="https://example.org/ferry",
                    source="thestar.com.my",
                    published_at=now,
                )
            ]
        ),
    )

    trip_row = make_trip(destination="Penang", start_date="2026-12-20", end_date="2026-12-20")
    response = client.post(
        "/api/destination/analyze",
        json={"trip_id": trip_row["id"], "factors": [{"name": "cultural_sites", "weight": 1.0}]},
    )
    assert response.status_code == 200
    body = assert_matches_schema(response.json(), AnalyzeResponse)
    assert body.weather_summary_status == "available"
    assert body.weather_summary is not None
    assert body.weather_summary.source == "Open-Meteo"
    assert body.weather_summary.temperature_c == 27.0
    assert body.weather_summary.retrieved_at == now
    assert len(body.news) == 1
    assert body.news[0].source == "thestar.com.my"
    assert body.news[0].published_at == now
    assert body.news[0].verified is False


def test_analyze_skips_undated_official_advisories_and_preserves_dated_records(
    client: TestClient, make_trip, monkeypatch
) -> None:
    """v5 recheck (§2.2): official advisories without published_at are skipped, never fabricated with now."""
    from datetime import datetime, timedelta, timezone
    from types import SimpleNamespace
    from app.integrations.base import ExternalServiceError
    from app.integrations.geocoding import GeocodingResult
    from app.integrations.news import NewsArticle

    fixed_now = datetime(2026, 12, 18, 9, 0, tzinfo=timezone.utc)
    real_published_at = fixed_now - timedelta(days=2)
    monkeypatch.setattr(service, "utc_now", lambda: fixed_now)
    monkeypatch.setattr(
        service,
        "get_geocoding_provider",
        lambda _session: SimpleNamespace(
            geocode=lambda _q: GeocodingResult(
                name="Penang",
                country="Malaysia",
                lat=5.4141,
                lng=100.3288,
                source="Open-Meteo",
                retrieved_at=fixed_now,
            )
        ),
    )

    trip_row = make_trip(destination="Penang", start_date="2026-12-20", end_date="2026-12-21")
    payload = {"trip_id": trip_row["id"], "factors": [{"name": "cultural_sites", "weight": 1.0}]}

    def set_news(provider_id: str, articles_or_exc):
        monkeypatch.setattr(
            service,
            "resolve_setting",
            lambda _session, name: SimpleNamespace(provider=provider_id if name == "news" else "mock"),
        )

        def _search(location, _from_date, _to_date):
            if provider_id == "us-travel-advisories":
                assert "Malaysia" in location
            if isinstance(articles_or_exc, Exception):
                raise articles_or_exc
            return articles_or_exc

        monkeypatch.setattr(service, "get_news_provider", lambda _session: SimpleNamespace(search=_search))

    undated_official = NewsArticle(
        title="Malaysia - Level 1: Exercise Normal Precautions",
        url="https://travel.state.gov/malaysia",
        source="U.S. Department of State Travel Advisories",
        published_at=None,
        advisory_level=1,
    )
    dated_official = NewsArticle(
        title="Malaysia Travel Advisory Updated",
        url="https://travel.state.gov/malaysia-dated",
        source="U.S. Department of State Travel Advisories",
        published_at=real_published_at,
        advisory_level=1,
    )

    # 1. Official advisory missing published_at -> news == [], never fabricated with fixed_now
    set_news("us-travel-advisories", [undated_official])
    res_undated = client.post("/api/destination/analyze", json=payload)
    assert res_undated.status_code == 200
    body_undated = assert_matches_schema(res_undated.json(), AnalyzeResponse)
    assert body_undated.news == []

    # 2. Official advisory with valid published_at -> original timestamp/source/title kept, verified == True
    set_news("us-travel-advisories", [dated_official])
    res_dated = client.post("/api/destination/analyze", json=payload)
    assert res_dated.status_code == 200
    body_dated = assert_matches_schema(res_dated.json(), AnalyzeResponse)
    assert len(body_dated.news) == 1
    assert body_dated.news[0].title == "Malaysia Travel Advisory Updated"
    assert body_dated.news[0].source == "U.S. Department of State Travel Advisories"
    assert body_dated.news[0].published_at == real_published_at
    assert body_dated.news[0].published_at != fixed_now
    assert body_dated.news[0].verified is True

    # 3. Mixed batch (undated + valid) -> only valid record kept, request succeeds
    set_news("us-travel-advisories", [undated_official, dated_official])
    res_mixed = client.post("/api/destination/analyze", json=payload)
    assert res_mixed.status_code == 200
    body_mixed = assert_matches_schema(res_mixed.json(), AnalyzeResponse)
    assert [item.title for item in body_mixed.news] == ["Malaysia Travel Advisory Updated"]
    assert body_mixed.news[0].published_at == real_published_at

    # 4. GDELT dated vs undated -> dated kept with verified == False, undated skipped
    set_news(
        "gdelt",
        [
            NewsArticle(
                title="Undated GDELT mention",
                url="https://example.org/undated",
                source="example.org",
                published_at=None,
            ),
            NewsArticle(
                title="Penang port ferry schedule notice",
                url="https://example.org/dated",
                source="thestar.com.my",
                published_at=real_published_at,
            ),
        ],
    )
    res_gdelt = client.post("/api/destination/analyze", json=payload)
    assert res_gdelt.status_code == 200
    body_gdelt = assert_matches_schema(res_gdelt.json(), AnalyzeResponse)
    assert len(body_gdelt.news) == 1
    assert body_gdelt.news[0].title == "Penang port ferry schedule notice"
    assert body_gdelt.news[0].published_at == real_published_at
    assert body_gdelt.news[0].verified is False

    # 5. Upstream ExternalServiceError or unconfigured provider -> empty news, analysis still succeeds, no stub
    set_news("us-travel-advisories", ExternalServiceError("us-travel-advisories", "Advisory feed timeout"))
    res_err = client.post("/api/destination/analyze", json=payload)
    assert res_err.status_code == 200
    body_err = assert_matches_schema(res_err.json(), AnalyzeResponse)
    assert body_err.news == []
    assert body_err.total_score == 1.0
    assert body_err.weather_summary_status == "unavailable"
    assert "Example data (stub)" not in res_err.text

    set_news("mock", [dated_official])
    res_unconfigured = client.post("/api/destination/analyze", json=payload)
    assert res_unconfigured.status_code == 200
    body_unconfigured = assert_matches_schema(res_unconfigured.json(), AnalyzeResponse)
    assert body_unconfigured.news == []
    assert body_unconfigured.total_score == 1.0
