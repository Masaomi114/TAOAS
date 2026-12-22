"""Build the nationwide M3 attraction catalog from OpenStreetMap and Wikidata.

Run from the backend/ folder (needs internet, takes a few minutes):

    python -m scripts.build_malaysia_catalog                      # downloads into ./catalog-raw
    python -m scripts.build_malaysia_catalog --raw-dir raw/       # resume or reuse a download
    python -m scripts.build_malaysia_catalog --raw-dir raw/ --offline   # rebuild without network

Downloads are saved region by region, so if Overpass is busy and the run
stops, running the same command again continues where it stopped.

When Overpass is down, use a Geofabrik extract of the same OSM data instead
(needs the developer-only package "osmium": pip install osmium):

    python -m scripts.build_malaysia_catalog --from-pbf malaysia-singapore-brunei-latest.osm.pbf

What it does, for every Malaysian state and federal territory except Penang
(Penang keeps the hand-checked entries in app/itinerary/catalog_data.py):

1. Asks the Overpass API for tourist places inside the state's boundary
   (ISO 3166-2 code, e.g. MY-04 for Melaka). Only places with a Wikidata link
   are used, so every candidate has an encyclopedia entry.
2. Asks Wikidata how many Wikipedia language editions describe each place
   ("sitelinks") and for its English name. More editions = better known.
3. Keeps the MAX_PER_REGION best-known places of each region, converts them to
   M3 catalog entries and writes:
   - app/itinerary/catalog_malaysia.py: generated data, never edited by hand;
   - docs/m3-catalog-review.md: a review list with OSM and Wikidata links and
     every value that needs a human check.

Rules it follows (AGENTS.md rules 5-7):
- Opening hours only when OSM gives one simple window that is the same every
  day. Everything else is None, which M3 shows as "unavailable". No guessing.
- Visit durations are our own estimate per kind of place, and are marked as
  estimates by the catalog code.
- Every entry keeps its source; the data is marked "pending verification".

Licences: OpenStreetMap data is © OpenStreetMap contributors, ODbL 1.0
(attribution required; the generated catalog is a derived database under the
ODbL). Wikidata is CC0. The generated SOURCE text says both.

This is an offline developer tool, not part of the running backend, so it
talks to Overpass and Wikidata directly instead of through app.integrations.
It sends no API key and no user data, only a generic User-Agent.
"""

import argparse
import json
import re
import sys
import time as clock
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.itinerary import catalog_data
from scripts import osm_extract
from scripts.import_osm_attractions import (
    DEFAULT_OVERPASS_URL,
    OverpassError,
    attraction_type,
    parse_simple_hours,
    read_overpass_answer,
)

