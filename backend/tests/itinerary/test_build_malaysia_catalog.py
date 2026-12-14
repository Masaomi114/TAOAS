"""Tests for scripts/build_malaysia_catalog.py (no network: every download is faked)."""

import ast
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from scripts import build_malaysia_catalog as builder
from scripts.import_osm_attractions import OverpassError

BUILT_AT = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
MELAKA = next(region for region in builder.REGIONS if region.key == "melaka")

MELAKA_RESPONSE = {
    "elements": [
        {
            "type": "way",
            "id": 11,
            "center": {"lat": 2.1915, "lon": 102.2490},
            "tags": {"name": "A Famosa", "historic": "fort", "wikidata": "Q1", "opening_hours": "Mo-Su 09:00-18:00"},
        },
        # The same site again as a node, with fewer tags: dropped.
        {"type": "node", "id": 12, "lat": 2.19, "lon": 102.25, "tags": {"name": "A Famosa", "wikidata": "Q1"}},
        {
            "type": "node",
            "id": 13,
            "lat": 2.1946,
            "lon": 102.2487,
            "tags": {
                "name": "Masjid Kampung Hulu",
                "amenity": "place_of_worship",
                "religion": "muslim",
                "wikidata": "Q2",
                "opening_hours": "Mo-Th 09:00-17:00; Fr 15:00-17:00",
                "website": "https://example.org",
            },
        },
        {"type": "node", "id": 14, "lat": 2.2, "lon": 102.2, "tags": {"name": "Unknown hill", "natural": "peak", "wikidata": "Q3"}},
        {"type": "node", "id": 15, "lat": 2.2, "lon": 102.2, "tags": {"name": "No QID", "tourism": "museum", "wikidata": "none"}},
        {"type": "node", "id": 16, "tags": {"name": "No position", "tourism": "museum", "wikidata": "Q4"}},
        {
            "type": "relation",
            "id": 17,
            "center": {"lat": 2.25, "lon": 102.3},
            "tags": {"name": "Taman Botani", "leisure": "garden", "wikidata": "Q5", "waterway": "waterfall"},
        },
    ]
}

WIKIDATA = {
    "Q1": {"label": "A Famosa", "sitelinks": 30},
    "Q2": {"label": None, "sitelinks": 4},
    "Q3": {"label": "Unknown Hill", "sitelinks": 0},
    "Q5": {"label": "Melaka Botanical Garden", "sitelinks": 4},
}


def test_query_uses_the_region_boundary_and_needs_wikidata() -> None:
    """Each selector is limited to the ISO 3166-2 area and to Wikidata-linked, named places."""
    query = builder.build_region_query(MELAKA)
    assert 'area["ISO3166-2"="MY-04"]->.region;' in query
    assert query.count('["wikidata"]["name"](area.region);') == len(builder.SELECTORS)
    assert query.endswith("out center tags;")


def test_every_region_except_penang_is_built_once() -> None:
    """15 regions, unique keys and codes; Penang keeps its hand-checked catalog."""
    keys = [region.key for region in builder.REGIONS]
    codes = [region.iso_code for region in builder.REGIONS]
    assert len(keys) == len(set(keys)) == 15
    assert len(set(codes)) == 15 and "MY-07" not in codes
    east = {region.key for region in builder.REGIONS if region.timezone == "Asia/Kuching"}
    assert east == {"sabah", "sarawak", "labuan"}


def test_places_are_unique_per_wikidata_item_and_complete() -> None:
    """Duplicates, missing positions and invalid QIDs are dropped; tags are filtered."""
    places = builder.places_from_response(MELAKA, MELAKA_RESPONSE)
    assert sorted(place.wikidata for place in places) == ["Q1", "Q2", "Q3", "Q5"]
    fort = next(place for place in places if place.wikidata == "Q1")
    assert (fort.osm_type, fort.osm_id, fort.lat) == ("way", 11, 2.1915)
    mosque = next(place for place in places if place.wikidata == "Q2")
    assert "website" not in mosque.tags and mosque.tags["religion"] == "muslim"


def test_wikidata_answers_count_only_wikipedias() -> None:
    """Commons and Wikivoyage do not count; missing items are left out."""
    answer = json.dumps(
        {
            "entities": {
                "Q1": {
                    "id": "Q1",
                    "labels": {"en": {"value": "A Famosa"}},
                    "sitelinks": {"enwiki": {}, "mswiki": {}, "commonswiki": {}, "enwikivoyage": {}},
                    "claims": {"P31": [{"mainsnak": {"datavalue": {"value": {"id": "Q23413"}}}}]},
                },
                "Q9": {"id": "Q9", "missing": ""},
            }
        }
    )
    assert builder.read_wikidata_answer(answer) == {
        "Q1": {"label": "A Famosa", "sitelinks": 2, "instance_of": ["Q23413"]}
    }


