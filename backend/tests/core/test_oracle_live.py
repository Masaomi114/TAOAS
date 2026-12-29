"""Opt-in integration test: only a completely empty TAOAS_TEST schema is allowed."""

import os
from datetime import datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.budget.schemas import ItineraryExpenseInput
from app.budget.service import record_itinerary_expense
from app.core import db
from app.core.auth import get_current_user
from app.core.config import settings
from app.datasources.models import DataSourceSetting
from app.datasources.service import decrypt_api_key, encrypt_api_key
from app.itinerary.service import resolve_item_reference
from app.journal.models import JournalEntry, JournalPublicMoment
from app.main import app
from app.trips.models import Trip
from app.trips.service import get_trip_for_user
from app.users.builtin_accounts import INITIAL_PASSWORD, TEST_ACCOUNT
from app.users.models import User
from app.users.schemas import UserRead
from scripts import seed_moments


# Capture before the global per-test SQLite fixture temporarily replaces settings.
_CONFIGURED_DATABASE_URL = settings.database_url


def validate_test_url(database_url: str, development_url: str) -> None:
    """Reject admin/development schemas before opening even one connection."""
    url = make_url(database_url)
    if url.drivername != "oracle+oracledb" or url.username != "TAOAS_TEST" or "mode" in url.query:
        raise ValueError("Oracle tests require the dedicated TAOAS_TEST schema")
    development = make_url(development_url)
    if development.get_backend_name() == "oracle" and (development.username or "").upper() == "TAOAS_TEST":
        raise ValueError("DATABASE_URL must not use the Oracle test schema")


@pytest.mark.parametrize("url", [
    "oracle+oracledb://TAOAS_DEV:x@localhost/XE",
    "oracle+oracledb://SYSTEM:x@localhost/XE",
    "sqlite://",
    "oracle+oracledb://TAOAS_TEST:x@localhost/XE?mode=2",
])
def test_reject_unsafe_test_target(url: str) -> None:
    """A mistyped test configuration cannot erase another schema."""
    with pytest.raises(ValueError):
        validate_test_url(url, "sqlite://")


def object_inventory(connection: Connection) -> set[tuple[str, str]]:
    """Record all objects, including unknown tables, before permitting cleanup."""
    return set(connection.execute(text("SELECT object_name, object_type FROM user_objects")).all())


