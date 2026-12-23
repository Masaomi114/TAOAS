"""Tests for stateless, authenticated destination consultation."""

import json
import pytest

from fastapi.testclient import TestClient

from app.destination import service
from app.integrations.base import ExternalServiceError


class FakeLanguageProvider:
    """Return controlled model output and keep tests off the network."""

    def __init__(self, response: str) -> None:
        self.response = response
        self.messages = []

    def complete(self, messages, **kwargs) -> str:
        self.messages = messages
        assert kwargs["response_format"] == "json_object"
        return self.response


def test_consult_is_stateless_and_does_not_create_a_trip(
    client: TestClient, monkeypatch
) -> None:
    """The route returns a reply and a draft without saving a trip."""
    provider = FakeLanguageProvider(json.dumps({
        "reply": "好的，准备去槟城几天？",
        "goal_status": "ready_for_confirmation",
        "goals": ["体验自然风景"],
        "trip_info": {
            "origin": None,
            "destination": "Penang",
            "start_date": None,
            "end_date": None,
            "travellers": 2,
            "budget": None,
            "currency": "MYR",
            "interests": ["nature"],
            "request_text": "我想去槟城，喜欢自然风景，两个人。",
        },
    }, ensure_ascii=False))
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)

    response = client.post("/api/destination/consult", json={
        "messages": [
            {"role": "user", "content": "我想去槟城，喜欢自然风景，两个人。"}
        ]
    })

    assert response.status_code == 200
    assert response.json()["reply"] == "好的，准备去槟城几天？"
    assert response.json()["trip_info"]["destination"] == "Penang"
    assert response.json()["goal_status"] == "ready_for_confirmation"
    assert response.json()["goals"] == ["体验自然风景"]
    assert len(provider.messages) == 2
    assert provider.messages[0].role == "system"
    assert "seasonal" in provider.messages[0].content.lower()
    assert "durian" in provider.messages[0].content.lower()
    assert "east and west coasts" in provider.messages[0].content.lower()
    assert "Before the user confirms clearly identified goals" in provider.messages[0].content
    assert "without analyzing" in provider.messages[0].content
    assert "After the user confirms" in provider.messages[0].content
    assert "Never return or invent a final score" in provider.messages[0].content
    assert "needs_clarification" in provider.messages[0].content
    assert "ready_for_confirmation" in provider.messages[0].content
    assert client.get("/api/trips").json() == []


@pytest.mark.parametrize("weather_available, expected", [(True, 69.13), (False, 72.17)])
def test_goal_specific_weights_and_final_score_are_calculated_by_the_backend(
    client: TestClient, monkeypatch, weather_available: bool, expected: float
) -> None:
    """Each goal has its own weights; standalone factors remain trip-wide."""
    if weather_available:
        monkeypatch.setattr(service, "_collect_consult_factor_evidence", lambda *_: (
            {"weather": {"status": "available"}, "safety_news": {"status": "unavailable"}},
            {"weather": {"source": "Open-Meteo", "retrieved_at": service.utc_now()}},
        ))
    provider = FakeLanguageProvider(json.dumps({
        "reply": "以下是逐项目分析。",
        "goal_status": "confirmed",
        "goals": ["吃榴莲", "体验海岛跳岛", "体验圣诞节庆"],
        "analysis_status": "complete",
        "goal_analyses": [
            {"goal": "吃榴莲", "status": "scored", "natural_score": 40, "cultural_score": 50, "factor_weights": {"natural": 0.9, "cultural": 0.1}, "explanation": "季节供给偏少。"},
            {"goal": "体验海岛跳岛", "status": "scored", "natural_score": 90, "cultural_score": 60, "factor_weights": {"natural": 0.9, "cultural": 0.1}, "explanation": "海岛地貌适合跳岛。"},
            {"goal": "体验圣诞节庆", "status": "scored", "natural_score": 30, "cultural_score": 95, "factor_weights": {"natural": 0.1, "cultural": 0.9}, "explanation": "节庆活动与目标高度相关。"},
        ],
        "factor_analyses": [
            {"name": "weather", "status": "available", "score": 60, "explanation": "全程气象条件需另行核实。"},
            {"name": "safety_news", "status": "unavailable", "score": None, "explanation": "没有接入实时旅行提醒。"},
        ],
        "trip_info": {"origin": None, "destination": "Langkawi"},
    }, ensure_ascii=False))
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)

    response = client.post("/api/destination/consult", json={
        "messages": [{"role": "user", "content": "我确认以上目标。"}],
        "selected_factors": ["weather", "safety_news"],
    })

    assert response.status_code == 200
    body = response.json()
    assert body["goal_analyses"][0]["score"] == 41.0
    assert body["goal_analyses"][1]["score"] == 87.0
    assert body["goal_analyses"][2]["score"] == 88.5
    assert body["goal_analyses"][0]["factor_weights"] == {"natural": 0.9, "cultural": 0.1}
    assert body["goal_analyses"][2]["factor_weights"] == {"natural": 0.1, "cultural": 0.9}
    assert body["factor_analyses"][0]["score"] == (60 if weather_available else None)
    assert body["overall_score"] == expected
    assert body["analysis_status"] == "complete"
    assert "selected standalone factors are: weather, safety_news" in provider.messages[0].content
    assert "Do not discuss rain, temperature" in provider.messages[0].content
    assert "Analyze selected weather and current-affairs factors ONCE for the whole trip" in provider.messages[0].content


