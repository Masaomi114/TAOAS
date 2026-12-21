"""Proposal 5.2.5 compares scored analyses, independently of the low-goal flow."""

import json
from unittest.mock import Mock

import pytest

from app.destination import service

URL = "/api/destination/consult/compare"


@pytest.fixture
def analysis():
    """An already good trip must still be eligible."""
    return {
        "trip_info": {"destination": "Pulau Pinang, Malaysia", "origin": "China",
                      "start_date": "2027-01-05", "end_date": "2027-01-08"},
        "goal_analyses": [{
            "goal": "Beach", "status": "scored", "natural_score": 90, "cultural_score": 50,
            "factor_weights": {"natural": 0.75, "cultural": 0.25},
            "score": 1, "explanation": "Original beach",
        }],
        "factor_analyses": [{"name": "safety_news", "status": "unavailable",
                             "score": None, "explanation": "No data"}],
    }


@pytest.fixture
def provider(monkeypatch):
    """No real model or network calls."""
    model = Mock()
    monkeypatch.setattr(service, "get_language_provider", lambda: model)
    return model


def candidate(natural, cultural):
    return {"goals": {"Beach": {"natural": natural, "cultural": cultural,
                                "reason": "More accessible beaches"}}, "factors": []}


def test_compare_locks_trip_weights_and_excludes_ties_aliases_and_unknowns(client, analysis, provider):
    provider.complete.return_value = json.dumps({"candidates": {
        "Ipoh": candidate(80, 80), "Melaka": candidate(70, 100),
        "Kuching": candidate(90, 60), "Langkawi": candidate(100, 80),
        "London": candidate(100, 100), "Penang": candidate(100, 100),
        "Kuala Lumpur": {"goals": {}, "factors": []},
    }})
    response = client.post(URL, json=analysis)
    assert response.status_code == 200
    body = response.json()
    assert body["original_score"] == 80
    assert body["compared_count"] == 4
    assert body["skipped_count"] == 3
    assert [(r["destination"], r["score"]) for r in body["ranked"]] == [
        ("Langkawi", 95), ("Kuching", 82.5),
    ]
    assert body["ranked"][0]["goals"][0]["factor_weights"] == {"natural": .75, "cultural": .25}
    assert body["is_estimate"] and body["source"] and body["retrieved_at"]
    sent = json.loads(provider.complete.call_args.args[0][1].content)
    assert sent["trip"]["origin"] == "China"
    assert sent["trip"]["start_date"] == "2027-01-05"
    assert sent["trip"]["end_date"] == "2027-01-08"
    assert "Penang" not in sent["candidates"]
    assert sent["required_factors"] == []


@pytest.mark.parametrize("original, excluded", [
    ("KK", "Kota Kinabalu"), ("Wilayah Persekutuan Kuala Lumpur", "Kuala Lumpur"),
    ("Pulau Langkawi", "Langkawi"), ("Malacca", "Melaka"),
])
def test_compare_no_improvement(client, analysis, provider, original, excluded):
    analysis["trip_info"]["destination"] = original
    provider.complete.return_value = json.dumps({"candidates": {
        name: candidate(80, 80) for name in service.ALTERNATIVE_CANDIDATE_DESTINATIONS
    }})
    body = client.post(URL, json=analysis).json()
    assert body["ranked"] == []
    assert body["compared_count"] == 7
    assert body["skipped_count"] == 0
    assert excluded not in json.loads(provider.complete.call_args.args[0][1].content)["candidates"]


def test_candidate_cannot_change_dates_or_weights(client, analysis, provider):
    provider.complete.return_value = json.dumps({"candidates": {
        "Ipoh": {**candidate(100, 100), "start_date": "2027-02-01", "natural_weight": 1},
    }})
    assert client.post(URL, json=analysis).status_code == 503


def test_missing_coverage_never_rewards_a_candidate(client, analysis, provider, monkeypatch):
    analysis["factor_analyses"] = [{
        "name": "weather", "status": "available", "score": 60, "explanation": "Rain",
        "source": "Forecast", "retrieved_at": "2027-01-02T00:00:00Z",
    }]

    def evidence(session, trip, factors):
        assert factors == ["weather"]
        if trip.destination != "Ipoh":
            return {"weather": {"status": "unavailable"}}, {}
        return {"weather": {"status": "available"}}, {"weather": {
            "source": "Climate", "retrieved_at": service.utc_now(), "is_estimate": True,
        }}

    monkeypatch.setattr(service, "_collect_consult_factor_evidence", evidence)
    ipoh = candidate(80, 80)
    ipoh["factors"] = [{"name": "weather", "score": 90, "status": "available",
                        "source": "Invented", "explanation": "Dry"}]
    provider.complete.return_value = json.dumps({"candidates": {
        "Ipoh": ipoh, "Kuching": candidate(100, 100),
    }})
    body = client.post(URL, json=analysis).json()
    assert body["original_score"] == 70
    assert body["skipped_count"] == 6
    assert len(body["ranked"]) == 1
    assert body["ranked"][0]["score"] == 85
    factor = body["ranked"][0]["factors"][0]
    assert factor["source"] == "Climate" and factor["is_estimate"]


def test_no_score_or_missing_dates_does_not_start_search(client, analysis, provider):
    analysis["goal_analyses"] = [{
        "goal": "Beach", "status": "unanalyzable_kept", "explanation": "Unknown",
    }]
    body = client.post(URL, json=analysis).json()
    assert body["original_score"] is None and body["original_score_status"] == "unavailable"
    assert not body["ranked"]
    del analysis["trip_info"]["start_date"]
    assert client.post(URL, json=analysis).status_code == 422
    provider.complete.assert_not_called()
