"""Draft attraction data for the M3 catalog from OpenStreetMap (offline helper).

Run from the backend/ folder:

    python -m scripts.import_osm_attractions --output osm-penang-review.json
    python -m scripts.import_osm_attractions --input saved-overpass.json --output review.json

What it does:

1. Asks the Overpass API for named tourist places in the Penang area
   (or reads a saved Overpass response with --input, so no network is needed).
2. Turns each OSM element into a candidate: name, coordinates, M3 attraction
   type, and opening hours. Hours are only filled in when OSM gives one simple
   window that is the same every day ("09:00-17:00" or "Mo-Su 09:00-17:00").
   Anything else (different days, split hours, "sunrise-sunset", ...) stays
   None, which M3 shows as "unavailable". Hours are never guessed.
3. Matches the candidates to the existing entries of app/itinerary/catalog_data.py
   by name and distance, and writes a JSON review report:
   - "matches": catalog entries with the OSM place that looks the same, and
     whether OSM suggests different coordinates or hours;
   - "unmatched_catalog_entries": catalog entries OSM did not find;
   - "new_candidates": OSM places that are not in the catalog yet.

It never edits catalog_data.py. A teammate reviews the report, copies the
facts that are right into catalog_data.py by hand, and updates
CATALOG_VERIFIED_AT and CATALOG_SOURCE.

Licence: OpenStreetMap data is © OpenStreetMap contributors and available
under the Open Database License (ODbL 1.0). When OSM facts go into the
catalog, CATALOG_SOURCE must say so, e.g.
"... incl. © OpenStreetMap contributors (ODbL)".

This is an offline data tool run by a developer, not part of the running
backend, so it talks to Overpass directly instead of through app.integrations.
It sends no API key and no user data.
"""

import argparse
import json
import math
import os
import re
import sys
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass
from datetime import datetime, time, timezone
from pathlib import Path
from typing import Any

from app.itinerary import catalog_data

# The public Overpass instance. Override with --overpass-url or OVERPASS_URL,
# e.g. to use another instance or a local one.
DEFAULT_OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "TAOAS-catalog-import/0.1 (offline catalog review tool)"
REQUEST_TIMEOUT_S = 120

OSM_SOURCE = "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)"

# Penang Island and Seberang Perai: (south, west, north, east).
AREAS: dict[str, tuple[float, float, float, float]] = {
    "penang": (5.12, 100.17, 5.60, 100.56),
}

# A catalog entry and an OSM place this close (metres) with similar names are
# the same place. Areas (ways, relations) are measured from their centre, which
# can be far from the catalog point of a big park, so they get more room.
MATCH_DISTANCE_M = {"node": 400, "way": 2000, "relation": 2000}
# Share of the shorter name's words that must agree (0..1) for a match.
MATCH_NAME_SCORE = 0.6

# Words that say nothing about which place it is; they are ignored.
STOP_WORDS = {"the", "of", "and", "a", "an", "at", "in", "by", "penang", "pulau", "pinang", "george", "town"}

# Malay words in OSM names -> the English word used in the catalog.
SYNONYMS = {
    "pasar": "market",
    "masjid": "mosque",
    "kuil": "temple",
    "tokong": "temple",
    "pantai": "beach",
    "bukit": "hill",
    "taman": "park",
    "jeti": "jetty",
    "muzium": "museum",
    "kota": "fort",
    "medan": "centre",
}

# Words that many different places share ("Street Art", "Hill", "San Tong" in
# clan-house names). Two names that only share such words are not a match.
GENERIC_WORDS = {
    "art", "beach", "centre", "center", "clan", "court", "food", "fort", "gallery", "garden",
    "gardens", "hall", "hawker", "hill", "house", "jetty", "jetties", "kongsi", "market",
    "mansion", "mosque", "museum", "park", "san", "square", "street", "temple", "tong",
}

# Simple opening hours: "09:00-17:00", "Mo-Su 9:00-17:00", "Mo-Su,PH 09:00-17:00", "24/7".
SIMPLE_HOURS = re.compile(r"^(?:Mo-Su(?:,\s*PH)?\s+)?(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$")


class OverpassError(Exception):
    """Overpass answered, but not with usable data (busy, broken or timed out)."""


