"""Read an OpenStreetMap extract file (.osm.pbf) for the M3 catalog builder.

Used by `python -m scripts.build_malaysia_catalog --from-pbf FILE` when the
public Overpass servers are busy or down. Geofabrik publishes a daily extract
of the same OpenStreetMap data, e.g.
https://download.geofabrik.de/asia/malaysia-singapore-brunei-latest.osm.pbf

What it does:

1. Pass 1 reads the boundaries of the Malaysian states and federal
   territories (admin_level=4 with an ISO3166-2 code such as MY-04) and
   joins their boundary ways into rings.
2. Pass 2 reads every named place with a Wikidata link that matches the same
   visitor selectors as the Overpass query, and works out its position
   (a node's location, or the average of a way's or area's points).
3. Each place is put into the region whose boundary contains it (point in
   polygon, even-odd rule). Places outside Malaysia (Singapore, Brunei) are
   left out.

The result has the same shape as an Overpass answer, so the builder treats
both sources the same way. Needs the "osmium" package (pyosmium), a developer
tool only: the running backend never imports this file.
"""

from collections.abc import Iterable
from dataclasses import dataclass

Point = tuple[float, float]  # (lat, lng)
Ring = list[Point]

# The visitor-place selectors of the Overpass query, as (tag, allowed values or None for any).
VISITOR_TAGS: list[tuple[str, set[str] | None]] = [
    ("tourism", {"attraction", "museum", "gallery", "viewpoint", "zoo", "aquarium", "theme_park"}),
    ("historic", None),
    ("boundary", {"national_park", "protected_area"}),
    ("leisure", {"nature_reserve", "park", "garden"}),
    ("natural", {"beach", "peak", "cave_entrance", "waterfall"}),
    ("waterway", {"waterfall"}),
    ("amenity", {"place_of_worship", "marketplace"}),
]


@dataclass
class RegionShape:
    """The boundary of one region: all its rings, with a bounding box for a quick first check."""

    iso_code: str
    rings: list[Ring]
    south: float
    west: float
    north: float
    east: float

    def contains(self, lat: float, lng: float) -> bool:
        """True when the point is inside the boundary."""
        if not (self.south <= lat <= self.north and self.west <= lng <= self.east):
            return False
        return point_in_rings(lat, lng, self.rings)


def is_visitor_place(tags: dict[str, str]) -> bool:
    """True for a named, Wikidata-linked place that the Overpass query would also return."""
    if not tags.get("name") or not tags.get("wikidata"):
        return False
    for key, allowed in VISITOR_TAGS:
        value = tags.get(key)
        if value is not None and (allowed is None or value in allowed):
            return True
    return False


def point_in_rings(lat: float, lng: float, rings: list[Ring]) -> bool:
    """Even-odd rule over all rings: inside an outer ring and not inside a hole.

    A horizontal ray from the point crosses the boundary an odd number of
    times exactly when the point is inside.
    """
    inside = False
    for ring in rings:
        count = len(ring)
        for index in range(count):
            lat1, lng1 = ring[index]
            lat2, lng2 = ring[(index + 1) % count]
            if (lat1 > lat) != (lat2 > lat):
                crossing_lng = lng1 + (lat - lat1) * (lng2 - lng1) / (lat2 - lat1)
                if lng < crossing_lng:
                    inside = not inside
    return inside


def make_shape(iso_code: str, rings: list[Ring]) -> RegionShape:
    """A RegionShape with its bounding box."""
    points = [point for ring in rings for point in ring]
    return RegionShape(
        iso_code=iso_code,
        rings=rings,
        south=min(lat for lat, _ in points),
        west=min(lng for _, lng in points),
        north=max(lat for lat, _ in points),
        east=max(lng for _, lng in points),
    )


def average_point(points: Iterable[Point]) -> Point | None:
    """The average of some points, or None when there are none."""
    collected = list(points)
    if not collected:
        return None
    return (
        sum(lat for lat, _ in collected) / len(collected),
        sum(lng for _, lng in collected) / len(collected),
    )


def find_region(lat: float, lng: float, shapes: list[RegionShape]) -> str | None:
    """The ISO code of the first region that contains the point, or None."""
    for shape in shapes:
        if shape.contains(lat, lng):
            return shape.iso_code
    return None


def element(osm_type: str, osm_id: int, point: Point, tags: dict[str, str]) -> dict:
    """An Overpass-style element: nodes have lat/lon, ways and relations a center."""
    lat, lng = point
    if osm_type == "node":
        return {"type": "node", "id": osm_id, "lat": lat, "lon": lng, "tags": tags}
    return {"type": osm_type, "id": osm_id, "center": {"lat": lat, "lon": lng}, "tags": tags}


# ---------- Reading the file (needs pyosmium) ----------


def _ring_points(ring) -> Ring:
    """The (lat, lng) points of an osmium ring."""
    return [(node.location.lat, node.location.lon) for node in ring]