@pytest.mark.parametrize("destination", [
    "Kuala Lumpur", "KL", "Ipoh", "Cameron Highlands", "Kundasang", "Genting Highlands",
])
def test_local_mismatch_completes_the_analysis(client: TestClient, monkeypatch, destination) -> None:
    """Explicit low component scores count alongside an independent food goal."""
    goals = ["Enjoy a sunny beach", "Eat seafood", "Go island hopping"]
    provider = FakeLanguageProvider(json.dumps({
        "reply": "Done", "goal_status": "confirmed", "goals": goals,
        "analysis_status": "complete",
        "goal_analyses": [
            {"goal": goals[0], "status": "scored", "natural_score": 8, "cultural_score": 28,
             "factor_weights": {"natural": 0.9, "cultural": 0.1}, "explanation": "This is an inland city."},
            {"goal": goals[1], "status": "scored", "natural_score": 90, "cultural_score": 80,
             "factor_weights": {"natural": 0.5, "cultural": 0.5}, "explanation": "Local restaurants."},
            {"goal": goals[2], "status": "scored", "natural_score": 10, "cultural_score": 10,
             "factor_weights": {"natural": 0.9, "cultural": 0.1}, "explanation": "Not a recognized base for island hopping."},
        ],
        "factor_analyses": [{"name": "safety_news", "score": None, "status": "unavailable",
                             "explanation": "No verified advisories."}],
        "trip_info": {"origin": "China", "destination": destination,
                      "start_date": "2026-12-24", "end_date": "2026-12-26"},
    }))
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)
    response = client.post("/api/destination/consult", json={
        "messages": [{"role": "user", "content": "Confirmed"}],
        "selected_factors": ["safety_news"], "language": "en",
    })
    assert response.status_code == 200
    body = response.json()
    assert body["analysis_status"] == "complete"
    assert body["overall_score"] == 35
    assert [goal["score"] for goal in body["goal_analyses"]] == [10, 85, 10]
    assert body["factor_analyses"][0]["score"] is None
    assert "discard" not in response.text.lower()
    assert "unscored" not in response.text.lower()