def test_wikidata_errors_are_not_empty_results() -> None:
    """An error answer (e.g. maxlag) stops the run instead of making every place unknown."""
    with pytest.raises(ValueError, match="maxlag"):
        builder.read_wikidata_answer(json.dumps({"error": {"code": "maxlag", "info": "lagged"}}))


def test_wikidata_is_asked_in_batches_of_fifty() -> None:
    """Wikidata accepts at most 50 IDs per request."""
    sent: list[str] = []

    def fake_post(url: str, form: dict[str, str]) -> str:
        sent.append(form["ids"])
        return json.dumps({"entities": {}})

    waits: list[float] = []
    builder.fetch_wikidata([f"Q{n}" for n in range(1, 121)], post=fake_post, wait=waits.append)
    assert [len(batch.split("|")) for batch in sent] == [50, 50, 20]
    assert waits == [builder.WIKIDATA_PAUSE_S, builder.WIKIDATA_PAUSE_S]  # spaced out


def test_wikidata_too_many_requests_waits_and_retries() -> None:
    """A 429 answer is retried after the time Wikidata asks for; other errors stop the run."""
    import email.message
    import urllib.error

    headers = email.message.Message()
    headers["Retry-After"] = "7"
    answers: list = [urllib.error.HTTPError("u", 429, "Too Many", headers, None), json.dumps({"entities": {}})]

    def flaky(url: str, form: dict[str, str]) -> str:
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    waits: list[float] = []
    assert builder.fetch_wikidata(["Q1"], post=flaky, wait=waits.append) == {}
    assert waits == [7.0]

    def forbidden(url: str, form: dict[str, str]) -> str:
        raise urllib.error.HTTPError("u", 403, "Forbidden", headers, None)

    with pytest.raises(urllib.error.HTTPError):
        builder.fetch_wikidata(["Q1"], post=forbidden, wait=lambda s: None)


def test_busy_overpass_is_tried_again_then_reported() -> None:
    """Errors are retried with growing waits; after the last attempt it raises."""
    waits: list[float] = []
    answers = iter(["<html>busy</html>", json.dumps(MELAKA_RESPONSE)])
    used: list[str] = []

    def busy_then_ok(url: str, form: dict[str, str]) -> str:
        used.append(url)
        return next(answers)

    mirrors = ["https://one.test", "https://two.test"]
    result = builder.fetch_region(MELAKA, mirrors, post=busy_then_ok, wait=waits.append)
    assert len(result["elements"]) == len(MELAKA_RESPONSE["elements"])
    assert waits == [builder.OVERPASS_RETRY_WAIT_S]
    assert used == mirrors  # the second attempt went to the other server

    def always_down(url: str, form: dict[str, str]) -> str:
        raise OSError("offline")

    with pytest.raises(OverpassError):
        builder.fetch_region(MELAKA, ["https://overpass.test"], post=always_down, wait=lambda s: None)


def test_entries_follow_the_catalog_rules() -> None:
    """Only simple hours, estimated durations by kind, unique IDs, unknown places skipped."""
    catalog_text, report_text, count = builder.build({"melaka": MELAKA_RESPONSE}, WIKIDATA, BUILT_AT)
    namespace: dict = {}
    exec(compile(catalog_text, "catalog_malaysia.py", "exec"), namespace)  # noqa: S102 - our own output
    melaka = namespace["ATTRACTIONS_BY_REGION"]["melaka"]

    # Q3 has no Wikipedia article, so it is too obscure; the best known comes first.
    assert count == 3
    assert [entry["wikidata"] for entry in melaka] == ["Q1", "Q2", "Q5"]
    fort, mosque, garden = melaka
    assert (fort["attraction_id"], fort["type"], fort["hours"], fort["visit_duration_min"]) == (
        "a-famosa", "historical", ("09:00", "18:00"), 60,
    )
    # Hours that differ by day stay unknown; the OSM name is used without an English label.
    assert mosque["hours"] is None and mosque["name"] == "Masjid Kampung Hulu"
    assert mosque["type"] == "cultural" and mosque["visit_duration_min"] == 45
    assert garden["type"] == "natural" and garden["name"] == "Melaka Botanical Garden"
    assert namespace["REGIONS"]["sabah"] == ("Sabah", "Asia/Kuching")
    assert "ODbL" in namespace["SOURCE"] and "Wikidata" in namespace["SOURCE"]
    assert namespace["BUILT_AT"] == BUILT_AT

    assert "## Melaka (3 of 4 Wikidata-linked places)" in report_text
    assert "not one daily window" in report_text
    assert "https://www.wikidata.org/wiki/Q1" in report_text