def stitch_rings(ways: list[list[tuple[int, Point]]]) -> list[Ring]:
    """Join boundary ways end to end into rings.

    Each way is a list of (node id, point). Ways are joined where they share
    an end node, turned around when needed. A ring that cannot be closed (a
    gap in the data) is closed with a straight line, which the even-odd rule
    tolerates; this is more forgiving than osmium's strict area assembly,
    which drops the whole boundary on one small error.
    """
    unused = [way for way in ways if len(way) >= 2]
    rings: list[Ring] = []
    while unused:
        ring = list(unused.pop(0))
        while ring[0][0] != ring[-1][0]:
            end_id = ring[-1][0]
            for index, way in enumerate(unused):
                if way[0][0] == end_id:
                    ring.extend(way[1:])
                elif way[-1][0] == end_id:
                    ring.extend(list(reversed(way))[1:])
                else:
                    continue
                unused.pop(index)
                break
            else:
                break  # A gap: no way continues here.
        rings.append([point for _, point in ring])
    return rings


def read_region_shapes(pbf_path: str, iso_codes: set[str]) -> list[RegionShape]:
    """Pass 1: the boundaries of the wanted regions (ISO3166-2 codes).

    Reads the boundary relations, then the points of their member ways, and
    stitches outer and inner ways into rings (the even-odd rule needs no roles).
    """
    import osmium

    member_ways: dict[str, list[int]] = {}
    relations = osmium.FileProcessor(pbf_path, osmium.osm.RELATION).with_filter(
        osmium.filter.TagFilter(("admin_level", "4"))
    )
    for relation in relations:
        code = relation.tags.get("ISO3166-2")
        if code in iso_codes and relation.tags.get("boundary") == "administrative":
            member_ways[code] = [
                member.ref for member in relation.members if member.type == "w" and member.role in {"outer", "inner"}
            ]

    wanted = {way_id for way_ids in member_ways.values() for way_id in way_ids}
    way_points: dict[int, list[tuple[int, Point]]] = {}
    for way in osmium.FileProcessor(pbf_path, osmium.osm.NODE | osmium.osm.WAY).with_locations():
        if way.is_way() and way.id in wanted:
            way_points[way.id] = [
                (node.ref, (node.location.lat, node.location.lon)) for node in way.nodes if node.location.valid()
            ]

    shapes = []
    for code, way_ids in member_ways.items():
        rings = stitch_rings([way_points[way_id] for way_id in way_ids if way_id in way_points])
        if rings:
            shapes.append(make_shape(code, rings))
    return shapes


def read_visitor_places(pbf_path: str) -> list[tuple[str, int, Point, dict[str, str]]]:
    """Pass 2: (OSM type, OSM id, position, tags) of every visitor place.

    Closed ways are read as ways (average of their points); multipolygon
    relations are read through their assembled area.
    """
    import osmium

    places: list[tuple[str, int, Point, dict[str, str]]] = []
    processor = (
        osmium.FileProcessor(pbf_path)
        .with_locations()
        .with_areas(osmium.filter.KeyFilter("wikidata"))
        .with_filter(osmium.filter.KeyFilter("wikidata"))
    )
    for obj in processor:
        tags = {tag.k: tag.v for tag in obj.tags}
        if not is_visitor_place(tags):
            continue
        if obj.is_node():
            if obj.location.valid():
                places.append(("node", obj.id, (obj.location.lat, obj.location.lon), tags))
        elif obj.is_way():
            point = average_point(
                (node.location.lat, node.location.lon) for node in obj.nodes if node.location.valid()
            )
            if point is not None:
                places.append(("way", obj.id, point, tags))
        elif obj.is_area() and not obj.from_way():
            point = average_point(p for outer in obj.outer_rings() for p in _ring_points(outer))
            if point is not None:
                places.append(("relation", obj.orig_id(), point, tags))
    return places


def extract_regions(pbf_path: str, iso_codes: set[str]) -> dict[str, dict]:
    """ISO code -> Overpass-style answer {"elements": [...]} for every wanted region."""
    shapes = read_region_shapes(pbf_path, iso_codes)
    missing = iso_codes - {shape.iso_code for shape in shapes}
    if missing:
        raise ValueError(f"the extract has no boundary for {', '.join(sorted(missing))}")
    answers: dict[str, dict] = {code: {"elements": []} for code in iso_codes}
    for osm_type, osm_id, point, tags in read_visitor_places(pbf_path):
        code = find_region(point[0], point[1], shapes)
        if code is not None:
            answers[code]["elements"].append(element(osm_type, osm_id, point, tags))
    return answers


def extract_timestamp(pbf_path: str) -> str | None:
    """The data date written in the file header by Geofabrik (ISO text), if any."""
    import osmium

    reader = osmium.io.Reader(pbf_path, osmium.osm.osm_entity_bits.NOTHING)
    try:
        return reader.header().get("osmosis_replication_timestamp") or None
    finally:
        reader.close()
