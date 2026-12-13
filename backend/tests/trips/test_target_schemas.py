"""Target trip contracts reject ambiguous inputs before module implementation."""

import json

import pytest
from pydantic import ValidationError

from app.trips.schemas import (
    TripContractCreate,
    TripContractRead,
    TripContractUpdate,
    TripInputSnapshot,
)


@pytest.fixture
def trip_input() -> dict:
    """Use a valid Malaysian trip without account identifiers."""
    return {
        "id": 14,
        "origin": "Ipoh",
        "destination": "Penang",
        "start_date": "2026-12-01",
        "end_date": "2026-12-03",
        "travellers": 3,
        "budget": 1500.25,
        "currency": "MYR",
        "interests": ["nature", "local markets"],
        "request_text": None,
        "timezone": "Asia/Kuala_Lumpur",
        "updated_at": "2026-11-08T10:00:00Z",
    }


def test_snapshot_round_trip_keeps_money_numeric_and_travel_dates_local(trip_input):
    """A JSON round trip must not change currency values or calendar dates."""
    result = TripInputSnapshot.model_validate(trip_input)
    serialized = json.loads(result.model_dump_json())
    assert serialized["budget"] == 1500.25
    assert isinstance(serialized["budget"], (int, float))
    assert serialized["start_date"] == "2026-12-01"
    assert serialized["updated_at"].endswith("Z")
    assert "user_id" not in serialized
    assert "created_at" not in serialized


@pytest.mark.parametrize("field", ["user_id", "password_hash", "created_at"])
def test_input_snapshot_rejects_account_or_unrequested_fields(trip_input, field):
    """Derived-result snapshots cannot accidentally copy an account record."""
    with pytest.raises(ValidationError):
        TripInputSnapshot.model_validate({**trip_input, field: "unrequested"})


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("updated_at", "2026-11-08T10:00:00"),
        ("updated_at", "2026-11-08T18:00:00+08:00"),
        ("timezone", "UTC"),
        ("timezone", "Europe/London"),
        ("budget", float("nan")),
        ("budget", float("inf")),
        ("budget", -1),
        ("currency", "myr"),
        ("currency", "RINGGIT"),
        ("travellers", 0),
        ("id", 0),
        ("destination", "   "),
        ("interests", ["nature", " "]),
    ],
)
def test_snapshot_rejects_values_that_make_derived_results_ambiguous(
    trip_input, field, value
):
    """Unknown timezone, nonfinite money and bad metadata are not valid inputs."""
    with pytest.raises(ValidationError):
        TripInputSnapshot.model_validate({**trip_input, field: value})


def test_snapshot_allows_sabah_or_sarawak_timezone(trip_input):
    """East Malaysian destinations must not be forced into the peninsula zone."""
    result = TripInputSnapshot.model_validate(
        {**trip_input, "destination": "Kuching", "timezone": "Asia/Kuching"}
    )
    assert result.timezone == "Asia/Kuching"


def test_snapshot_does_not_enforce_destination_module_catalog(trip_input):
    """Shared trip snapshots accept destinations beyond the analysis catalog."""
    result = TripInputSnapshot.model_validate({**trip_input, "destination": "Ipoh"})
    assert result.destination == "Ipoh"


def test_create_leaves_timezone_optional_without_restricting_destination(trip_input):
    """Shared trip creation does not depend on the destination module catalog."""
    fields = {
        name: trip_input[name]
        for name in ("origin", "destination", "start_date", "end_date", "budget")
    }
    fields["destination"] = "Ipoh"
    result = TripContractCreate.model_validate(fields)
    assert result.destination == "Ipoh"
    assert result.timezone is None
    assert result.travellers == 1
    assert result.currency == "MYR"


def test_create_preserves_an_explicit_timezone(trip_input):
    """Shared trip schema preserves an explicit valid timezone as supplied."""
    fields = {
        name: trip_input[name]
        for name in ("origin", "destination", "start_date", "end_date", "budget")
    }
    result = TripContractCreate.model_validate(
        {**fields, "destination": "Penang", "timezone": "Asia/Kuching"}
    )
    assert result.timezone == "Asia/Kuching"


def test_update_allows_destination_outside_analysis_catalog():
    """Updating the shared trip's destination is not restricted by module one."""
    result = TripContractUpdate(destination="Ipoh")
    assert result.destination == "Ipoh"


def test_create_rejects_client_supplied_owner(trip_input):
    """Ownership always comes from authentication, never the request body."""
    with pytest.raises(ValidationError):
        TripContractCreate.model_validate(
            {
                "origin": trip_input["origin"],
                "destination": trip_input["destination"],
                "start_date": trip_input["start_date"],
                "end_date": trip_input["end_date"],
                "budget": trip_input["budget"],
                "user_id": 999,
            }
        )


def test_snapshot_rejects_reversed_dates_but_allows_same_day(trip_input):
    """The travel interval includes a valid zero-night trip."""
    with pytest.raises(ValidationError):
        TripInputSnapshot.model_validate(
            {**trip_input, "end_date": "2026-11-30"}
        )
    same_day = TripInputSnapshot.model_validate(
        {**trip_input, "end_date": trip_input["start_date"]}
    )
    assert same_day.start_date == same_day.end_date


def test_patch_distinguishes_omission_from_clearing_request_text():
    """Unsent fields stay untouched while nullable request_text can be cleared."""
    assert TripContractUpdate().model_dump(exclude_unset=True) == {}
    assert TripContractUpdate(request_text=None).model_dump(exclude_unset=True) == {
        "request_text": None
    }


@pytest.mark.parametrize(
    "field",
    [
        "origin",
        "destination",
        "start_date",
        "end_date",
        "travellers",
        "budget",
        "currency",
        "interests",
        "timezone",
    ],
)
def test_patch_rejects_explicit_null_for_required_trip_data(field):
    """Null cannot silently erase dates, costs or a resolved local timezone."""
    with pytest.raises(ValidationError):
        TripContractUpdate.model_validate({field: None})


def test_patch_rejects_reversed_supplied_dates():
    """When only one date is supplied, the service must compare the stored date."""
    with pytest.raises(ValidationError):
        TripContractUpdate(start_date="2026-12-03", end_date="2026-12-01")
    assert TripContractUpdate(start_date="2026-12-03").start_date is not None


def test_read_uses_same_public_inputs_with_owner_metadata(trip_input):
    """The private owned response adds metadata without exposing credentials."""
    result = TripContractRead.model_validate(
        {
            **trip_input,
            "user_id": 3,
            "created_at": "2026-11-08T09:00:00Z",
        }
    )
    assert result.user_id == 3
    assert "password_hash" not in result.model_dump()