@dataclass
class Candidate:
    """One OSM place, already converted to M3 terms."""

    osm_type: str
    osm_id: int
    name: str
    type: str
    lat: float
    lng: float
    hours: tuple[str, str] | None
    opening_hours_raw: str | None
    wikidata: str | None
    website: str | None

    @property
    def osm_url(self) -> str:
        """Link to the element on openstreetmap.org, for the reviewer."""
        return f"https://www.openstreetmap.org/{self.osm_type}/{self.osm_id}"


def build_query(bbox: tuple[float, float, float, float]) -> str:
    """The Overpass QL query for named tourist places inside a bounding box."""
    south, west, north, east = bbox
    box = f"({south},{west},{north},{east})"
    selectors = [
        '["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|aquarium|theme_park)$"]',
        '["historic"~"^(fort|castle|monument|memorial|building|heritage|ruins)$"]',
        '["leisure"~"^(nature_reserve|park|garden)$"]["tourism"]',
        '["historic"]["wikidata"]',
        '["boundary"="national_park"]',
        '["boundary"="protected_area"]["tourism"]',
        '["boundary"="protected_area"]["wikidata"]',
        '["leisure"="nature_reserve"]["wikidata"]',
        '["natural"~"^(beach|peak)$"]',
        '["amenity"="place_of_worship"]["tourism"]',
        '["amenity"="place_of_worship"]["wikidata"]',
        '["amenity"="marketplace"]',
        '["amenity"="food_court"]["name"~"hawker",i]',
    ]
    lines = [f'  nwr{selector}["name"]{box};' for selector in selectors]
    return "[out:json][timeout:90];\n(\n" + "\n".join(lines) + "\n);\nout center tags;"


def read_overpass_answer(text: str) -> dict:
    """Parse an Overpass answer, or raise OverpassError with a readable reason.

    Overpass reports many errors as an HTML page (with HTTP 200), and a query
    that ran out of time as JSON with a "remark" and possibly missing elements.
    Neither may be mistaken for "OSM has no places here".
    """
    try:
        data = json.loads(text)
    except ValueError:
        plain = " ".join(re.sub(r"<[^>]+>", " ", text).split())
        raise OverpassError(f"not a JSON answer: {plain[-300:]}") from None
    if not isinstance(data, dict) or "elements" not in data:
        raise OverpassError("the answer has no elements list")
    remark = data.get("remark")
    if remark and ("error" in remark.lower() or "timed out" in remark.lower()):
        raise OverpassError(f"the query did not finish: {remark}")
    return data


def fetch_overpass(query: str, url: str) -> dict:
    """Send the query to Overpass and return the parsed JSON response."""
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    request = urllib.request.Request(url, data=body, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_S) as response:
        return read_overpass_answer(response.read().decode("utf-8"))


def parse_simple_hours(raw: str | None) -> tuple[time, time] | None:
    """Return (open, close) for one same-every-day window, otherwise None.

    "24/7" becomes 00:00-23:59. Overnight windows, several windows, day lists
    and words such as "sunrise" are not simple and return None.
    """
    if raw is None:
        return None
    text = raw.strip()
    if text == "24/7":
        return time(0, 0), time(23, 59)
    found = SIMPLE_HOURS.match(text)
    if found is None:
        return None
    open_h, open_m, close_h, close_m = (int(part) for part in found.groups())
    if close_h == 24 and close_m == 0:
        close_h, close_m = 23, 59
    if open_h > 23 or close_h > 23 or open_m > 59 or close_m > 59:
        return None
    opening, closing = time(open_h, open_m), time(close_h, close_m)
    if closing <= opening:
        return None  # Past midnight: one same-day window cannot describe it.
    return opening, closing


def attraction_type(tags: dict[str, str]) -> str:
    """Map OSM tags to an M3 AttractionType."""
    tourism = tags.get("tourism", "")
    if tourism in {"zoo", "aquarium"}:
        return "wildlife"
    if tags.get("boundary") in {"national_park", "protected_area"}:
        return "protected_area"
    if tags.get("amenity") in {"marketplace", "food_court"}:
        return "market"
    if tags.get("amenity") == "place_of_worship" or "religion" in tags:
        return "cultural"
    if tourism in {"museum", "gallery"} or "historic" in tags:
        return "historical"
    if tourism == "viewpoint" or "leisure" in tags or "natural" in tags:
        return "natural"
    if tourism == "attraction":
        return "cultural"
    return "other"