def test_a_place_on_a_border_is_kept_in_one_region_only() -> None:
    """The same Wikidata item found in two regions is listed once."""
    johor_like = {"elements": MELAKA_RESPONSE["elements"][:1]}
    catalog_text, _, count = builder.build({"johor": johor_like, "melaka": MELAKA_RESPONSE}, WIKIDATA, BUILT_AT)
    tree = ast.parse(catalog_text)
    assert tree is not None
    assert count == 3  # A Famosa once (in Johor, the first region), plus Q2 and Q5 in Melaka


def test_no_kind_of_place_crowds_out_the_rest() -> None:
    """At most 8 places of worship and 5 peaks per region; obscure places are left out."""
    def place(osm_id: int, tags: dict[str, str], sitelinks: int) -> builder.Place:
        return builder.Place("melaka", "node", osm_id, f"P{osm_id}", 2.2, 102.2, f"Q{osm_id}", tags, None, sitelinks)

    mosques = [place(n, {"amenity": "place_of_worship"}, 50 - n) for n in range(10)]
    peaks = [place(100 + n, {"natural": "peak"}, 30 - n) for n in range(7)]
    museum = place(200, {"tourism": "museum"}, 3)
    obscure = place(300, {"tourism": "museum"}, 1)
    chosen = builder.choose_places(mosques + peaks + [museum, obscure])
    kinds = [builder.kind_of(p.tags) for p in chosen]
    assert kinds.count("place_of_worship") == 8 and kinds.count("peak") == 5
    assert museum in chosen and obscure not in chosen
    assert builder.m3_type({"amenity": "animal_shelter", "tourism": "attraction"}) == "wildlife"


def test_wrong_wikidata_links_are_left_out_and_reported() -> None:
    """A link to a general idea (lower-case label) or to a person is an OSM mistake, not a famous place."""
    wikidata = {
        **WIKIDATA,
        "Q1": {"label": "rockery", "sitelinks": 40},
        "Q2": {"label": "Some Person", "sitelinks": 30, "instance_of": ["Q5"]},
    }
    catalog_text, report_text, count = builder.build({"melaka": MELAKA_RESPONSE}, wikidata, BUILT_AT)
    assert count == 1  # only the garden is left
    assert "general idea 'rockery'" in report_text and "points to a person" in report_text


def test_closed_places_and_non_visitor_features_are_dropped() -> None:
    """Old raw data may hold a bay; OSM lifecycle tags (disused:tourism) mean the place is closed."""
    response = {
        "elements": [
            {"type": "relation", "id": 1, "center": {"lat": 2.2, "lon": 102.2},
             "tags": {"name": "Some Bay", "natural": "bay", "wikidata": "Q901"}},
            {"type": "way", "id": 2, "center": {"lat": 2.2, "lon": 102.2},
             "tags": {"name": "Old Park", "historic": "yes", "disused:tourism": "theme_park", "wikidata": "Q902"}},
            {"type": "node", "id": 3, "lat": 2.2, "lon": 102.2,
             "tags": {"name": "Open Museum", "tourism": "museum", "wikidata": "Q903"}},
        ]
    }
    places = builder.places_from_response(MELAKA, response)
    assert [place.wikidata for place in places] == ["Q903"]


def test_review_decisions_are_applied_and_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    """Excluded places stay out with their reason; type and name corrections are noted."""
    monkeypatch.setattr(builder, "REVIEW_EXCLUDED", {"Q1": "not open to visitors"})
    monkeypatch.setattr(builder, "REVIEW_TYPES", {"Q5": "cultural"})
    monkeypatch.setattr(builder, "REVIEW_NAMES", {"Q5": "Better Garden Name"})
    catalog_text, report_text, count = builder.build({"melaka": MELAKA_RESPONSE}, WIKIDATA, BUILT_AT)
    module = ast.parse(catalog_text)
    assert count == 2 and "A Famosa" not in catalog_text.split("ATTRACTIONS_BY_REGION")[1]
    assert "'name': 'Better Garden Name', 'type': 'cultural'" in catalog_text
    assert module is not None
    assert "A Famosa: not open to visitors" in report_text
    assert "type set by review (OSM tags say natural)" in report_text
    assert "name set by review" in report_text


