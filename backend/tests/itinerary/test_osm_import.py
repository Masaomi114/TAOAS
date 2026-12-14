"""Tests for scripts/import_osm_attractions.py (no network: Overpass is faked)."""

import json
from datetime import datetime, time, timezone
from pathlib import Path

import pytest

from scripts import import_osm_attractions as osm

RETRIEVED_AT = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)

# A small Overpass-style response: a node, a way with a centre, an unnamed
# element, a duplicate and a far-away namesake.
RESPONSE = {
    "elements": [
        {
            "type": "way",
            "id": 101,
            "center": {"lat": 5.42065, "lon": 100.34385},
            "tags": {"name": "Fort Cornwallis", "historic": "fort", "opening_hours": "Mo-Su 09:00-22:00"},
        },
        {
            "type": "node",
            "id": 202,
            "lat": 5.41462,
            "lon": 100.33728,
            "tags": {
                "name": "Leong San Tong Khoo Kongsi",
                "tourism": "attraction",
                "historic": "building",
                "opening_hours": "09:00-17:00",
                "wikidata": "Q6524953",
            },
        },
        {"type": "node", "id": 202, "lat": 5.41462, "lon": 100.33728, "tags": {"name": "Leong San Tong Khoo Kongsi"}},
        {"type": "node", "id": 303, "lat": 5.43, "lon": 100.30, "tags": {"tourism": "viewpoint"}},
        {
            "type": "node",
            "id": 404,
            "lat": 5.29,
            "lon": 100.47,
            "tags": {"name": "Penang Hill", "tourism": "viewpoint"},  # same words, 20+ km away
        },
        {
            "type": "node",
            "id": 505,
            "lat": 5.3955,
            "lon": 100.3982,
            "tags": {"name": "Penang Bird Park", "tourism": "zoo", "opening_hours": "Mo-Fr 09:00-17:00; Sa-Su 09:00-18:00"},
        },
        {
            "type": "node",
            "id": 606,
            "lat": 5.41,
            "lon": 100.33,
            "tags": {"name": "Hin Bus Depot", "tourism": "gallery"},
        },
    ]
}


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("09:00-17:00", (time(9, 0), time(17, 0))),
        ("Mo-Su 09:00-17:00", (time(9, 0), time(17, 0))),
        ("Mo-Su 9:00-17:00", (time(9, 0), time(17, 0))),  # one-digit hour
        ("Mo-Su,PH 08:30-17:30", (time(8, 30), time(17, 30))),
        ("10:00-24:00", (time(10, 0), time(23, 59))),
        ("24/7", (time(0, 0), time(23, 59))),
        ("Mo-Fr 09:00-17:00; Sa-Su 09:00-18:00", None),  # differs by day
        ("09:00-12:00,14:00-18:00", None),  # split
        ("18:00-02:00", None),  # past midnight
        ("sunrise-sunset", None),
        ("25:00-26:00", None),
        (None, None),
    ],
)
def test_only_simple_same_day_hours_are_used(raw: str | None, expected: tuple[time, time] | None) -> None:
    """Hours are never guessed: anything but one daily window is None."""
    assert osm.parse_simple_hours(raw) == expected


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({"tourism": "zoo"}, "wildlife"),
        ({"boundary": "national_park"}, "protected_area"),
        ({"amenity": "marketplace"}, "market"),
        ({"amenity": "place_of_worship", "tourism": "attraction"}, "cultural"),
        ({"tourism": "museum"}, "historical"),
        ({"historic": "fort"}, "historical"),
        ({"tourism": "viewpoint"}, "natural"),
        ({"tourism": "attraction"}, "cultural"),
        ({"tourism": "theme_park"}, "other"),
    ],
)
def test_osm_tags_map_to_m3_types(tags: dict[str, str], expected: str) -> None:
    """Every OSM kind ends up as one of the contract's attraction types."""
    assert osm.attraction_type(tags) == expected


def test_candidates_skip_unnamed_and_duplicate_elements() -> None:
    """Ways use their centre; unnamed places and repeats are left out."""
    candidates = osm.candidates_from_response(RESPONSE)
    assert [(c.osm_type, c.osm_id) for c in candidates] == [
        ("way", 101),
        ("node", 606),
        ("node", 202),
        ("node", 505),
        ("node", 404),
    ]
    fort = candidates[0]
    assert (fort.lat, fort.lng, fort.hours) == (5.42065, 100.34385, ("09:00", "22:00"))
    assert fort.osm_url == "https://www.openstreetmap.org/way/101"


def test_query_covers_the_area_and_asks_for_names() -> None:
    """The query is bounded to the area and returns centres for ways."""
    query = osm.build_query(osm.AREAS["penang"])
    assert "(5.12,100.17,5.6,100.56)" in query
    assert '["name"]' in query
    assert query.endswith("out center tags;")


def test_name_score_ignores_filler_words() -> None:
    """"Penang", "the" and similar words do not make two places look alike."""
    assert osm.name_score("Fort Cornwallis", "Fort Cornwallis") == 1.0
    assert osm.name_score("Penang Hill (Bukit Bendera)", "Penang Bird Park") == 0.0
    assert osm.name_score("Cheong Fatt Tze Mansion (The Blue Mansion)", "Cheong Fatt Tze Mansion") == 1.0



