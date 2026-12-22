"""Destination names, regions and the generated nationwide catalog."""

from datetime import time

import pytest

from app.itinerary import catalog, catalog_data, catalog_malaysia
from app.itinerary.catalog import PENANG

ATTRACTION_TYPES = {"cultural", "historical", "natural", "protected_area", "wildlife", "market", "other"}


def fake_entry(attraction_id: str, lat: float, lng: float, hours: tuple[str, str] | None = None) -> dict:
    """A generated-style catalog entry."""
    return {
        "attraction_id": attraction_id,
        "name": attraction_id.replace("-", " ").title(),
        "type": "natural",
        "lat": lat,
        "lng": lng,
        "hours": hours,
        "visit_duration_min": 60,
        "tags": ["nature"],
        "osm_tags": {"natural": "beach", "fee": "no"},
    }


@pytest.mark.parametrize(
    ("destination", "region", "timezone"),
    [
        ("Penang, Malaysia", "penang", "Asia/Kuala_Lumpur"),
        ("  Kuala   Lumpur ", "kuala-lumpur", "Asia/Kuala_Lumpur"),
        ("KL", "kuala-lumpur", "Asia/Kuala_Lumpur"),
        ("Malacca", "melaka", "Asia/Kuala_Lumpur"),
        ("Langkawi", "kedah", "Asia/Kuala_Lumpur"),
        ("Kota Kinabalu, Sabah", "sabah", "Asia/Kuching"),
        ("Kuching", "sarawak", "Asia/Kuching"),
        ("Labuan", "labuan", "Asia/Kuching"),
    ],
)
def test_names_point_to_regions_and_timezones(destination: str, region: str, timezone: str) -> None:
    """States, cities and English/Malay names are understood; East Malaysia uses Asia/Kuching."""
    assert catalog.find_area(destination).region == region
    assert catalog.resolve_timezone(destination) == timezone


def test_unknown_names_are_not_guessed() -> None:
    """A name M3 does not know has no area, no timezone and no attractions."""
    for name in ("Atlantis", "Malaysia", "Singapore"):
        assert catalog.find_area(name) is None
        assert catalog.resolve_timezone(name) is None
        assert catalog.list_attractions(name) == []


def test_every_alias_points_to_a_known_region() -> None:
    """No alias may point to a region without data or a timezone."""
    regions = set(catalog_malaysia.REGIONS) | {PENANG}
    for name, area in catalog_data.DESTINATION_AREAS.items():
        assert name == catalog.normalize_destination(name), name
        assert area.region in regions, name
        assert (area.center is None) == (area.radius_km is None), name


def test_a_city_gets_nearby_attractions_or_its_whole_state(monkeypatch: pytest.MonkeyPatch) -> None:
    """Langkawi offers island places only; with too few nearby, the whole state is offered."""
    island = [fake_entry(f"island-{n}", 6.35 + n / 100, 99.80) for n in range(5)]
    mainland = [fake_entry("alor-setar-tower", 6.1248, 100.3678)]
    monkeypatch.setitem(catalog_data.CURATED_ATTRACTIONS_BY_REGION, "kedah", [])
    monkeypatch.setitem(catalog_malaysia.ATTRACTIONS_BY_REGION, "kedah", island + mainland)
    assert {a.attraction_id for a in catalog.list_attractions("Langkawi")} == {e["attraction_id"] for e in island}
    assert len(catalog.list_attractions("Kedah")) == 6

    monkeypatch.setitem(catalog_malaysia.ATTRACTIONS_BY_REGION, "kedah", island[:2] + mainland)
    assert len(catalog.list_attractions("Langkawi")) == 3  # fewer than 5 nearby: whole state


def test_generated_entries_carry_their_own_source(monkeypatch: pytest.MonkeyPatch) -> None:
    """Hours given as "HH:MM" become times; source and date come from the generated file."""
    monkeypatch.setitem(
        catalog_malaysia.ATTRACTIONS_BY_REGION, "melaka", [fake_entry("a-famosa", 2.19, 102.25, ("09:00", "18:00"))]
    )
    attraction = catalog.find_attraction("Melaka", "a-famosa")
    assert attraction.opening_hours.open_time == time(9, 0)
    assert attraction.source == catalog_malaysia.SOURCE
    assert attraction.retrieved_at == catalog_malaysia.BUILT_AT
    assert attraction.visit_duration_estimate.source == catalog_malaysia.VISIT_DURATION_SOURCE
    assert catalog.osm_tags("Melaka", "a-famosa") == {"natural": "beach", "fee": "no"}
    # Penang keeps its hand-checked source and has no OSM tags.
    penang = catalog.find_attraction("Penang", "khoo-kongsi")
    assert penang.source == catalog_data.CATALOG_SOURCE
    assert catalog.osm_tags("Penang", "khoo-kongsi") == {}