def test_review_tables_use_wikidata_ids_and_contract_types() -> None:
    """Every review decision names a Wikidata item; corrected types are contract types."""
    from app.itinerary.schemas import AttractionSnapshot

    allowed = set(AttractionSnapshot.model_fields["type"].annotation.__args__)
    for qid in [*builder.REVIEW_EXCLUDED, *builder.REVIEW_KEPT, *builder.REVIEW_TYPES, *builder.REVIEW_NAMES]:
        assert qid.startswith("Q") and qid[1:].isdigit()
    assert set(builder.REVIEW_TYPES.values()) <= allowed
    assert not set(builder.REVIEW_EXCLUDED) & (set(builder.REVIEW_TYPES) | set(builder.REVIEW_KEPT))


def test_small_peaks_need_more_wikipedias_unless_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    """A peak in 3 Wikipedias is left out unless the review keeps it; a museum in 3 stays."""
    def place(qid: str, tags: dict[str, str], sitelinks: int) -> builder.Place:
        return builder.Place("melaka", "node", int(qid[1:]), qid, 2.2, 102.2, qid, tags, None, sitelinks)

    small_peak = place("Q801", {"natural": "peak"}, 3)
    kept_peak = place("Q802", {"natural": "peak"}, 2)
    known_peak = place("Q803", {"natural": "peak"}, 4)
    museum = place("Q804", {"tourism": "museum"}, 3)
    monkeypatch.setattr(builder, "REVIEW_KEPT", {"Q802": "day hike"})
    chosen = builder.choose_places([small_peak, kept_peak, known_peak, museum])
    assert {p.wikidata for p in chosen} == {"Q802", "Q803", "Q804"}


def test_ids_are_unique_and_url_safe() -> None:
    """Accents and brackets are removed; a repeated name gets the region added."""
    assert builder.slugify("Masjid Negara (National Mosque)") == "masjid-negara-national-mosque"
    assert builder.slugify("Café Été") == "cafe-ete"
    used = {"a-famosa"}
    place = builder.places_from_response(MELAKA, MELAKA_RESPONSE)[0]
    place.english_label = "A Famosa"
    assert builder.to_entry(place, used)["attraction_id"] == "a-famosa-melaka"


def write_raw(raw: Path) -> None:
    """Saved downloads for every region (only Melaka has places)."""
    raw.mkdir(exist_ok=True)
    for region in builder.REGIONS:
        data = MELAKA_RESPONSE if region.key == "melaka" else {"elements": []}
        (raw / f"overpass-{region.key}.json").write_text(json.dumps(data), encoding="utf-8")
    (raw / "wikidata.json").write_text(json.dumps(WIKIDATA), encoding="utf-8")
    (raw / "retrieved_at.txt").write_text(BUILT_AT.isoformat(), encoding="utf-8")


def test_main_rebuilds_offline_and_reports_missing_data(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """--offline needs no network; a missing download gives exit code 1 and writes nothing."""
    raw = tmp_path / "raw"
    write_raw(raw)
    catalog = tmp_path / "catalog.py"
    report = tmp_path / "review.md"

    args = ["--raw-dir", str(raw), "--offline", "--catalog-output", str(catalog), "--report-output", str(report)]
    assert builder.main(args) == 0
    assert "a-famosa" in catalog.read_text(encoding="utf-8")
    assert report.exists()

    (raw / "wikidata.json").unlink()
    catalog.unlink()
    assert builder.main(args) == 1
    assert "Nothing was written" in capsys.readouterr().err
    assert not catalog.exists()


def test_download_resumes_and_keeps_finished_regions(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Regions already saved are not downloaded again; new ones are saved one by one."""
    raw = tmp_path / "raw"
    write_raw(raw)
    (raw / "overpass-melaka.json").unlink()
    (raw / "wikidata.json").unlink()
    fetched: list[str] = []

    def fake_fetch(region: builder.Region, urls: list[str]) -> dict:
        fetched.append(region.key)
        return MELAKA_RESPONSE

    monkeypatch.setattr(builder, "fetch_region", fake_fetch)
    monkeypatch.setattr(builder, "fetch_wikidata", lambda ids: {qid: WIKIDATA.get(qid, {}) for qid in ids})
    builder.download(raw, ["https://overpass.test"])
    assert fetched == ["melaka"]
    assert json.loads((raw / "wikidata.json").read_text(encoding="utf-8"))["Q1"]["sitelinks"] == 30
    assert (raw / "retrieved_at.txt").read_text(encoding="utf-8").startswith("2026-12-07")