def to_candidate(element: dict) -> Candidate | None:
    """Convert one Overpass element; None when it has no name or no position."""
    tags = element.get("tags", {})
    name = tags.get("name:en") or tags.get("name")
    if element.get("type") == "node":
        lat, lng = element.get("lat"), element.get("lon")
    else:
        center = element.get("center", {})
        lat, lng = center.get("lat"), center.get("lon")
    if not name or lat is None or lng is None:
        return None
    raw_hours = tags.get("opening_hours")
    hours = parse_simple_hours(raw_hours)
    return Candidate(
        osm_type=element["type"],
        osm_id=element["id"],
        name=name,
        type=attraction_type(tags),
        lat=round(lat, 6),
        lng=round(lng, 6),
        hours=(hours[0].strftime("%H:%M"), hours[1].strftime("%H:%M")) if hours else None,
        opening_hours_raw=raw_hours,
        wikidata=tags.get("wikidata"),
        website=tags.get("website") or tags.get("contact:website"),
    )


def candidates_from_response(response: dict) -> list[Candidate]:
    """All usable candidates of an Overpass response, without duplicates, sorted by name."""
    seen: set[tuple[str, int]] = set()
    candidates = []
    for element in response.get("elements", []):
        candidate = to_candidate(element)
        if candidate is None or (candidate.osm_type, candidate.osm_id) in seen:
            continue
        seen.add((candidate.osm_type, candidate.osm_id))
        candidates.append(candidate)
    return sorted(candidates, key=lambda item: (item.name.lower(), item.osm_type, item.osm_id))


def distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in metres."""
    earth_radius_m = 6_371_000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * earth_radius_m * math.asin(math.sqrt(a))


def name_words(name: str) -> set[str]:
    """Meaningful lower-case words of a name, Malay words translated.

    "Pasar Chowrasta" -> {"market", "chowrasta"}.
    """
    words = re.findall(r"[a-z0-9]+", name.lower())
    return {SYNONYMS.get(word, word) for word in words if word not in STOP_WORDS}


def name_variants(name: str) -> list[str]:
    """The whole name, the part outside brackets, and the part inside them.

    "Penang Hill (Bukit Bendera)" -> ["Penang Hill (Bukit Bendera)", "Penang Hill", "Bukit Bendera"].
    """
    variants = [name]
    inside = re.findall(r"\(([^)]*)\)", name)
    outside = re.sub(r"\([^)]*\)", " ", name).strip()
    if inside:
        variants.append(outside)
        variants.extend(inside)
    return variants


def name_score(first: str, second: str) -> float:
    """How alike two names are (0..1): the share of the shorter name's words found in the other.

    The names must share at least one distinctive word: two places that only
    have "Street Art" or "Hill" in common are different places.
    """
    first_words, second_words = name_words(first), name_words(second)
    if not first_words or not second_words:
        return 0.0
    shared = first_words & second_words
    if not shared - GENERIC_WORDS:
        return 0.0
    return len(shared) / min(len(first_words), len(second_words))


def catalog_name_score(catalog_name: str, osm_name: str) -> float:
    """The best name_score of any variant of the catalog name."""
    return max(name_score(variant, osm_name) for variant in name_variants(catalog_name))


def best_match(entry: dict, candidates: list[Candidate]) -> tuple[Candidate, float] | None:
    """The candidate with the most similar name (then the closest), and its distance.

    None when no candidate is near enough with a similar enough name.
    """
    best_key: tuple[float, float] | None = None
    best: tuple[Candidate, float] | None = None
    for candidate in candidates:
        distance = distance_m(entry["lat"], entry["lng"], candidate.lat, candidate.lng)
        if distance > MATCH_DISTANCE_M.get(candidate.osm_type, MATCH_DISTANCE_M["node"]):
            continue
        score = catalog_name_score(entry["name"], candidate.name)
        if score < MATCH_NAME_SCORE:
            continue
        key = (-score, distance)
        if best_key is None or key < best_key:
            best_key, best = key, (candidate, distance)
    return best


def _catalog_hours(entry: dict) -> list[str] | None:
    """The catalog entry's hours as ["HH:MM", "HH:MM"], or None."""
    hours = entry["hours"]
    if hours is None:
        return None
    return [hours[0].strftime("%H:%M"), hours[1].strftime("%H:%M")]