def test_the_generated_catalog_follows_the_catalog_rules() -> None:
    """Real data: valid types, positions in Malaysia, simple hours, unique IDs, sources kept."""
    seen_ids = {entry["attraction_id"] for entry in catalog_data.all_curated_entries()}
    total = 0
    for region, entries in catalog_malaysia.ATTRACTIONS_BY_REGION.items():
        assert region in catalog_malaysia.REGIONS
        assert len(entries) <= 25
        for entry in entries:
            total += 1
            assert entry["attraction_id"] not in seen_ids, entry["attraction_id"]
            seen_ids.add(entry["attraction_id"])
            assert entry["type"] in ATTRACTION_TYPES
            assert 0.8 <= entry["lat"] <= 7.5 and 99.5 <= entry["lng"] <= 119.5, entry["name"]
            assert entry["visit_duration_min"] > 0 and entry["tags"]
            assert entry["wikidata"].startswith("Q") and entry["osm"]
            if entry["hours"] is not None:
                opening, closing = (time.fromisoformat(value) for value in entry["hours"])
                assert opening < closing
            # Every entry turns into a valid public model.
            catalog._to_snapshot(entry, region)
    assert total > 0
    assert "ODbL" in catalog_malaysia.SOURCE and "pending verification" in catalog_malaysia.SOURCE


def test_curated_entries_follow_catalog_rules_and_cover_every_sub_area() -> None:
    """Curated Penang and regional entries carry curated provenance and fill local sub-areas."""
    seen_ids: set[str] = set()
    for region, entries in [("penang", catalog_data.PENANG_ATTRACTIONS), *catalog_data.CURATED_ATTRACTIONS_BY_REGION.items()]:
        assert region == PENANG or region in catalog_malaysia.REGIONS
        for entry in entries:
            assert entry["attraction_id"] not in seen_ids, entry["attraction_id"]
            seen_ids.add(entry["attraction_id"])
            assert entry["type"] in ATTRACTION_TYPES
            assert 0.8 <= entry["lat"] <= 7.5 and 99.5 <= entry["lng"] <= 119.5, entry["name"]
            assert entry["visit_duration_min"] > 0 and entry["tags"]
            if entry["hours"] is not None:
                opening, closing = entry["hours"]
                assert opening < closing
            snapshot = catalog.find_attraction(region.replace("-", " "), entry["attraction_id"])
            assert snapshot is not None
            assert snapshot.source == catalog_data.CATALOG_SOURCE
            assert snapshot.retrieved_at == catalog_data.CATALOG_VERIFIED_AT

    # Iconic landmarks and every city/island/highland sub-area have local coverage (>= 5 nearby).
    assert catalog.find_attraction("Selangor", "batu-caves") is not None
    assert catalog.find_attraction("Penang", "the-habitat-penang-hill") is not None
    assert catalog.find_attraction("Penang Island", "muzium-galeri-tuanku-fauziah-usm") is not None
    penang_all = catalog.list_attractions("Penang Island")
    assert len(penang_all) >= 95
    assert {item.type for item in penang_all} == ATTRACTION_TYPES
    for district in ("Batu Ferringhi", "Teluk Bahang", "Air Itam", "Gelugor", "Balik Pulau", "Batu Maung"):
        local = catalog.list_attractions(district)
        assert catalog_data.MIN_LOCAL_ATTRACTIONS <= len(local) < len(penang_all), district
    assert len(catalog.list_attractions("Labuan")) >= 5
    assert len(catalog.list_attractions("Perlis")) >= 5
    for name, area in catalog_data.DESTINATION_AREAS.items():
        if area.center is not None and area.radius_km is not None:
            entries = [entry for entry, _ in catalog._region_entries_with_origin(area.region)]
            nearby = [
                entry
                for entry in entries
                if catalog.distance_km(area.center[0], area.center[1], entry["lat"], entry["lng"]) <= area.radius_km
            ]
            assert len(nearby) >= catalog_data.MIN_LOCAL_ATTRACTIONS, f"{name} only has {len(nearby)} nearby"


def test_catalog_revision_changes_with_either_file(monkeypatch: pytest.MonkeyPatch) -> None:
    """Page cursors expire when the hand-checked or the generated data is updated."""
    before = catalog.catalog_revision()
    monkeypatch.setattr(catalog_malaysia, "BUILT_AT", catalog_malaysia.BUILT_AT.replace(year=2030))
    assert catalog.catalog_revision() != before