@pytest.mark.parametrize(
    ("catalog_name", "osm_name"),
    [
        # Wrong matches seen in the real Penang data (2026-12-05).
        ("Penang Hill (Bukit Bendera)", "The Habitat Penang Hill"),
        ("Armenian Street and George Town Street Art", '"Star Wars" Street Art'),
        ("Leong San Tong Khoo Kongsi", "Boon San Tong"),
        ("Chowrasta Market", "Morning Market"),
        ("Batu Ferringhi Beach", "Ferringhi Rock"),
    ],
)
def test_places_sharing_only_generic_words_do_not_match(catalog_name: str, osm_name: str) -> None:
    """"Hill", "Street Art", "San Tong" or "Market" alone do not make two places the same."""
    assert osm.catalog_name_score(catalog_name, osm_name) < osm.MATCH_NAME_SCORE


@pytest.mark.parametrize(
    ("catalog_name", "osm_name"),
    [
        ("Chowrasta Market", "Pasar Chowrasta"),
        ("Kapitan Keling Mosque", "Masjid Kapitan Keling"),
        ("Leong San Tong Khoo Kongsi", "Khoo Kongsi"),
        ("Penang Hill (Bukit Bendera)", "Bukit Bendera"),
        ("Penang National Park (Taman Negara Pulau Pinang)", "Taman Negara Pulau Pinang"),
        ("Chew Jetty (Clan Jetties)", "Chew Jetty"),
    ],
)
def test_malay_names_and_aliases_still_match(catalog_name: str, osm_name: str) -> None:
    """Malay OSM names and the catalog's bracketed aliases are recognised."""
    assert osm.catalog_name_score(catalog_name, osm_name) >= osm.MATCH_NAME_SCORE


def test_report_matches_catalog_entries_by_name_and_distance() -> None:
    """Matches need a similar name nearby; differing hours are flagged; the rest is new."""
    catalog_entries = [
        {"attraction_id": "fort-cornwallis", "name": "Fort Cornwallis", "type": "historical",
         "lat": 5.4206, "lng": 100.3438, "hours": None},
        {"attraction_id": "khoo-kongsi", "name": "Leong San Tong Khoo Kongsi", "type": "historical",
         "lat": 5.4146, "lng": 100.3373, "hours": (time(9, 0), time(17, 0))},
        {"attraction_id": "penang-hill", "name": "Penang Hill (Bukit Bendera)", "type": "natural",
         "lat": 5.4243, "lng": 100.2687, "hours": None},
        {"attraction_id": "penang-bird-park", "name": "Penang Bird Park", "type": "wildlife",
         "lat": 5.3955, "lng": 100.3982, "hours": None},
    ]
    report = osm.build_report(catalog_entries, osm.candidates_from_response(RESPONSE), RETRIEVED_AT, "penang")

    matches = {match["attraction_id"]: match for match in report["matches"]}
    assert set(matches) == {"fort-cornwallis", "khoo-kongsi", "penang-bird-park"}
    assert matches["fort-cornwallis"]["osm_hours"] == ["09:00", "22:00"]
    assert matches["fort-cornwallis"]["hours_differ"] is True
    assert matches["khoo-kongsi"]["hours_differ"] is False
    # Hours that vary by day stay None and are not reported as a difference.
    assert matches["penang-bird-park"]["osm_hours"] is None
    assert matches["penang-bird-park"]["hours_differ"] is False
    assert matches["penang-bird-park"]["osm_opening_hours_raw"].startswith("Mo-Fr")

    # The far-away "Penang Hill" is not taken as the catalog's Penang Hill.
    assert report["unmatched_catalog_entries"] == [{"attraction_id": "penang-hill", "name": "Penang Hill (Bukit Bendera)"}]
    assert {item["osm_id"] for item in report["new_candidates"]} == {404, 606}
    assert "OpenStreetMap contributors" in report["source"]
    assert report["retrieved_at"] == "2026-12-05T12:00:00+00:00"


def test_main_reads_a_saved_response_without_network(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """--input works offline and writes a JSON report next to nothing else."""

    def no_network(*args: object, **kwargs: object) -> None:
        raise AssertionError("the network must not be used with --input")

    monkeypatch.setattr(osm, "fetch_overpass", no_network)
    saved = tmp_path / "overpass.json"
    saved.write_text(json.dumps(RESPONSE), encoding="utf-8")
    output = tmp_path / "review.json"

    assert osm.main(["--input", str(saved), "--output", str(output)]) == 0
    report = json.loads(output.read_text(encoding="utf-8"))
    assert {match["attraction_id"] for match in report["matches"]} >= {"fort-cornwallis", "khoo-kongsi"}


def test_main_reports_an_unreachable_overpass(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A network failure gives exit code 1 and writes no report."""

    def offline(query: str, url: str) -> dict:
        raise OSError("offline")

    monkeypatch.setattr(osm, "fetch_overpass", offline)
    output = tmp_path / "review.json"
    assert osm.main(["--output", str(output)]) == 1
    assert not output.exists()


@pytest.mark.parametrize(
    "answer",
    [
        "<html><body><p>Error: runtime error: open64: No such file</p></body></html>",
        '{"version": 0.6}',
        '{"elements": [], "remark": "runtime error: Query timed out in \\"query\\" at line 3"}',
    ],
)
def test_broken_overpass_answers_are_errors_not_empty_results(answer: str) -> None:
    """An error page or a timed-out query must not look like "no places found"."""
    with pytest.raises(osm.OverpassError):
        osm.read_overpass_answer(answer)


def test_main_explains_a_broken_overpass_answer(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """A broken answer gives exit code 1, a readable message and no report."""

    def broken(query: str, url: str) -> dict:
        return osm.read_overpass_answer("<html><p>Error: runtime error</p></html>")

    monkeypatch.setattr(osm, "fetch_overpass", broken)
    output = tmp_path / "review.json"
    assert osm.main(["--output", str(output)]) == 1
    assert "gave no usable data" in capsys.readouterr().err
    assert not output.exists()