def build_report(
    catalog_entries: list[dict], candidates: list[Candidate], retrieved_at: datetime, area: str
) -> dict[str, Any]:
    """Compare the catalog with the OSM candidates; the result is plain JSON data."""
    matches = []
    unmatched = []
    used: set[tuple[str, int]] = set()
    for entry in catalog_entries:
        found = best_match(entry, candidates)
        if found is None:
            unmatched.append({"attraction_id": entry["attraction_id"], "name": entry["name"]})
            continue
        candidate, distance = found
        used.add((candidate.osm_type, candidate.osm_id))
        osm_hours = list(candidate.hours) if candidate.hours else None
        catalog_hours = _catalog_hours(entry)
        matches.append(
            {
                "attraction_id": entry["attraction_id"],
                "catalog_name": entry["name"],
                "osm_name": candidate.name,
                "osm_url": candidate.osm_url,
                "distance_m": round(distance),
                "catalog_hours": catalog_hours,
                "osm_hours": osm_hours,
                "osm_opening_hours_raw": candidate.opening_hours_raw,
                # Only a clear OSM window that differs from the catalog is worth a look.
                "hours_differ": osm_hours is not None and osm_hours != catalog_hours,
                "catalog_type": entry["type"],
                "osm_type": candidate.type,
                "wikidata": candidate.wikidata,
            }
        )
    new_candidates = [
        {**asdict(candidate), "osm_url": candidate.osm_url}
        for candidate in candidates
        if (candidate.osm_type, candidate.osm_id) not in used
    ]
    return {
        "area": area,
        "source": OSM_SOURCE,
        "retrieved_at": retrieved_at.isoformat(),
        "note": "Draft for team review. Nothing here is in the catalog until copied into "
        "app/itinerary/catalog_data.py by hand.",
        "matches": matches,
        "unmatched_catalog_entries": unmatched,
        "new_candidates": new_candidates,
    }


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point; returns the process exit code."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--area", choices=sorted(AREAS), default="penang")
    parser.add_argument("--output", type=Path, required=True, help="Where to write the review JSON")
    parser.add_argument("--input", type=Path, help="Use a saved Overpass JSON response instead of the network")
    parser.add_argument("--save-response", type=Path, help="Also save the raw Overpass response here")
    parser.add_argument(
        "--overpass-url", default=os.environ.get("OVERPASS_URL", DEFAULT_OVERPASS_URL), help="Overpass endpoint"
    )
    args = parser.parse_args(argv)

    if args.input is not None:
        try:
            response = read_overpass_answer(args.input.read_text(encoding="utf-8"))
        except OverpassError as error:
            print(f"{args.input} is not a usable Overpass response: {error}", file=sys.stderr)
            return 1
        retrieved_at = datetime.fromtimestamp(args.input.stat().st_mtime, tz=timezone.utc)
    else:
        try:
            response = fetch_overpass(build_query(AREAS[args.area]), args.overpass_url)
        except OSError as error:  # URLError and timeouts are OSErrors.
            print(f"Could not reach Overpass at {args.overpass_url}: {error}", file=sys.stderr)
            return 1
        except OverpassError as error:
            print(f"Overpass at {args.overpass_url} gave no usable data: {error}", file=sys.stderr)
            print("Try again later or use another instance with --overpass-url.", file=sys.stderr)
            return 1
        retrieved_at = datetime.now(timezone.utc)
        if args.save_response is not None:
            args.save_response.write_text(json.dumps(response, ensure_ascii=False), encoding="utf-8")

    candidates = candidates_from_response(response)
    catalog_entries = catalog_data.PENANG_ATTRACTIONS if args.area == "penang" else []
    report = build_report(catalog_entries, candidates, retrieved_at, args.area)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"{len(report['matches'])} catalog entries matched, "
        f"{sum(match['hours_differ'] for match in report['matches'])} with different hours, "
        f"{len(report['unmatched_catalog_entries'])} not found, "
        f"{len(report['new_candidates'])} new candidates -> {args.output}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
