"""Cross-module HTTP integration flow using two registered normal user accounts (A10 / V10)."""

from typing import Any

from fastapi.testclient import TestClient

from app.main import app

# Tiny valid 1x1 WebP data URL for journal photo and share-snapshot verification.
ONE_PIXEL_WEBP = (
    "data:image/webp;base64,"
    "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA="
)


def register_and_login(
    client: TestClient, *, name: str, email: str, password: str
) -> dict[str, Any]:
    """Register a normal non-admin account over HTTP, sign out, and sign back in."""
    registered = client.post(
        "/api/users/register",
        json={"name": name, "email": email, "password": password},
    )
    assert registered.status_code == 201, registered.text
    assert client.post("/api/users/logout").status_code in (200, 204)
    logged_in = client.post(
        "/api/users/login",
        json={"email": email, "password": password},
    )
    assert logged_in.status_code == 200, logged_in.text
    me = client.get("/api/users/me")
    assert me.status_code == 200
    # Normal registered account must never have Data Sources admin privileges.
    assert client.get("/api/datasources").status_code == 403
    return me.json()


def test_end_to_end_single_trip_across_all_four_modules_and_two_normal_accounts() -> None:
    """A10 & V10 (AT01-AT15): one trip flows M1 -> M2 -> M3 -> M4 with strict isolation."""
    with TestClient(app) as client_a, TestClient(app) as client_b, TestClient(app) as anon:
        user_a = register_and_login(
            client_a,
            name="Traveller A",
            email="traveller.a@student.example",
            password="PasswordA123!",
        )
        user_b = register_and_login(
            client_b,
            name="Traveller B",
            email="traveller.b@student.example",
            password="PasswordB123!",
        )
        assert user_a["id"] != user_b["id"]

        # Account A creates two trips (main Penang sample + secondary trip); Account B creates one.
        penang_trip = client_a.post(
            "/api/trips",
            json={
                "origin": "Kuala Lumpur",
                "destination": "Penang",
                "start_date": "2027-01-08",
                "end_date": "2027-01-10",
                "travellers": 2,
                "budget": 1500.0,
                "currency": "MYR",
                "interests": ["heritage", "local markets"],
                "request_text": "Heritage walk and street food in George Town.",
            },
        ).json()
        second_a_trip = client_a.post(
            "/api/trips",
            json={
                "origin": "Kuala Lumpur",
                "destination": "Melaka",
                "start_date": "2027-03-01",
                "end_date": "2027-03-02",
                "travellers": 1,
                "budget": 600.0,
                "currency": "MYR",
                "interests": ["history"],
            },
        ).json()
        b_trip = client_b.post(
            "/api/trips",
            json={
                "origin": "Penang",
                "destination": "Ipoh",
                "start_date": "2027-01-08",
                "end_date": "2027-01-09",
                "travellers": 2,
                "budget": 800.0,
                "currency": "MYR",
                "interests": ["food"],
            },
        ).json()
        trip_id = penang_trip["id"]
        assert len({trip_id, second_a_trip["id"], b_trip["id"]}) == 3

        # M1: saved-trip catalog analysis has real catalog provenance and no stub weather/news.
        analysis = client_a.post(
            "/api/destination/analyze",
            json={
                "trip_id": trip_id,
                "factors": [
                    {"name": "cultural_sites", "weight": 0.7},
                    {"name": "natural_attractions", "weight": 0.3},
                ],
            },
        )
        assert analysis.status_code == 200, analysis.text
        analysis_body = analysis.json()
        assert analysis_body["total_score"] == 1.0
        assert analysis_body["weather_summary"] is None
        assert analysis_body["weather_summary_status"] == "unavailable"
        assert analysis_body["news"] == []

        # Unsupported foreign destinations are rejected by M1 and M3 (AT02).
        foreign_trip = client_a.post(
            "/api/trips",
            json={
                "origin": "Kuala Lumpur",
                "destination": "Russia",
                "start_date": "2027-04-01",
                "end_date": "2027-04-03",
                "travellers": 1,
                "budget": 500.0,
            },
        ).json()
        assert (
            client_a.post(
                "/api/destination/analyze",
                json={
                    "trip_id": foreign_trip["id"],
                    "factors": [{"name": "cultural_sites", "weight": 1.0}],
                },
            ).status_code
            == 422
        )
        assert (
            client_a.post(
                "/api/itinerary/generate",
                json={"trip_id": foreign_trip["id"], "expected_version": 0, "attractions": []},
            ).status_code
            == 422
        )

        # M2: save v1 transport + accommodation snapshot (240 + 180 * 1 * 2 = 600, diff +900) and actual ledger row.
        saved_estimate = client_a.post(
            "/api/budget/v1/estimate",
            json={
                "trip_id": trip_id,
                "transport_mode": "train",
                "transport_price": 240,
                "accommodation_price_per_night": 180,
                "rooms": 1,
                "expected_currency": "MYR",
            },
        )
        assert saved_estimate.status_code == 200, saved_estimate.text
        estimate_body = saved_estimate.json()
        assert estimate_body["total"] == 600
        assert estimate_body["difference"] == 900
        assert estimate_body["over_budget"] is False
        assert client_a.get(f"/api/budget/v1/{trip_id}").json()["estimate_id"] == estimate_body["estimate_id"]

        expense = client_a.post(
            f"/api/budget/v1/{trip_id}/expenses",
            json={
                "kind": "expense",
                "category": "other",
                "amount": 125,
                "expense_date": "2027-01-08",
                "description": "Local hawker lunch",
                "expected_currency": "MYR",
            },
        )
        assert expense.status_code == 201, expense.text
        assert client_a.get(f"/api/budget/v1/{trip_id}/summary").json()["total_expenses"] == 125

        # M3: generate v1 with khoo-kongsi and chew-jetty, lock first stop -> v2.
        v1 = client_a.post(
            "/api/itinerary/generate",
            json={
                "trip_id": trip_id,
                "expected_version": 0,
                "attractions": [
                    {"attraction_id": "khoo-kongsi", "user_priority": 1},
                    {"attraction_id": "chew-jetty", "user_priority": 2},
                ],
            },
        )
        assert v1.status_code == 200, v1.text
        v1_items = [item for day in v1.json()["days"] for item in day["items"]]
        locked_item_id, second_item_id = v1_items[0]["item_id"], v1_items[1]["item_id"]
        v2 = client_a.patch(
            f"/api/itinerary/{trip_id}/items/{locked_item_id}",
            json={"locked": True, "expected_version": 1},
        )
        assert v2.status_code == 200
        assert v2.json()["version"] == 2
        assert v2.json()["is_stale"] is False

        # T10: unchanged PATCH does not change updated_at or mark v2 stale.
        unchanged_trip = client_a.patch(
            f"/api/trips/{trip_id}",
            json={
                "origin": penang_trip["origin"],
                "destination": penang_trip["destination"],
                "start_date": penang_trip["start_date"],
                "end_date": penang_trip["end_date"],
            },
        )
        assert unchanged_trip.status_code == 200
        assert unchanged_trip.json()["updated_at"] == penang_trip["updated_at"]
        assert client_a.get(f"/api/itinerary/{trip_id}").json()["is_stale"] is False

        # M4: create journal, link one post to second_item_id with private notes + photo, share & revoke.
        journal = client_a.post(
            "/api/journal",
            json={"trip_id": trip_id, "title": "Penang Heritage Journal"},
        )
        assert journal.status_code == 201, journal.text
        journal_id = journal.json()["journal_id"]

        private_marker = "PRIVATE-ONLY-MARKER-9841"
        post_one = client_a.post(
            f"/api/journal/{journal_id}/entries",
            json={
                "place_name": v1_items[1]["attraction"]["name"],
                "text": "Timber walkways over the harbour.",
                "notes": private_marker,
                "photos": [ONE_PIXEL_WEBP],
                "itinerary_item_id": second_item_id,
                "verify_itinerary_item": True,
            },
        )
        assert post_one.status_code == 201, post_one.text
        post_one_body = post_one.json()
        assert post_one_body["itinerary_item_status"] == "current"
        entry_id = post_one_body["entry_id"]
        private_photo_url = post_one_body["photo_paths"][0]

        post_two = client_a.post(
            f"/api/journal/{journal_id}/entries",
            json={
                "place_name": "Armenian Street",
                "text": "Unshared evening stroll.",
                "verify_itinerary_item": True,
            },
        )
        assert post_two.status_code == 201
        assert post_two.json()["itinerary_item_status"] == "unlinked"

        # Share only post_one; anonymous client sees only the snapshot without private notes or post_two.
        share_resp = client_a.post(f"/api/journal/entries/{entry_id}/share-link")
        assert share_resp.status_code == 200
        share_url = share_resp.json()["url"]
        assert share_url
        public_page = anon.get(share_url)
        assert public_page.status_code == 200
        assert "Timber walkways over the harbour." in public_page.text
        assert private_marker not in public_page.text
        assert "Unshared evening stroll." not in public_page.text
        public_photo_url = f"{share_url}/photos/1"
        assert anon.get(public_photo_url).status_code == 200

        # Editing source post does not mutate existing snapshot; revoking disables both HTML and photo.
        edited = client_a.patch(
            f"/api/journal/entries/{entry_id}",
            json={"text": "Updated private post after sharing."},
        )
        assert edited.status_code == 200
        assert "Updated private post after sharing." not in anon.get(share_url).text
        assert client_a.delete(f"/api/journal/entries/{entry_id}/share-link").status_code == 204
        assert anon.get(share_url).status_code == 404
        assert anon.get(public_photo_url).status_code == 404

        # I10 + I11: shift dates by a month -> generate & unlock both 409 -> replan recovers cleanly to v3.
        shifted_trip = client_a.patch(
            f"/api/trips/{trip_id}",
            json={"start_date": "2027-02-08", "end_date": "2027-02-10"},
        ).json()
        assert (
            client_a.post(
                "/api/itinerary/generate",
                json={"trip_id": trip_id, "expected_version": 2, "attractions": []},
            ).status_code
            == 409
        )
        assert (
            client_a.patch(
                f"/api/itinerary/{trip_id}/items/{locked_item_id}",
                json={"locked": False, "expected_version": 2},
            ).status_code
            == 409
        )
        replanned = client_a.post(
            f"/api/itinerary/{trip_id}/replan",
            json={
                "expected_version": 2,
                "expected_trip_updated_at": shifted_trip["updated_at"],
                "release_item_ids": [locked_item_id],
                "attractions": [{"attraction_id": "khoo-kongsi", "user_priority": 1}],
            },
        )
        assert replanned.status_code == 200, replanned.text
        assert replanned.json()["version"] == 3
        assert replanned.json()["is_stale"] is False

        # Because second_item_id was not re-selected in v3, post_one's link resolves as historical!
        reopened_journal = client_a.get(f"/api/journal/trip/{trip_id}").json()
        reopened_post_one = next(e for e in reopened_journal["entries"] if e["entry_id"] == entry_id)
        assert reopened_post_one["itinerary_item_status"] == "historical"

        # Secondary trip without any saved M2 budget snapshot still completes M3 scheduling and M4 journal writes.
        second_trip_id = second_a_trip["id"]
        missing_budget = client_a.get(f"/api/budget/v1/{second_trip_id}")
        assert missing_budget.status_code == 404
        assert missing_budget.json() == {"detail": "Budget estimate not found"}
        melaka_itinerary = client_a.post(
            "/api/itinerary/generate",
            json={"trip_id": second_trip_id, "expected_version": 0, "attractions": []},
        )
        assert melaka_itinerary.status_code == 200, melaka_itinerary.text
        melaka_items = [item for day in melaka_itinerary.json()["days"] for item in day["items"]]
        assert melaka_items
        melaka_journal = client_a.post(
            "/api/journal",
            json={"trip_id": second_trip_id, "title": "Melaka No-Budget Journal"},
        )
        assert melaka_journal.status_code == 201, melaka_journal.text
        melaka_post = client_a.post(
            f"/api/journal/{melaka_journal.json()['journal_id']}/entries",
            json={
                "place_name": melaka_items[0]["attraction"]["name"],
                "text": "Planned and logged without saving an M2 budget estimate.",
                "itinerary_item_id": melaka_items[0]["item_id"],
                "verify_itinerary_item": True,
            },
        )
        assert melaka_post.status_code == 201, melaka_post.text
        assert melaka_post.json()["itinerary_item_status"] == "current"

        # AT15: Account B cannot read or mutate any of Account A's resources; anonymous gets 401.
        for method, path, payload in (
            ("GET", f"/api/trips/{trip_id}", None),
            ("PATCH", f"/api/trips/{trip_id}", {"budget": 999}),
            ("GET", f"/api/budget/v1/{trip_id}", None),
            ("GET", f"/api/budget/v1/{trip_id}/summary", None),
            ("GET", f"/api/itinerary/{trip_id}", None),
            ("GET", f"/api/itinerary/{trip_id}/versions", None),
            ("POST", f"/api/itinerary/{trip_id}/replan", {
                "expected_version": 3,
                "expected_trip_updated_at": shifted_trip["updated_at"],
                "release_item_ids": [locked_item_id],
                "attractions": [],
            }),
            ("GET", f"/api/journal/trip/{trip_id}", None),
            ("POST", f"/api/journal/{journal_id}/entries", {"place_name": "X", "text": "Y"}),
            ("PATCH", f"/api/journal/entries/{entry_id}", {"text": "Hijack"}),
            ("GET", private_photo_url, None),
            ("POST", f"/api/journal/entries/{entry_id}/share-link", None),
        ):
            assert client_b.request(method, path, json=payload).status_code == 404, (method, path)
            assert anon.request(method, path, json=payload).status_code == 401, (method, path)