def test_oracle_migrations_api_and_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Exercise real Oracle migrations, HTTP CRUD, isolation and storage fidelity.

    Failed migrations leave their partial DDL for inspection. Cleanup is allowed
    only after a complete upgrade in an initially empty schema and only while
    its object inventory still matches the objects created by this test.
    """
    database_url = os.environ.get("TEST_ORACLE_URL")
    if not database_url:
        pytest.skip("TEST_ORACLE_URL is not configured; Oracle was NOT tested")
    development_url = os.environ.get("DATABASE_URL", _CONFIGURED_DATABASE_URL)
    validate_test_url(database_url, development_url)
    engine = db.make_database_engine(database_url)
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    try:
        with engine.connect() as connection:
            if connection.scalar(text("SELECT USER FROM dual")) != "TAOAS_TEST":
                pytest.fail("Connected schema is not TAOAS_TEST")
            if object_inventory(connection):
                pytest.fail("TAOAS_TEST is not empty; no objects or data were changed")
            connection.rollback()
            version = connection.scalar(text("SELECT version FROM product_component_version WHERE product LIKE 'Oracle Database%'"))
            print(f"Oracle integration database version: {version}")
        monkeypatch.setattr(db, "engine", engine)
        monkeypatch.setattr(settings, "database_url", database_url)
        command.upgrade(config, "head")
        # Empty-schema downgrade is safe: no business data exists yet.
        command.downgrade(config, "base")
        command.upgrade(config, "head")
        with engine.connect() as connection:
            created_objects = object_inventory(connection)
        try:
            exercise_api_and_storage(engine, monkeypatch)
        finally:
            with engine.connect() as connection:
                unchanged_inventory = object_inventory(connection) == created_objects
            if unchanged_inventory:
                # Drop only the objects this test created, in FK dependency order.
                command.downgrade(config, "base")
                with engine.begin() as connection:
                    connection.execute(text("DROP TABLE alembic_version PURGE"))
            else:
                pytest.fail("Object inventory changed: automatic cleanup refused; inspect schema")
    finally:
        engine.dispose()
        app.dependency_overrides.clear()


def exercise_itinerary(client: TestClient, engine: Engine) -> None:
    """Run the M3 itinerary flow on the real database.

    Covers what SQLite cannot prove for Oracle: sequence keys on four itin_
    tables, JSON snapshots stored as LOBs, microsecond timestamps used for
    staleness, SELECT ... FOR UPDATE plus the compare-and-swap UPDATE, and
    ON DELETE CASCADE from trip_plan. Routes use the mock provider (the test
    configuration blocks real network calls).
    """
    trip = client.post("/api/trips", json={
        "origin": "Kuala Lumpur", "destination": "Penang", "start_date": "2026-11-02",
        "end_date": "2026-11-03", "budget": 500, "interests": ["heritage"],
    }).json()
    trip_id = trip["id"]
    assert client.get(f"/api/itinerary/{trip_id}").status_code == 404
    request = {"trip_id": trip_id, "expected_version": 0, "attractions": [
        {"attraction_id": "khoo-kongsi", "user_priority": 1},
        {"attraction_id": "chew-jetty"},
        {"attraction_id": "fort-cornwallis"},
    ]}
    generated = client.post("/api/itinerary/generate", json=request)
    assert generated.status_code == 200, generated.text
    first = generated.json()
    assert first["version"] == 1 and first["is_stale"] is False
    # Read back on a fresh connection: the JSON snapshot must survive storage exactly.
    engine.dispose()
    assert client.get(f"/api/itinerary/{trip_id}").json() == first
    # The same expected_version again is a conflict and saves nothing.
    assert client.post("/api/itinerary/generate", json=request).status_code == 409
    assert client.get(f"/api/itinerary/{trip_id}").json()["version"] == 1

    item = next(entry for day in first["days"] for entry in day["items"])
    moved = client.patch(f"/api/itinerary/{trip_id}/items/{item['item_id']}",
                         json={"start_time": "10:00:00", "locked": True, "expected_version": 1})
    assert moved.status_code == 200, moved.text
    assert moved.json()["version"] == 2
    stale_write = client.patch(f"/api/itinerary/{trip_id}/items/{item['item_id']}",
                               json={"locked": False, "expected_version": 1})
    assert stale_write.status_code == 409

    regenerated = client.post("/api/itinerary/generate", json={**request, "expected_version": 2})
    assert regenerated.status_code == 200, regenerated.text
    kept = [entry for day in regenerated.json()["days"] for entry in day["items"]
            if entry["item_id"] == item["item_id"]]
    assert len(kept) == 1 and kept[0]["locked"] is True and kept[0]["start_time"] == "10:00:00"

    page = client.get(f"/api/itinerary/{trip_id}/versions", params={"limit": 2}).json()
    assert [entry["version"] for entry in page["items"]] == [3, 2] and page["has_more"] is True
    older = client.get(f"/api/itinerary/{trip_id}/versions",
                       params={"limit": 2, "cursor": page["next_cursor"]}).json()
    assert [entry["version"] for entry in older["items"]] == [1] and older["has_more"] is False
    assert client.get(f"/api/itinerary/{trip_id}/versions/1").json() == first
    with Session(engine) as session:
        authorized = get_trip_for_user(session, trip_id, 1)
        reference = resolve_item_reference(session, authorized, item["item_id"])
        assert (reference.status, reference.version) == ("current", 3)

    # T10: unchanged PATCH keeps microsecond updated_at and does not mark M3 stale.
    unchanged = client.patch(f"/api/trips/{trip_id}", json={
        "origin": trip["origin"], "destination": trip["destination"],
        "start_date": trip["start_date"], "end_date": trip["end_date"],
    })
    assert unchanged.status_code == 200
    assert unchanged.json()["updated_at"] == trip["updated_at"]
    assert client.get(f"/api/itinerary/{trip_id}").json()["is_stale"] is False

    # J10: verified journal stop link persists on Oracle and rejects foreign/fake IDs.
    journal = client.post("/api/journal", json={"trip_id": trip_id, "title": "Oracle trip"}).json()
    bad_entry = client.post(f"/api/journal/{journal['journal_id']}/entries", json={
        "place_name": "Invalid", "text": "Rejected", "itinerary_item_id": 999999,
        "verify_itinerary_item": True,
    })
    assert bad_entry.status_code == 422
    linked_entry = client.post(f"/api/journal/{journal['journal_id']}/entries", json={
        "place_name": item["attraction"]["name"], "text": "Oracle linked visit",
        "itinerary_item_id": item["item_id"], "verify_itinerary_item": True,
    })
    assert linked_entry.status_code == 201, linked_entry.text
    assert linked_entry.json()["itinerary_item_status"] == "current"

    # Changing the trip (microsecond timestamp) marks the itinerary stale and blocks edits.
    assert client.patch(f"/api/trips/{trip_id}", json={"budget": 600}).status_code == 200
    assert client.get(f"/api/itinerary/{trip_id}").json()["is_stale"] is True
    blocked = client.patch(f"/api/itinerary/{trip_id}/items/{item['item_id']}",
                           json={"locked": False, "expected_version": 3})
    assert blocked.status_code == 409

    # I10 & I11: date shift blocks generate; explicit /replan releases incompatible lock and turns journal link historical.
    shifted_trip = client.patch(f"/api/trips/{trip_id}", json={
        "start_date": "2026-12-02", "end_date": "2026-12-03",
    }).json()
    assert client.post("/api/itinerary/generate", json={**request, "expected_version": 3}).status_code == 409
    replanned = client.post(f"/api/itinerary/{trip_id}/replan", json={
        "expected_version": 3,
        "expected_trip_updated_at": shifted_trip["updated_at"],
        "release_item_ids": [item["item_id"]],
        "attractions": [{"attraction_id": "chew-jetty"}],
    })
    assert replanned.status_code == 200, replanned.text
    assert replanned.json()["version"] == 4 and replanned.json()["is_stale"] is False
    engine.dispose()
    reloaded_journal = client.get(f"/api/journal/trip/{trip_id}").json()
    assert reloaded_journal["entries"][0]["itinerary_item_status"] == "historical"

    # overflow "unschedule": the left-out list is stored as JSON and read back exactly.
    one_day = client.post("/api/trips", json={
        "origin": "Kuala Lumpur", "destination": "Penang", "start_date": "2026-11-02",
        "end_date": "2026-11-02", "budget": 500, "interests": [],
    }).json()
    crowded = client.post("/api/itinerary/generate", json={
        "trip_id": one_day["id"], "expected_version": 0, "overflow": "unschedule",
        "attractions": [{"attraction_id": name} for name in (
            "penang-hill", "entopia", "kek-lok-si-temple", "khoo-kongsi", "chew-jetty",
            "fort-cornwallis")],
    })
    assert crowded.status_code == 200, crowded.text
    assert crowded.json()["unscheduled"]
    engine.dispose()
    assert client.get(f"/api/itinerary/{one_day['id']}").json() == crowded.json()

    # Manual add and remove: change_kind and reminder sources survive the round trip.
    left_out = crowded.json()["unscheduled"][0]["attraction"]["attraction_id"]
    added = client.post(f"/api/itinerary/{one_day['id']}/items", json={
        "expected_version": 1, "attraction_id": left_out,
    })
    assert added.status_code == 200, added.text
    assert added.json()["change_kind"] == "item_added"
    first_id = added.json()["days"][0]["items"][0]["item_id"]
    removed = client.delete(f"/api/itinerary/{one_day['id']}/items/{first_id}?expected_version=2")
    assert removed.status_code == 200, removed.text
    engine.dispose()
    assert client.get(f"/api/itinerary/{one_day['id']}").json() == removed.json()
    kinds = [v["change_kind"] for v in client.get(f"/api/itinerary/{one_day['id']}/versions").json()["items"]]
    assert kinds == ["item_removed", "item_added", "generated"]
    assert all(
        item["reminder_notes"] for day in removed.json()["days"] for item in day["items"]
        if item["attraction"]["type"] in {"historical", "protected_area", "wildlife"}
    )
    assert client.delete(f"/api/trips/{one_day['id']}").status_code == 204

    # Custom places & atomic board schedule reflow on Oracle (BINARY_DOUBLE, NCLOB notes, CASCADE).
    custom_trip = client.post("/api/trips", json={
        "origin": "Kuala Lumpur", "destination": "Penang", "start_date": "2026-11-05",
        "end_date": "2026-11-06", "budget": 600, "interests": ["food"],
    }).json()
    ct_id = custom_trip["id"]
    created_cp = client.post(f"/api/itinerary/{ct_id}/custom-places", json={
        "name": "汕头街夜市😀",
        "type": "market",
        "visit_duration_min": 75,
        "notes": "仅收现金 · Cash only 😀",
    })
    assert created_cp.status_code == 201, created_cp.text
    cp_attr_id = created_cp.json()["attraction"]["attraction_id"]
    scheduled = client.put(f"/api/itinerary/{ct_id}/schedule", json={
        "expected_version": 0,
        "auto_reflow_days": ["2026-11-05", "2026-11-06"],
        "days": [
            {"date": "2026-11-05", "items": [
                {"attraction_id": "khoo-kongsi", "locked": False},
                {"attraction_id": cp_attr_id, "locked": True},
            ]},
            {"date": "2026-11-06", "items": [
                {"attraction_id": cp_attr_id, "visit_duration_min": 90, "locked": True},
            ]},
        ],
    })
    assert scheduled.status_code == 200, scheduled.text
    engine.dispose()
    reloaded_ct = client.get(f"/api/itinerary/{ct_id}").json()
    assert reloaded_ct == scheduled.json()
    assert reloaded_ct["days"][0]["items"][1]["travel_time_status"] == "unavailable"
    assert reloaded_ct["days"][1]["items"][0]["attraction"]["notes"] == "仅收现金 · Cash only 😀"
    assert client.delete(f"/api/trips/{ct_id}").status_code == 204
    with engine.connect() as connection:
        cp_left = connection.scalar(
            text("SELECT COUNT(*) FROM itin_custom_place WHERE trip_id = :trip"),
            {"trip": ct_id},
        )
        assert cp_left == 0

    assert client.delete(f"/api/trips/{trip_id}").status_code == 204
    with engine.connect() as connection:
        left = connection.scalar(text("SELECT COUNT(*) FROM itin_itinerary WHERE trip_id = :trip"),
                                 {"trip": trip_id})
        assert left == 0


def exercise_preset_moments_startup(engine: Engine) -> None:
    """Verify Oracle 11g first and repeat startup seeding, email-collision isolation, and exact counts."""
    with TestClient(app) as guest_client:
        registered = guest_client.post(
            "/api/users/register",
            json={"email": "mia@samples.invalid", "password": "oracle-real-user"},
        )
        assert registered.status_code == 201, registered.text

        assert seed_moments.run_with_status() == (20, 20)
        engine.dispose()
        assert seed_moments.run_with_status() == (0, 20)

        # Real user who registered mia@samples.invalid keeps an isolated empty trip list.
        assert guest_client.get("/api/trips").json() == []

        guest_client.cookies.clear()
        feed = guest_client.get("/api/journal/moments").json()["items"]
        samples = [item for item in feed if item["sample_topic"]]
        assert len(samples) == 20
        photo_resp = guest_client.get(samples[0]["photo_paths"][0])
        assert photo_resp.status_code == 200
        assert photo_resp.headers["content-type"] == "image/webp"

    with Session(engine) as session:
        one_sample_id = session.exec(
            select(JournalPublicMoment.entry_id).where(JournalPublicMoment.sample_topic.is_not(None))
        ).first()
        assert one_sample_id is not None
        sample_entry = session.get(JournalEntry, one_sample_id)
        assert sample_entry is not None
        session.delete(sample_entry)
        session.commit()

    engine.dispose()
    assert seed_moments.run_with_status() == (0, 19)


def exercise_api_and_storage(engine: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    """Check existing HTTP contracts and database constraints against Oracle."""
    monkeypatch.setattr(settings, "settings_encryption_key", Fernet.generate_key().decode())
    long_text = "中文😀" * 12000
    moment = datetime(2026, 11, 2, 0, 0, 0, 123456)
    payload = dict(origin="吉隆坡😀", destination="Penang", start_date="2026-11-02",
                   end_date="2026-11-03", budget=1234.56789012345,
                   interests=["中文", "😀", ""], request_text=long_text)
    with TestClient(app) as client:
        login = client.post("/api/users/login", json={"email": TEST_ACCOUNT.email, "password": INITIAL_PASSWORD})
        assert login.status_code == 200, login.text
        assert client.get("/api/users/me").json()["id"] == 1
        with Session(engine) as session:
            user = User(name="第二位😀", email="second@taoas.test", created_at=moment, password_hash="")
            session.add(user)
            session.commit()
            session.refresh(user)
            assert user.id > 1
            assert user.created_at == moment
            assert user.name == "第二位😀" and user.password_hash == ""
            other = UserRead.model_validate(user)
        response = client.post("/api/trips", json=payload)
        assert response.status_code == 201
        created = response.json()
        trip_id = created["id"]
        assert created["request_text"] == long_text
        assert created["interests"] == payload["interests"]
        assert created["budget"] == payload["budget"]
        assert created["start_date"] == payload["start_date"]
        assert created["origin"] == payload["origin"]

        # Preserve the original storage edge cases; snapshots require nonblank interests.
        valid_trip = client.post("/api/trips", json={**payload, "interests": ["中文", "😀"]})
        assert valid_trip.status_code == 201, valid_trip.text
        budget_trip_id = valid_trip.json()["id"]
        assert budget_trip_id != trip_id
        category_plan = client.post(
            f"/api/budget/v1/{budget_trip_id}/plan",
            json={
                "adults": 2,
                "minors": 1,
                "travel": {"per_person_budget": 100},
                "accommodation": {"total_budget": 500},
                "other": {"total_budget": 30},
            },
        )
        assert category_plan.status_code == 200, category_plan.text
        assert category_plan.json()["travel"] == {
            "total_budget": 200,
            "per_person_budget": 100,
        }
        ledger_record = client.post(
            f"/api/budget/v1/{budget_trip_id}/expenses",
            json={
                "kind": "expense",
                "category": "travel",
                "amount": 120,
                "expense_date": "2026-11-02",
                "description": "Train ticket",
                "traveller_name": "Adult 1",
            },
        )
        assert ledger_record.status_code == 201, ledger_record.text
        expense_id = ledger_record.json()["expense_id"]
        assert ledger_record.json()["expense_date"] == "2026-11-02"
        changed_record = client.patch(
            f"/api/budget/v1/{budget_trip_id}/expenses/{expense_id}",
            json={"amount": 125, "expense_date": "2026-11-03"},
        )
        assert changed_record.status_code == 200, changed_record.text
        assert changed_record.json()["expense_date"] == "2026-11-03"
        estimate_request = {
            "trip_id": budget_trip_id,
            "transport_mode": "train",
            "transport_price": 240,
            "accommodation_price_per_night": 180,
            "rooms": 2,
            "expected_currency": "MYR",
        }
        saved_estimate = client.post(
            "/api/budget/v1/estimate",
            json=estimate_request,
        )
        assert saved_estimate.status_code == 200, saved_estimate.text
        estimate_id = saved_estimate.json()["estimate_id"]
        stale_estimate = client.post(
            "/api/budget/v1/estimate",
            json={**estimate_request, "expected_currency": "USD"},
        )
        assert stale_estimate.status_code == 409, stale_estimate.text
        assert client.get(f"/api/budget/v1/{budget_trip_id}").json()["estimate_id"] == estimate_id
        persisted_estimate = client.get(
            f"/api/budget/v1/{budget_trip_id}/estimates/{estimate_id}"
        )
        assert persisted_estimate.status_code == 200
        assert persisted_estimate.json() == saved_estimate.json()
        summary = client.get(f"/api/budget/v1/{budget_trip_id}/summary")
        assert summary.status_code == 200, summary.text
        assert summary.json()["travel_expenses"] == 125
        assert summary.json()["travel_remaining"]["amount"] == 75

        with Session(engine) as session:
            session.delete(session.get(User, 1))
            with pytest.raises(IntegrityError):
                session.commit()
            session.rollback()
        # Releasing the pool ensures persistence is checked on a fresh connection.
        engine.dispose()
        assert client.get(f"/api/trips/{trip_id}").json() == created
        # Budget plan, expenses and immutable snapshots survive a fresh connection.
        assert client.get(f"/api/budget/v1/{budget_trip_id}/expenses").json()[0]["expense_date"] == "2026-11-03"
        assert client.get(f"/api/budget/v1/{budget_trip_id}/plan").json()["currency"] == "MYR"
        assert client.get(f"/api/budget/v1/{budget_trip_id}/estimates/{estimate_id}").json() == saved_estimate.json()
        current_user_id = client.get("/api/users/me").json()["id"]
        unicode_m3_note = "中😀" * 500
        with Session(engine) as session:
            m3_expense = record_itinerary_expense(
                session,
                budget_trip_id,
                current_user_id,
                ItineraryExpenseInput(category="other", amount=15, description=unicode_m3_note),
            )
        engine.dispose()
        budget_expenses = client.get(f"/api/budget/v1/{budget_trip_id}/expenses").json()
        persisted_m3 = next(row for row in budget_expenses if row["expense_id"] == m3_expense.expense_id)
        assert len(persisted_m3["description"]) == 1011
        assert persisted_m3["description"] == f"[Module 3] {unicode_m3_note}"
        assert persisted_m3["currency"] == "MYR"
        for value in ("", None, "\x00", long_text):
            changed = client.patch(f"/api/trips/{trip_id}", json={"request_text": value})
            assert changed.status_code == 200
            assert client.get(f"/api/trips/{trip_id}").json()["request_text"] == value
        app.dependency_overrides[get_current_user] = lambda: other
        assert client.get("/api/trips").json() == []
        assert client.get(f"/api/trips/{trip_id}").status_code == 404
        assert client.patch(f"/api/trips/{trip_id}", json={"budget": 1}).status_code == 404
        assert client.delete(f"/api/trips/{trip_id}").status_code == 404
        app.dependency_overrides.clear()
        assert client.delete(f"/api/trips/{budget_trip_id}").status_code == 204
        assert client.get(f"/api/budget/v1/{budget_trip_id}/expenses").status_code == 404
        assert client.delete(f"/api/trips/{trip_id}").status_code == 204
        assert client.get(f"/api/trips/{trip_id}").status_code == 404
        exercise_itinerary(client, engine)
        exercise_preset_moments_startup(engine)
    with Session(engine) as session:
        # Check actual FK enforcement using a complete, otherwise valid row.
        bad = Trip(user_id=999999, **{**payload, "start_date": moment.date(), "end_date": moment.date()})
        session.add(bad)
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        session.add(User(name="Duplicate", email="second@taoas.test"))
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        ciphertext = encrypt_api_key("synthetic-test-key😀" * 2000)
        row = DataSourceSetting(service="news", api_key_encrypted=ciphertext,
                                last_test_at=moment, updated_by_user_id=1,
                                last_test_ok=False, last_test_message="")
        session.add(row)
        session.commit()
        row_id = row.id
    engine.dispose()
    with Session(engine) as session:
        row = session.get(DataSourceSetting, row_id)
        assert row.api_key_encrypted == ciphertext
        assert decrypt_api_key(row.api_key_encrypted) == "synthetic-test-key😀" * 2000
        assert row.last_test_ok is False
        assert row.last_test_at == moment
        assert row.last_test_message == ""
        row.last_test_ok = True
        session.add(row)
        session.commit()
        session.refresh(row)
        assert row.last_test_ok is True
        row.last_test_ok = None
        row.last_test_message = None
        session.add(row)
        session.commit()
        session.refresh(row)
        assert row.last_test_ok is None and row.last_test_message is None
        session.add(DataSourceSetting(service="news"))
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        session.add(DataSourceSetting(service="routes", updated_by_user_id=999999))
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        # A second insert verifies the datasource sequence too.
        session.add(DataSourceSetting(service="weather"))
        session.commit()
        assert len(session.exec(select(DataSourceSetting).order_by(DataSourceSetting.id).limit(1).offset(1)).all()) == 1


def test_reject_test_schema_as_development_database() -> None:
    """The normal application configuration must not point at the test schema."""
    url = "oracle+oracledb://TAOAS_TEST:placeholder@localhost/XE"
    with pytest.raises(ValueError, match="must not use"):
        validate_test_url(url, url)