WIKIDATA_API_URL = "https://www.wikidata.org/w/api.php"
USER_AGENT = "TAOAS-catalog-builder/1.0 (offline student-project data tool)"
REQUEST_TIMEOUT_S = 200
# Wikidata answers at most 50 entities per request.
WIKIDATA_BATCH = 50
# Pause between Wikidata requests, and how often to retry when it says "too many requests".
WIKIDATA_PAUSE_S = 2.0
WIKIDATA_ATTEMPTS = 5
# How often to try when Overpass is busy, and how long to wait in between.
OVERPASS_ATTEMPTS = 6
OVERPASS_RETRY_WAIT_S = 20
# Public Overpass instances, tried in turn: when one is busy the next attempt uses another.
OVERPASS_MIRRORS = [
    DEFAULT_OVERPASS_URL,
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

MAX_PER_REGION = 25
# Places described in fewer Wikipedia editions are too obscure for a visitor list.
MIN_SITELINKS = 2
# At most this many places of one kind per region, so a long list of local
# mosques or nameless hills cannot push out everything else.
MAX_PER_KIND = {"place_of_worship": 8, "peak": 5}
# Kinds that need more Wikipedias: most small peaks have only bot-made stub
# articles and are remote, guided hikes. REVIEW_KEPT lifts this for known day hikes.
MIN_SITELINKS_BY_KIND = {"peak": 4}

BACKEND_DIR = Path(__file__).resolve().parent.parent
CATALOG_OUTPUT = BACKEND_DIR / "app" / "itinerary" / "catalog_malaysia.py"
REPORT_OUTPUT = BACKEND_DIR / "docs" / "m3-catalog-review.md"


@dataclass(frozen=True)
class Region:
    """One Malaysian state or federal territory."""

    key: str
    name: str
    iso_code: str
    timezone: str


# Penang (MY-07) is not built here: its hand-checked catalog stays in catalog_data.py.
REGIONS: list[Region] = [
    Region("johor", "Johor", "MY-01", "Asia/Kuala_Lumpur"),
    Region("kedah", "Kedah", "MY-02", "Asia/Kuala_Lumpur"),
    Region("kelantan", "Kelantan", "MY-03", "Asia/Kuala_Lumpur"),
    Region("melaka", "Melaka", "MY-04", "Asia/Kuala_Lumpur"),
    Region("negeri-sembilan", "Negeri Sembilan", "MY-05", "Asia/Kuala_Lumpur"),
    Region("pahang", "Pahang", "MY-06", "Asia/Kuala_Lumpur"),
    Region("perak", "Perak", "MY-08", "Asia/Kuala_Lumpur"),
    Region("perlis", "Perlis", "MY-09", "Asia/Kuala_Lumpur"),
    Region("selangor", "Selangor", "MY-10", "Asia/Kuala_Lumpur"),
    Region("terengganu", "Terengganu", "MY-11", "Asia/Kuala_Lumpur"),
    Region("sabah", "Sabah", "MY-12", "Asia/Kuching"),
    Region("sarawak", "Sarawak", "MY-13", "Asia/Kuching"),
    Region("kuala-lumpur", "Kuala Lumpur", "MY-14", "Asia/Kuala_Lumpur"),
    Region("labuan", "Labuan", "MY-15", "Asia/Kuching"),
    Region("putrajaya", "Putrajaya", "MY-16", "Asia/Kuala_Lumpur"),
]

# OSM selectors for visitor places; every one requires a Wikidata link.
SELECTORS = [
    '["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|aquarium|theme_park)$"]',
    '["historic"]',
    '["boundary"~"^(national_park|protected_area)$"]',
    '["leisure"~"^(nature_reserve|park|garden)$"]',
    '["natural"~"^(beach|peak|cave_entrance|waterfall)$"]',
    '["waterway"="waterfall"]',
    '["amenity"="place_of_worship"]',
    '["amenity"="marketplace"]',
]

# The OSM tags kept with each entry; reminders are made from them later.
KEPT_TAGS = (
    "tourism", "historic", "amenity", "religion", "leisure", "natural", "waterway",
    "boundary", "fee", "wheelchair", "heritage", "heritage:operator", "opening_hours",
)

# Our own estimate of a typical visit, in minutes, by kind of place.
VISIT_MINUTES = {
    "museum": 90,
    "gallery": 60,
    "zoo": 150,
    "aquarium": 120,
    "theme_park": 240,
    "viewpoint": 45,
    "national_park": 240,
    "protected_area": 180,
    "nature_reserve": 180,
    "beach": 120,
    "peak": 240,
    "waterfall": 90,
    "cave_entrance": 90,
    "park": 60,
    "garden": 75,
    "place_of_worship": 45,
    "marketplace": 60,
    "historic": 60,
}
DEFAULT_VISIT_MINUTES = 60

# Words used to match a trip's interests, by kind of place.
INTEREST_TAGS = {
    "museum": ["museum", "history", "culture"],
    "gallery": ["art", "gallery", "culture"],
    "zoo": ["wildlife", "animals", "family"],
    "aquarium": ["wildlife", "animals", "family"],
    "theme_park": ["family", "theme park", "fun"],
    "viewpoint": ["view", "scenery", "nature"],
    "national_park": ["nature", "hiking", "forest", "wildlife"],
    "protected_area": ["nature", "hiking", "forest"],
    "nature_reserve": ["nature", "hiking", "forest"],
    "beach": ["beach", "sea", "nature"],
    "peak": ["mountain", "hiking", "nature", "view"],
    "waterfall": ["waterfall", "nature", "hiking"],
    "cave_entrance": ["cave", "nature"],
    "park": ["park", "nature", "relax"],
    "garden": ["garden", "nature", "relax"],
    "place_of_worship": ["temple", "religion", "culture", "architecture"],
    "marketplace": ["market", "food", "shopping", "local life"],
    "historic": ["history", "heritage", "architecture"],
}


@dataclass
class Place:
    """One OSM place with its Wikidata facts, before it becomes a catalog entry."""

    region: str
    osm_type: str
    osm_id: int
    osm_name: str
    lat: float
    lng: float
    wikidata: str
    tags: dict[str, str]
    english_label: str | None = None
    sitelinks: int = 0
    notes: list[str] = field(default_factory=list)
    instance_of: list[str] = field(default_factory=list)

    @property
    def name(self) -> str:
        """The name shown to travellers: English Wikidata label, else OSM's English or local name."""
        return self.english_label or self.osm_name

    @property
    def osm_url(self) -> str:
        """Link to the element on openstreetmap.org."""
        return f"https://www.openstreetmap.org/{self.osm_type}/{self.osm_id}"

    @property
    def wikidata_url(self) -> str:
        """Link to the Wikidata item."""
        return f"https://www.wikidata.org/wiki/{self.wikidata}"


# ---------- Downloading ----------


def build_region_query(region: Region) -> str:
    """Overpass QL for Wikidata-linked visitor places inside one region's boundary."""
    lines = [f'  nwr{selector}["wikidata"]["name"](area.region);' for selector in SELECTORS]
    return (
        "[out:json][timeout:180];\n"
        f'area["ISO3166-2"="{region.iso_code}"]->.region;\n'
        "(\n" + "\n".join(lines) + "\n);\nout center tags;"
    )


def http_post(url: str, form: dict[str, str]) -> str:
    """POST a form and return the answer text."""
    body = urllib.parse.urlencode(form).encode("utf-8")
    request = urllib.request.Request(url, data=body, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_S) as response:
        return response.read().decode("utf-8")


def fetch_region(
    region: Region,
    overpass_urls: list[str],
    post: Callable[[str, dict[str, str]], str] = http_post,
    wait: Callable[[float], None] = clock.sleep,
) -> dict:
    """Download one region from Overpass, trying the next server while one is busy."""
    last_error: Exception | None = None
    for attempt in range(1, OVERPASS_ATTEMPTS + 1):
        url = overpass_urls[(attempt - 1) % len(overpass_urls)]
        try:
            return read_overpass_answer(post(url, {"data": build_region_query(region)}))
        except (OSError, OverpassError) as error:  # URLError and timeouts are OSErrors.
            last_error = error
            print(f"  {region.name}: attempt {attempt} at {url} failed ({error})", file=sys.stderr)
            if attempt < OVERPASS_ATTEMPTS:
                wait(OVERPASS_RETRY_WAIT_S * attempt)
    raise OverpassError(f"{region.name}: Overpass gave no usable data ({last_error})")


def fetch_wikidata(
    ids: list[str],
    post: Callable[[str, dict[str, str]], str] = http_post,
    wait: Callable[[float], None] = clock.sleep,
) -> dict[str, dict[str, Any]]:
    """QID -> {"label": English label or None, "sitelinks": count}, in batches of 50.

    Requests are spaced out, and "429 Too Many Requests" is answered by waiting
    and asking again, as Wikimedia asks of automated tools.
    """
    facts: dict[str, dict[str, Any]] = {}
    for number, start in enumerate(range(0, len(ids), WIKIDATA_BATCH)):
        if number > 0:
            wait(WIKIDATA_PAUSE_S)
        batch = ids[start : start + WIKIDATA_BATCH]
        form = {
            "action": "wbgetentities",
            "ids": "|".join(batch),
            "props": "labels|sitelinks|claims",
            "languages": "en",
            "format": "json",
        }
        for attempt in range(1, WIKIDATA_ATTEMPTS + 1):
            try:
                text = post(WIKIDATA_API_URL, form)
                break
            except urllib.error.HTTPError as error:
                if error.code not in {429, 503} or attempt == WIKIDATA_ATTEMPTS:
                    raise
                retry_after = error.headers.get("Retry-After") if error.headers else None
                seconds = float(retry_after) if retry_after and retry_after.isdigit() else 30.0 * attempt
                print(f"  Wikidata is busy ({error.code}); waiting {seconds:.0f} s", file=sys.stderr)
                wait(seconds)
        facts.update(read_wikidata_answer(text))
    return facts


def read_wikidata_answer(text: str) -> dict[str, dict[str, Any]]:
    """Turn one wbgetentities answer into QID -> {"label", "sitelinks", "instance_of"}.

    Missing or redirected items are left out, so they rank as unknown. An
    error answer raises ValueError: it must never look like "no facts".
    """
    data = json.loads(text)
    if "error" in data:
        error = data["error"]
        raise ValueError(f"Wikidata answered with an error: {error.get('code')}: {error.get('info')}")
    facts: dict[str, dict[str, Any]] = {}
    for qid, entity in data.get("entities", {}).items():
        if "missing" in entity:
            continue
        label = entity.get("labels", {}).get("en", {}).get("value")
        # Only Wikipedia editions count ("enwiki", "mswiki", ...), not Commons or Wikivoyage.
        wikipedias = [site for site in entity.get("sitelinks", {}) if re.fullmatch(r"[a-z_]+wiki", site)]
        wikipedias = [site for site in wikipedias if site not in {"commonswiki", "specieswiki", "metawiki"}]
        # "instance of" (P31) values, e.g. Q5 = human, to spot links to the wrong kind of item.
        instance_of = [
            claim.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id")
            for claim in entity.get("claims", {}).get("P31", [])
        ]
        facts[entity.get("id", qid)] = {
            "label": label,
            "sitelinks": len(wikipedias),
            "instance_of": [value for value in instance_of if value],
        }
    return facts


# ---------- From OSM elements to places ----------


def place_from_element(region: Region, element: dict) -> Place | None:
    """Convert one Overpass element; None without name, position or a valid Wikidata ID."""
    tags = element.get("tags", {})
    name = tags.get("name:en") or tags.get("name")
    qid = tags.get("wikidata", "").strip()
    if element.get("type") == "node":
        lat, lng = element.get("lat"), element.get("lon")
    else:
        center = element.get("center", {})
        lat, lng = center.get("lat"), center.get("lon")
    if not name or lat is None or lng is None or not re.fullmatch(r"Q\d+", qid):
        return None
    # Saved raw data may be older than today's selectors (e.g. a bay), and
    # closed places keep their old tags under a lifecycle prefix.
    if not osm_extract.is_visitor_place(tags) or is_closed(tags):
        return None
    return Place(
        region=region.key,
        osm_type=element["type"],
        osm_id=element["id"],
        osm_name=name.strip(),
        lat=round(lat, 6),
        lng=round(lng, 6),
        wikidata=qid,
        tags={key: tags[key] for key in KEPT_TAGS if key in tags},
    )


def places_from_response(region: Region, response: dict) -> list[Place]:
    """One place per Wikidata item (OSM may map a site as a node and as an area)."""
    by_qid: dict[str, Place] = {}
    for element in response.get("elements", []):
        place = place_from_element(region, element)
        if place is None:
            continue
        kept = by_qid.get(place.wikidata)
        # Prefer the element with more visitor tags (e.g. the area with tourism=*).
        if kept is None or len(place.tags) > len(kept.tags):
            by_qid[place.wikidata] = place
    return list(by_qid.values())


def kind_of(tags: dict[str, str]) -> str:
    """The most specific kind of place, used for visit time and interest words."""
    for key in ("tourism", "boundary", "leisure", "natural", "waterway", "amenity"):
        value = tags.get(key)
        if value in VISIT_MINUTES:
            return value
    if "historic" in tags:
        return "historic"
    return "other"


def m3_type(tags: dict[str, str]) -> str:
    """The contract's attraction type; waterfalls and caves count as nature, animal centres as wildlife."""
    if tags.get("waterway") == "waterfall" or tags.get("natural") in {"cave_entrance", "waterfall"}:
        return "natural"
    if tags.get("amenity") == "animal_shelter":
        return "wildlife"
    return attraction_type(tags)


def slugify(text: str) -> str:
    """"Masjid Negara (National Mosque)" -> "masjid-negara-national-mosque"."""
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")[:80] or "place"


# ---------- Human review decisions (docs/m3-catalog-review.md, 2026-12-08) ----------
# Kept here so that a rebuild never brings these places or mistakes back.

# Places left out after review, by Wikidata ID, with the reason shown in the report.
_PRIVATE_PALACE = "royal or official residence, not open to visitors"
_EXPEDITION_PEAK = "remote peak: a guided, multi-day expedition, not an itinerary stop"
_UNCERTAIN = "not sure it is open to visitors today"
REVIEW_EXCLUDED: dict[str, str] = {
    "Q7850635": "the OSM object is a sports complex, not the stadium or a sight",
    "Q6088526": _PRIVATE_PALACE,  # Istana Iskandariah
    "Q12688283": _PRIVATE_PALACE,  # Istana Bukit Kayangan
    "Q1674825": _PRIVATE_PALACE,  # Istana Melawati
    "Q4204300": _PRIVATE_PALACE,  # The Astana
    "Q7353966": _PRIVATE_PALACE,  # Istana Maziah
    "Q6088543": _PRIVATE_PALACE,  # Istana Negara, Jalan Tuanku Abdul Halim
    "Q1065071": _UNCERTAIN + " (Royal Abu Bakar Museum possibly closed for renovation)",
    "Q28219616": _UNCERTAIN + " (possibly closed for redevelopment)",
    "Q7805179": _UNCERTAIN,  # Time Tunnel Museum
    "Q61110906": _UNCERTAIN,  # Syarqiyyah palace
    "Q65071183": "turtle sanctuary closed to general visitors",
    "Q117028901": "no visitor facilities",
    "Q12687362": _EXPEDITION_PEAK,  # Mount Yong Belar
    "Q6920099": _EXPEDITION_PEAK,  # Mount Chamah
    "Q12687323": _EXPEDITION_PEAK,  # Mount Setong
    "Q12687184": _EXPEDITION_PEAK,  # Gunung Ayam
    "Q20451819": _EXPEDITION_PEAK,  # Gunung Swettenham
    "Q187315": _EXPEDITION_PEAK,  # Mount Tahan
    "Q12687196": _EXPEDITION_PEAK,  # Mount Benom
    "Q6921705": _EXPEDITION_PEAK,  # Mount Korbu
    "Q6920876": _EXPEDITION_PEAK,  # Mount Gayong
    "Q13650891": _EXPEDITION_PEAK,  # Mount Yong Yap
    "Q8530295": _EXPEDITION_PEAK,  # Mount Lawit
    "Q60967": _EXPEDITION_PEAK + " (Kinabalu Park is listed instead)",
    "Q1891093": _EXPEDITION_PEAK,  # Mount Tambuyukon
    "Q1099076": _EXPEDITION_PEAK,  # Mount Trus Madi
    "Q20454011": _EXPEDITION_PEAK,  # Mount Magdalena
    "Q61082784": _EXPEDITION_PEAK,  # Mount Maria
    "Q12687282": _EXPEDITION_PEAK,  # Mount Lucia
    "Q1003282": _EXPEDITION_PEAK,  # Bukit Pagon
    "Q4986877": _EXPEDITION_PEAK,  # Bukit Batu Lawi
    "Q4986875": _EXPEDITION_PEAK,  # Bukit Batu Buli
    "Q1555064": _EXPEDITION_PEAK,  # Mount Mulu
    "Q31763521": _EXPEDITION_PEAK,  # Mount Api
    "Q6919688": _EXPEDITION_PEAK,  # Mount Benarat
    "Q20465481": "archaeological site without visitor facilities",  # Bukit Bunuh
    "Q7635155": "reached only through a private island resort",  # Sugud Islands
}

# Places kept after review although their kind needs more Wikipedias (MIN_SITELINKS_BY_KIND).
_DAY_HIKE = "popular day hike or road/cable-car summit"
REVIEW_KEPT: dict[str, str] = {
    "Q24039876": _DAY_HIKE,  # Gunung Raya, Langkawi
    "Q12687290": _DAY_HIKE,  # Mount Mat Chinchang, Langkawi
    "Q30658504": _DAY_HIKE,  # Mount Keriang
    "Q12687258": _DAY_HIKE,  # Mount Datuk
    "Q12687319": _DAY_HIKE,  # Gunung Senyum
    "Q30660294": _DAY_HIKE,  # Bukit Keluang
    "Q30636112": _DAY_HIKE,  # Bukit Merang
    "Q134331146": _DAY_HIKE,  # Mount Singai
    "Q4986915": _DAY_HIKE,  # Bukit Lanjan
    "Q12687195": _DAY_HIKE,  # Gunung Bekok
}

# Attraction types corrected after review, where the OSM tags point the wrong way.
REVIEW_TYPES: dict[str, str] = {
    "Q3274383": "natural",  # Payar Island (marine park)
    "Q1164611": "other",  # Langkawi Sky Bridge
    "Q5147746": "other",  # Colmar Tropicale (themed resort)
    "Q6082489": "cultural",  # Islamic Heritage Park (Taman Tamadun Islam)
    "Q31322": "natural",  # Bukit Nanas (KL Eco Forest Park)
    "Q2799368": "historical",  # Sandakan Memorial Park (POW memorial)
    "Q2780219": "protected_area",  # Turtle Islands National Park
    "Q1576324": "protected_area",  # Tabin Wildlife Reserve
    "Q924297": "other",  # Planetarium Negara
    "Q7683409": "protected_area",  # Tanjung Datu National Park
}

# Names corrected after review.
REVIEW_NAMES: dict[str, str] = {
    "Q1674837": "Royal Museum (old Istana Negara)",
}

# OSM lifecycle prefixes: a place tagged like this is closed, abandoned or gone.
LIFECYCLE_PREFIXES = ("disused:", "abandoned:", "demolished:", "razed:", "removed:", "was:")


def is_closed(tags: dict[str, str]) -> bool:
    """True when OSM marks the place as disused, abandoned or gone (e.g. disused:tourism)."""
    return any(key.startswith(LIFECYCLE_PREFIXES) for key in tags)


def place_type(place: "Place") -> str:
    """The attraction type, with the review's correction when there is one."""
    return REVIEW_TYPES.get(place.wikidata) or m3_type(place.tags)


# Wikidata items that are never a place to visit: a link to one is an OSM tagging mistake.
NOT_A_PLACE = {"Q5": "a person"}


def wrong_link_reason(place: Place) -> str | None:
    """Why the place's Wikidata link points to the wrong kind of item, or None if it looks right.

    Wikidata names general ideas in lower case ("rockery") and places with a
    capital ("Johor Zoo"), so a lower-case English label means the OSM object
    was linked to a general idea, not to itself. Links to people are wrong too.
    """
    for qid, what in NOT_A_PLACE.items():
        if qid in place.instance_of:
            return f"Wikidata link points to {what} ({place.wikidata})"
    label = place.english_label
    if label and label[0].islower():
        return f"Wikidata link points to the general idea '{label}' ({place.wikidata})"
    return None


def choose_places(places: list[Place], limit: int = MAX_PER_REGION) -> list[Place]:
    """The best-known places first (most Wikipedia editions), then by name.

    Places in fewer than MIN_SITELINKS Wikipedias (MIN_SITELINKS_BY_KIND for
    some kinds, unless REVIEW_KEPT) or excluded by the review are left out, and
    no kind of place may take more than its MAX_PER_KIND share.
    """
    known = [
        place
        for place in places
        if place.sitelinks >= MIN_SITELINKS
        and wrong_link_reason(place) is None
        and place.wikidata not in REVIEW_EXCLUDED
        and (
            place.sitelinks >= MIN_SITELINKS_BY_KIND.get(kind_of(place.tags), MIN_SITELINKS)
            or place.wikidata in REVIEW_KEPT
        )
    ]
    known.sort(key=lambda place: (-place.sitelinks, place.name.lower(), place.osm_id))
    chosen: list[Place] = []
    per_kind: dict[str, int] = {}
    for place in known:
        kind = kind_of(place.tags)
        if per_kind.get(kind, 0) >= MAX_PER_KIND.get(kind, limit):
            continue
        per_kind[kind] = per_kind.get(kind, 0) + 1
        chosen.append(place)
        if len(chosen) == limit:
            break
    return chosen


def to_entry(place: Place, used_ids: set[str]) -> dict[str, Any]:
    """One catalog entry in the same shape as catalog_data.py, plus provenance."""
    attraction_id = slugify(place.name)
    if attraction_id in used_ids:
        attraction_id = f"{attraction_id}-{place.region}"
    if attraction_id in used_ids:
        attraction_id = f"{attraction_id}-{place.osm_id}"
    used_ids.add(attraction_id)

    hours = parse_simple_hours(place.tags.get("opening_hours"))
    kind = kind_of(place.tags)
    if hours is None and "opening_hours" in place.tags:
        place.notes.append(f"OSM hours '{place.tags['opening_hours']}' are not one daily window: left unavailable")
    if place.english_label is None:
        place.notes.append("no English Wikidata label: OSM name used")
    if place.wikidata in REVIEW_TYPES:
        place.notes.append(f"type set by review (OSM tags say {m3_type(place.tags)})")
    if place.wikidata in REVIEW_NAMES:
        place.notes.append("name set by review")
    return {
        "attraction_id": attraction_id,
        "name": place.name,
        "type": place_type(place),
        "lat": place.lat,
        "lng": place.lng,
        "hours": (hours[0].strftime("%H:%M"), hours[1].strftime("%H:%M")) if hours else None,
        "visit_duration_min": VISIT_MINUTES.get(kind, DEFAULT_VISIT_MINUTES),
        "tags": INTEREST_TAGS.get(kind, ["sightseeing"]),
        "osm_tags": dict(sorted(place.tags.items())),
        "osm": f"{place.osm_type}/{place.osm_id}",
        "wikidata": place.wikidata,
        "sitelinks": place.sitelinks,
    }


# ---------- Writing the outputs ----------


def render_catalog(entries_by_region: dict[str, list[dict]], built_at: datetime) -> str:
    """The generated Python data module (Python, so the Windows build includes it)."""
    lines = [
        '"""Generated nationwide M3 attraction catalog. DO NOT EDIT BY HAND.',
        "",
        "Made by scripts/build_malaysia_catalog.py from OpenStreetMap and Wikidata;",
        "run that script again to update it. Review notes: docs/m3-catalog-review.md.",
        "Hours are (open, close) as \"HH:MM\" strings or None when unknown.",
        '"""',
        "",
        "from datetime import datetime, timezone",
        "",
        f"BUILT_AT = datetime.fromisoformat({built_at.isoformat()!r}).astimezone(timezone.utc)",
        "",
        "SOURCE = (",
        '    "OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0) and Wikidata (CC0), "',
        f'    "imported {built_at:%Y-%m-%d} by the M3 catalog builder; pending verification"',
        ")",
        "",
        'VISIT_DURATION_SOURCE = "M3 estimate by kind of place (typical visit, not measured)"',
        "",
        "# Region key -> (display name, IANA timezone).",
        "REGIONS: dict[str, tuple[str, str]] = {",
    ]
    for region in REGIONS:
        lines.append(f"    {region.key!r}: ({region.name!r}, {region.timezone!r}),")
    lines += ["}", "", "ATTRACTIONS_BY_REGION: dict[str, list[dict]] = {"]
    for region in REGIONS:
        lines.append(f"    {region.key!r}: [")
        for entry in entries_by_region.get(region.key, []):
            lines.append(f"        {entry!r},")
        lines.append("    ],")
    lines += ["}", ""]
    return "\n".join(lines)


def render_report(
    chosen: dict[str, list[Place]],
    found_counts: dict[str, int],
    built_at: datetime,
    skipped: dict[str, list[Place]] | None = None,
    excluded: dict[str, list[Place]] | None = None,
) -> str:
    """A Markdown list for the human check, with links to every source."""
    total = sum(len(places) for places in chosen.values())
    lines = [
        "# M3 nationwide catalog: review list",
        "",
        f"Built {built_at:%Y-%m-%d %H:%M} UTC by `scripts/build_malaysia_catalog.py` "
        f"from OpenStreetMap (ODbL) and Wikidata (CC0): {total} places in {len(chosen)} regions.",
        "Penang is not listed: it keeps the hand-checked entries in `app/itinerary/catalog_data.py`.",
        "",
        "Check for each place: is it open to visitors, is the pin at the entrance or the site,",
        "and are the hours right? Hours not shown are \"unavailable\" in the app on purpose.",
        "",
    ]
    for region in REGIONS:
        places = chosen.get(region.key, [])
        lines += [
            f"## {region.name} ({len(places)} of {found_counts.get(region.key, 0)} Wikidata-linked places)",
            "",
            "| # | Place | Type | Wikipedias | Hours | Links | Notes |",
            "| --- | --- | --- | --- | --- | --- | --- |",
        ]
        for number, place in enumerate(places, start=1):
            hours = parse_simple_hours(place.tags.get("opening_hours"))
            shown_hours = f"{hours[0]:%H:%M}-{hours[1]:%H:%M}" if hours else "unavailable"
            name = place.name.replace("|", "/")
            notes = "; ".join(note.replace("|", "/") for note in place.notes) or ""
            lines.append(
                f"| {number} | {name} | {place_type(place)} | {place.sitelinks} | {shown_hours} | "
                f"[OSM]({place.osm_url}) · [Wikidata]({place.wikidata_url}) | {notes} |"
            )
        lines.append("")
        wrong = (skipped or {}).get(region.key, [])
        if wrong:
            lines.append("Left out because of a wrong Wikidata link in OSM (fix the link in OSM to include them):")
            lines.append("")
            for place in wrong:
                lines.append(f"- {place.osm_name.replace('|', '/')}: {wrong_link_reason(place)} · [OSM]({place.osm_url})")
            lines.append("")
        removed = (excluded or {}).get(region.key, [])
        if removed:
            lines.append("Left out by the human review (`REVIEW_EXCLUDED` in the builder):")
            lines.append("")
            for place in removed:
                lines.append(
                    f"- {place.name.replace('|', '/')}: {REVIEW_EXCLUDED[place.wikidata]} · [Wikidata]({place.wikidata_url})"
                )
            lines.append("")
    return "\n".join(lines)


# ---------- Command line ----------


def build(
    responses: dict[str, dict],
    wikidata_facts: dict[str, dict[str, Any]],
    built_at: datetime,
) -> tuple[str, str, int]:
    """Turn downloaded data into (catalog module text, report text, number of places)."""
    chosen: dict[str, list[Place]] = {}
    skipped: dict[str, list[Place]] = {}
    excluded: dict[str, list[Place]] = {}
    found_counts: dict[str, int] = {}
    entries_by_region: dict[str, list[dict]] = {}
    # IDs and Wikidata items must also differ from the hand-checked curated entries.
    curated = catalog_data.all_curated_entries()
    used_ids: set[str] = {entry["attraction_id"] for entry in curated}
    seen_qids: set[str] = {entry["wikidata"] for entry in curated if entry.get("wikidata")}
    for region in REGIONS:
        places = places_from_response(region, responses.get(region.key, {"elements": []}))
        # A place near a border can be inside two areas: keep it in the first region only.
        places = [place for place in places if place.wikidata not in seen_qids]
        for place in places:
            facts = wikidata_facts.get(place.wikidata, {})
            place.english_label = REVIEW_NAMES.get(place.wikidata) or facts.get("label")
            place.sitelinks = facts.get("sitelinks", 0)
            place.instance_of = list(facts.get("instance_of", []))
        found_counts[region.key] = len(places)
        chosen[region.key] = choose_places(places)
        skipped[region.key] = [
            place for place in places if place.sitelinks >= MIN_SITELINKS and wrong_link_reason(place) is not None
        ]
        excluded[region.key] = [place for place in places if place.wikidata in REVIEW_EXCLUDED]
        seen_qids.update(place.wikidata for place in chosen[region.key])
        entries_by_region[region.key] = [to_entry(place, used_ids) for place in chosen[region.key]]
    count = sum(len(entries) for entries in entries_by_region.values())
    report = render_report(chosen, found_counts, built_at, skipped, excluded)
    return render_catalog(entries_by_region, built_at), report, count


def download(raw_dir: Path, overpass_urls: list[str]) -> None:
    """Download every region and the Wikidata facts into raw_dir.

    Each file is saved as soon as it arrives, and files that already exist are
    kept, so a run that stopped because Overpass was busy can simply be resumed.
    """
    raw_dir.mkdir(parents=True, exist_ok=True)
    stamp = raw_dir / "retrieved_at.txt"
    if not stamp.exists():
        stamp.write_text(datetime.now(timezone.utc).replace(microsecond=0).isoformat(), encoding="utf-8")
    for region in REGIONS:
        target = raw_dir / f"overpass-{region.key}.json"
        if target.exists():
            print(f"{region.name}: already downloaded")
            continue
        print(f"Downloading {region.name} from Overpass ...")
        target.write_text(json.dumps(fetch_region(region, overpass_urls)), encoding="utf-8")
    facts_file = raw_dir / "wikidata.json"
    if not facts_file.exists():
        responses = read_raw_regions(raw_dir)
        qids = sorted({place.wikidata for region in REGIONS for place in places_from_response(region, responses[region.key])})
        print(f"Asking Wikidata about {len(qids)} places ...")
        facts_file.write_text(json.dumps(fetch_wikidata(qids)), encoding="utf-8")


def extract_from_pbf(pbf_path: Path, raw_dir: Path) -> None:
    """Fill raw_dir from a Geofabrik .osm.pbf extract instead of Overpass.

    Writes one Overpass-style file per region, so the rest of the builder is
    the same for both sources; retrieved_at is the extract's data date.
    """

    raw_dir.mkdir(parents=True, exist_ok=True)
    print(f"Reading {pbf_path} (two passes, a few minutes) ...")
    answers = osm_extract.extract_regions(str(pbf_path), {region.iso_code for region in REGIONS})
    for region in REGIONS:
        (raw_dir / f"overpass-{region.key}.json").write_text(json.dumps(answers[region.iso_code]), encoding="utf-8")
    stamp = osm_extract.extract_timestamp(str(pbf_path))
    data_date = datetime.fromisoformat(stamp.replace("Z", "+00:00")) if stamp else datetime.now(timezone.utc)
    (raw_dir / "retrieved_at.txt").write_text(data_date.replace(microsecond=0).isoformat(), encoding="utf-8")


def read_raw_regions(raw_dir: Path) -> dict[str, dict]:
    """The saved Overpass answer of every region."""
    return {
        region.key: read_overpass_answer((raw_dir / f"overpass-{region.key}.json").read_text(encoding="utf-8"))
        for region in REGIONS
    }


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point; returns the process exit code."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=Path("catalog-raw"),
        help="Folder for the downloads; existing files are reused (default: ./catalog-raw)",
    )
    parser.add_argument("--offline", action="store_true", help="Only use the files in --raw-dir")
    parser.add_argument("--from-pbf", type=Path, help="Read OSM data from a .osm.pbf extract instead of Overpass")
    parser.add_argument(
        "--overpass-url", action="append", help="Overpass endpoint (repeatable; default: public mirrors)"
    )
    parser.add_argument("--catalog-output", type=Path, default=CATALOG_OUTPUT)
    parser.add_argument("--report-output", type=Path, default=REPORT_OUTPUT)
    args = parser.parse_args(argv)

    try:
        if args.from_pbf is not None:
            extract_from_pbf(args.from_pbf, args.raw_dir)
        if not args.offline:
            # With --from-pbf every region file exists now, so only Wikidata is downloaded.
            download(args.raw_dir, args.overpass_url or OVERPASS_MIRRORS)
        responses = read_raw_regions(args.raw_dir)
        wikidata_facts = json.loads((args.raw_dir / "wikidata.json").read_text(encoding="utf-8"))
        built_at = datetime.fromisoformat((args.raw_dir / "retrieved_at.txt").read_text(encoding="utf-8").strip())
    except (OSError, OverpassError, ValueError) as error:
        print(f"Could not get the data: {error}", file=sys.stderr)
        print("Nothing was written. Run again later to resume the download.", file=sys.stderr)
        return 1

    catalog_text, report_text, count = build(responses, wikidata_facts, built_at)
    args.catalog_output.write_text(catalog_text, encoding="utf-8")
    args.report_output.parent.mkdir(parents=True, exist_ok=True)
    args.report_output.write_text(report_text, encoding="utf-8")
    print(f"{count} places -> {args.catalog_output} and {args.report_output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
