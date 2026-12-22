"""Tests for scripts/osm_extract.py: the pure parts (no extract file, no osmium needed)."""

import pytest

from scripts import osm_extract

# A square "state" from (0, 0) to (10, 10) with a square hole from (4, 4) to (6, 6).
OUTER = [(0.0, 0.0), (0.0, 10.0), (10.0, 10.0), (10.0, 0.0)]
HOLE = [(4.0, 4.0), (4.0, 6.0), (6.0, 6.0), (6.0, 4.0)]


@pytest.mark.parametrize(
    ("lat", "lng", "inside"),
    [(1, 1, True), (9.9, 5, True), (5, 5, False), (11, 5, False), (-1, -1, False), (5, 10.5, False)],
)
def test_point_in_polygon_respects_holes(lat: float, lng: float, inside: bool) -> None:
    """Even-odd rule: inside the outer ring and outside the hole."""
    assert osm_extract.point_in_rings(lat, lng, [OUTER, HOLE]) is inside


def test_regions_are_found_by_boundary() -> None:
    """The first region whose boundary contains the point wins; outside every region is None."""
    west = osm_extract.make_shape("MY-01", [OUTER])
    east = osm_extract.make_shape("MY-02", [[(0.0, 20.0), (0.0, 30.0), (10.0, 30.0), (10.0, 20.0)]])
    assert (west.south, west.west, west.north, west.east) == (0.0, 0.0, 10.0, 10.0)
    assert osm_extract.find_region(5, 25, [west, east]) == "MY-02"
    assert osm_extract.find_region(5, 15, [west, east]) is None


@pytest.mark.parametrize(
    ("tags", "wanted"),
    [
        ({"name": "Museum", "wikidata": "Q1", "tourism": "museum"}, True),
        ({"name": "Old wall", "wikidata": "Q1", "historic": "yes"}, True),
        ({"name": "Falls", "wikidata": "Q1", "waterway": "waterfall"}, True),
        ({"name": "Hotel", "wikidata": "Q1", "tourism": "hotel"}, False),
        ({"name": "Museum", "tourism": "museum"}, False),  # no Wikidata link
        ({"wikidata": "Q1", "tourism": "museum"}, False),  # no name
    ],
)
def test_visitor_places_match_the_overpass_selectors(tags: dict[str, str], wanted: bool) -> None:
    """The same places as the Overpass query: named, Wikidata-linked visitor places."""
    assert osm_extract.is_visitor_place(tags) is wanted


def test_elements_have_the_overpass_shape() -> None:
    """Nodes carry lat/lon, ways and relations a center, so the builder reads both sources alike."""
    assert osm_extract.element("node", 1, (2.0, 3.0), {"a": "b"}) == {
        "type": "node", "id": 1, "lat": 2.0, "lon": 3.0, "tags": {"a": "b"}
    }
    assert osm_extract.element("way", 2, (2.0, 3.0), {})["center"] == {"lat": 2.0, "lon": 3.0}
    assert osm_extract.average_point([(0, 0), (2, 4)]) == (1, 2)
    assert osm_extract.average_point([]) is None


def test_boundary_ways_are_stitched_into_rings() -> None:
    """Ways join at shared end nodes (also when one runs backwards); a gap still closes the ring."""
    a, b, c, d = (1, (0.0, 0.0)), (2, (0.0, 10.0)), (3, (10.0, 10.0)), (4, (10.0, 0.0))
    square = osm_extract.stitch_rings([[a, b], [c, b], [c, d, a]])
    assert square == [[(0.0, 0.0), (0.0, 10.0), (10.0, 10.0), (10.0, 0.0), (0.0, 0.0)]]
    assert osm_extract.point_in_rings(5, 5, square)

    with_gap = osm_extract.stitch_rings([[a, b], [c, d]])
    assert len(with_gap) == 2
    assert osm_extract.stitch_rings([[a]]) == []