def test_weather_pass_cannot_replace_goal_scores(client: TestClient, monkeypatch) -> None:
    """The second completion may paraphrase a goal or incorrectly reopen it."""
    first = {
        "reply": "Done", "goal_status": "confirmed", "goals": ["跳岛"], "analysis_status": "complete",
        "goal_analyses": [{"goal": "跳岛", "status": "scored", "natural_score": 10, "cultural_score": 10,
                          "factor_weights": {"natural": 0.9, "cultural": 0.1}, "explanation": "需要到外地出海。"}],
        "factor_analyses": [{"name": "weather", "status": "unavailable", "explanation": "待核实"}],
        "trip_info": {"destination": "Kuala Lumpur"},
    }
    second = {
        **first, "goals": ["跳岛游"], "analysis_status": "needs_goal_disposition",
        "goal_analyses": [{"goal": "跳岛游", "status": "unanalyzable", "explanation": "无法确认。"}],
        "factor_analyses": [{"name": "weather", "status": "available", "score": 60, "explanation": "阵雨"}],
    }
    responses = iter([json.dumps(first), json.dumps(second)])
    provider = FakeLanguageProvider("")
    monkeypatch.setattr(provider, "complete", lambda *_args, **_kwargs: next(responses))
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)
    monkeypatch.setattr(service, "_collect_consult_factor_evidence", lambda *_: (
        {"weather": {"status": "available"}},
        {"weather": {"source": "Open-Meteo", "retrieved_at": service.utc_now()}},
    ))
    response = client.post("/api/destination/consult", json={
        "messages": [{"role": "user", "content": "确认"}], "selected_factors": ["weather"],
    })
    assert response.status_code == 200
    assert response.json()["goals"] == ["跳岛"]
    assert response.json()["overall_score"] == 35


@pytest.mark.parametrize("reason", [
    "暂时无法判断音乐节是否不在行程日期内。",
    "I cannot tell whether the festival falls outside the trip dates.",
    "The concert schedule is not available locally.",
    "Event data is not available locally.",
])
def test_missing_evidence_is_not_a_low_score(client: TestClient, monkeypatch, reason: str) -> None:
    """Free text cannot supply a missing score, weights or a completion decision."""
    provider = FakeLanguageProvider(json.dumps({
        "reply": "Review the unresolved goals.", "goal_status": "confirmed",
        "goals": ["Concert"], "analysis_status": "needs_goal_disposition",
        "goal_analyses": [{"goal": "Concert", "status": "unanalyzable", "explanation": reason}],
        "trip_info": {"destination": "Ipoh"},
    }))
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)
    response = client.post("/api/destination/consult", json={
        "messages": [{"role": "user", "content": "Confirmed"}], "selected_factors": [],
    })
    assert response.status_code == 200
    body = response.json()
    assert body["analysis_status"] == "needs_goal_disposition"
    assert body["overall_score"] is None
    goal = body["goal_analyses"][0]
    assert goal["status"] == "unanalyzable"
    assert goal["explanation"] == reason
    for field in ("score", "natural_score", "cultural_score", "factor_weights"):
        assert goal[field] is None


def test_unanalyzable_goal_pauses_the_overall_score_until_user_decides(
    client: TestClient, monkeypatch
) -> None:
    """The API asks for a goal disposition before calculating a final average."""
    provider = FakeLanguageProvider(json.dumps({
        "reply": "有一个目标暂时无法分析，请选择舍弃或保留为未评分。",
        "goal_status": "confirmed",
        "goals": ["吃榴莲", "不明确的私人活动"],
        "analysis_status": "needs_goal_disposition",
        "goal_analyses": [
            {"goal": "吃榴莲", "status": "scored", "natural_score": 70, "cultural_score": 60, "factor_weights": {"natural": 0.9, "cultural": 0.1}, "explanation": "可按季节供给分析。"},
            {"goal": "不明确的私人活动", "status": "unanalyzable", "natural_score": None, "cultural_score": None, "factor_weights": None, "explanation": "目标含义不明确。"},
        ],
        "factor_analyses": [],
        "trip_info": {"origin": None, "destination": "Langkawi"},
    }, ensure_ascii=False))
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)

    response = client.post("/api/destination/consult", json={
        "messages": [{"role": "user", "content": "我确认以上目标。"}],
        "selected_factors": [],
    })

    assert response.status_code == 200
    body = response.json()
    assert body["analysis_status"] == "needs_goal_disposition"
    assert body["overall_score"] is None
    assert body["goal_analyses"][1]["status"] == "unanalyzable"
    assert body["reply"] == "有一个目标暂时无法分析，请选择舍弃或保留为未评分。"


