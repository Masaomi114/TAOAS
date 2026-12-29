"""Read the M3 attraction catalog and the destination directory.

Two data files feed it:

- catalog_data.py: the hand-checked Penang catalog, hand-checked regional
  supplements (CURATED_ATTRACTIONS_BY_REGION) and DESTINATION_AREAS, the list
  of destination names M3 understands (states, cities, islands);
- catalog_malaysia.py: the other states and federal territories, generated
  from OpenStreetMap and Wikidata by scripts/build_malaysia_catalog.py.

This file turns entries into the public AttractionSnapshot model, so every
attraction always carries its own source, retrieval time and an explicitly
marked visit-duration estimate.
"""

import math
from datetime import datetime, time

from app.itinerary import catalog_data, catalog_malaysia
from app.itinerary.catalog_data import DestinationArea
from app.itinerary.schemas import AttractionSnapshot, DurationEstimate, OpeningHoursSnapshot

PENANG = "penang"
EARTH_RADIUS_KM = 6371.0


def normalize_destination(destination: str) -> str:
    """Turn "Penang, Malaysia " into "penang" so catalog lookups are forgiving.

    Only the part before the first comma is used, in lower case, with single spaces.
    """
    return " ".join(destination.split(",")[0].lower().split())


def find_area(destination: str) -> DestinationArea | None:
    """The catalog area of a destination name, or None when M3 does not know it."""
    return catalog_data.DESTINATION_AREAS.get(normalize_destination(destination))


def same_destination(first: str, second: str) -> bool:
    """True when two destination names point to the same catalog area (e.g. 'Pulau Pinang' and 'Penang')."""
    area_a = find_area(first)
    area_b = find_area(second)
    if area_a is not None and area_b is not None:
        return area_a == area_b
    return normalize_destination(first) == normalize_destination(second)


def resolve_timezone(destination: str) -> str | None:
    """Return the IANA timezone of a supported Malaysian destination, or None."""
    area = find_area(destination)
    if area is None:
        return None
    if area.region == PENANG:
        return catalog_data.PENANG_TIMEZONE
    return catalog_malaysia.REGIONS[area.region][1]


def catalog_revision() -> str:
    """Changes whenever either data file is updated (used to expire page cursors)."""
    return f"{catalog_data.CATALOG_VERIFIED_AT.isoformat()}|{catalog_malaysia.BUILT_AT.isoformat()}"


def distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two points (haversine formula)."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def _as_time(value: time | str) -> time:
    """Hours are time objects in catalog_data.py and "HH:MM" strings in the generated file."""
    return value if isinstance(value, time) else time.fromisoformat(value)


def _provenance(curated: bool) -> tuple[str, datetime, str]:
    """(source, retrieved_at, visit-duration source) of a curated or generated entry."""
    if curated:
        return (
            catalog_data.CATALOG_SOURCE,
            catalog_data.CATALOG_VERIFIED_AT,
            catalog_data.VISIT_DURATION_SOURCE,
        )
    return catalog_malaysia.SOURCE, catalog_malaysia.BUILT_AT, catalog_malaysia.VISIT_DURATION_SOURCE


def _to_snapshot(entry: dict, region: str, *, curated: bool | None = None) -> AttractionSnapshot:
    """Build the public model for one catalog entry."""
    is_curated = (region == PENANG) if curated is None else curated
    source, retrieved_at, duration_source = _provenance(is_curated)
    hours = entry["hours"]
    opening_hours = None
    if hours is not None:
        opening_hours = OpeningHoursSnapshot(open_time=_as_time(hours[0]), close_time=_as_time(hours[1]))
    return AttractionSnapshot(
        attraction_id=entry["attraction_id"],
        name=entry["name"],
        type=entry["type"],
        lat=entry["lat"],
        lng=entry["lng"],
        opening_hours=opening_hours,
        opening_hours_status="available" if opening_hours is not None else "unavailable",
        visit_duration_min=entry["visit_duration_min"],
        source=source,
        retrieved_at=retrieved_at,
        visit_duration_estimate=DurationEstimate(
            minutes=entry["visit_duration_min"],
            source=duration_source,
            retrieved_at=retrieved_at,
        ),
    )


def _region_entries_with_origin(region: str) -> list[tuple[dict, bool]]:
    """Every (raw entry, is_curated) of one region, without duplicate IDs."""
    if region == PENANG:
        return [(entry, True) for entry in catalog_data.PENANG_ATTRACTIONS]
    curated = catalog_data.CURATED_ATTRACTIONS_BY_REGION.get(region, [])
    seen_ids = {entry["attraction_id"] for entry in curated}
    combined = [(entry, True) for entry in curated]
    for entry in catalog_malaysia.ATTRACTIONS_BY_REGION.get(region, []):
        if entry["attraction_id"] not in seen_ids:
            combined.append((entry, False))
            seen_ids.add(entry["attraction_id"])
    return combined


def _entries_for(destination: str) -> tuple[str, list[tuple[dict, bool]]]:
    """(region, (raw entry, is_curated) pairs) for a destination; a city gets nearby ones.

    A city with fewer than MIN_LOCAL_ATTRACTIONS nearby gets its whole region,
    so a traveller is never left with an almost empty list.
    """
    area = find_area(destination)
    if area is None:
        return "", []
    entries = _region_entries_with_origin(area.region)
    if area.center is None or area.radius_km is None:
        return area.region, entries
    lat, lng = area.center
    nearby = [
        (entry, is_curated)
        for entry, is_curated in entries
        if distance_km(lat, lng, entry["lat"], entry["lng"]) <= area.radius_km
    ]
    if len(nearby) < catalog_data.MIN_LOCAL_ATTRACTIONS:
        return area.region, entries
    return area.region, nearby


def list_attractions(destination: str) -> list[AttractionSnapshot]:
    """Return every attraction of a destination, sorted by (name, attraction_id).

    Names are compared in lower case so the order does not depend on capitals.
    """
    region, entries = _entries_for(destination)
    attractions = [_to_snapshot(entry, region, curated=is_curated) for entry, is_curated in entries]
    return sorted(attractions, key=lambda item: (item.name.lower(), item.attraction_id))


def find_entry(destination: str, attraction_id: str) -> tuple[str, dict, bool] | None:
    """(region, raw entry, is_curated) of one attraction of this destination, or None."""
    region, entries = _entries_for(destination)
    for entry, is_curated in entries:
        if entry["attraction_id"] == attraction_id:
            return region, entry, is_curated
    return None


def find_attraction(destination: str, attraction_id: str) -> AttractionSnapshot | None:
    """Return one attraction of this destination, or None if it is not in the catalog."""
    found = find_entry(destination, attraction_id)
    return _to_snapshot(found[1], found[0], curated=found[2]) if found else None


def osm_tags(destination: str, attraction_id: str) -> dict[str, str]:
    """The kept OpenStreetMap tags of an attraction (empty for hand-checked or unknown ones)."""
    found = find_entry(destination, attraction_id)
    return dict(found[1].get("osm_tags", {})) if found else {}


def attraction_tags(destination: str, attraction_id: str) -> list[str]:
    """Return the interest tags of an attraction (empty if it is unknown)."""
    found = find_entry(destination, attraction_id)
    return list(found[1]["tags"]) if found else []