def test_consult_requires_a_new_user_turn(client: TestClient) -> None:
    """A request ending with an assistant message is rejected before model use."""
    response = client.post("/api/destination/consult", json={
        "messages": [
            {"role": "user", "content": "Plan a trip"},
            {"role": "assistant", "content": "Where would you like to go?"},
        ]
    })

    assert response.status_code == 422


def test_planning_analysis_rejects_destination_outside_its_catalog(
    client: TestClient, monkeypatch
) -> None:
    """Free-form trip creation is separate from destination-module analysis support."""
    provider = FakeLanguageProvider(json.dumps({
        "reply": "Analysis complete.",
        "goal_status": "confirmed",
        "goals": ["Visit a museum"],
        "analysis_status": "complete",
        "goal_analyses": [
            {"goal": "Visit a museum", "status": "scored", "natural_score": 70,
             "cultural_score": 80, "factor_weights": {"natural": 0.2, "cultural": 0.8},
             "explanation": "The destination has museums."},
        ],
        "factor_analyses": [],
        "trip_info": {"origin": "Kuala Lumpur", "destination": "Bangkok"},
    }))
    monkeypatch.setattr(service, "get_language_provider", lambda: provider)

    response = client.post("/api/destination/consult", json={
        "messages": [{"role": "user", "content": "I confirm the goal."}],
        "selected_factors": [],
    })

    assert response.status_code == 422
    assert "currently supports" in response.json()["detail"]


def test_consult_returns_a_sanitized_service_error(
    client: TestClient, monkeypatch
) -> None:
    """Unavailable API configuration is exposed as a readable 503, not a 500."""
    def fail() -> FakeLanguageProvider:
        raise ExternalServiceError("DeepSeek", "API key is not configured")

    monkeypatch.setattr(service, "get_language_provider", fail)
    response = client.post("/api/destination/consult", json={
        "messages": [{"role": "user", "content": "帮我规划旅行"}]
    })

    assert response.status_code == 503
    assert response.json()["detail"] == "API key is not configured"


def test_recalculation_removes_low_goals_and_recomputes_all_scores(client: TestClient) -> None:
    """The backend recomputes component and final scores after goal removal."""
    response = client.post("/api/destination/consult/recalculate", json={
        "goal_analyses": [
            {"goal": "吃榴莲", "status": "scored", "natural_score": 50, "cultural_score": 90, "factor_weights": {"natural": 0.9, "cultural": 0.1}, "score": 100, "explanation": "季节不符。"},
            {"goal": "跳岛游", "status": "scored", "natural_score": 30, "cultural_score": 50, "factor_weights": {"natural": 0.9, "cultural": 0.1}, "score": 100, "explanation": "活动不适合。"},
            {"goal": "体验节庆", "status": "scored", "natural_score": 80, "cultural_score": 70, "factor_weights": {"natural": 0.9, "cultural": 0.1}, "score": 0, "explanation": "节庆期间。"},
        ],
        "factor_analyses": [
            {"name": "weather", "status": "available", "score": 70, "explanation": "全程条件。"},
            {"name": "safety_news", "status": "unavailable", "score": None, "explanation": "没有实时数据。"},
        ],
        "excluded_goals": ["吃榴莲", "跳岛游"],
    })

    assert response.status_code == 200
    body = response.json()
    assert body["excluded_goals"] == ["吃榴莲", "跳岛游"]
    assert body["goals"] == ["体验节庆"]
    assert [item["score"] for item in body["goal_analyses"]] == [79.0]
    assert body["overall_score"] == 74.5


def test_recalculation_rejects_removing_a_goal_scoring_60_or_higher(client: TestClient) -> None:
    """Only goals whose backend-recomputed score is below 60 may be removed."""
    response = client.post("/api/destination/consult/recalculate", json={
        "goal_analyses": [
            {"goal": "跳岛游", "status": "scored", "natural_score": 80, "cultural_score": 90, "factor_weights": {"natural": 0.9, "cultural": 0.1}, "score": 0, "explanation": "可行。"},
        ],
        "factor_analyses": [],
        "excluded_goals": ["跳岛游"],
    })

    assert response.status_code == 422
    assert response.json()["detail"] == "only scored goals at 60 or lower can be removed"
