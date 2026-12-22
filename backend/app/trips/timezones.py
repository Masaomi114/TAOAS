"""The supported Malaysian destinations and their timezones, for trip snapshots.

get_trip_snapshot_for_user() needs a timezone for every trip, and never guesses
one. This table lists every destination name the itinerary module's catalog
understands (states, federal territories, cities, islands and highlands, in
English and Malay), so a trip to any of them gets a snapshot.

Sabah, Sarawak and Labuan use Asia/Kuching; Peninsular Malaysia uses
Asia/Kuala_Lumpur. Both are UTC+8 all year, with no daylight saving time.

Names are lower case. Lookups use only the part before the first comma, so
"Penang, Malaysia" finds "penang". tests/itinerary/test_trip_timezones.py checks
that this table and the itinerary catalog stay in step; add a name to both.
"""

from typing import Literal

DestinationTimezone = Literal["Asia/Kuala_Lumpur", "Asia/Kuching"]

DESTINATION_TIMEZONES: dict[str, DestinationTimezone] = {
    # Peninsular Malaysia.
    "air itam": "Asia/Kuala_Lumpur",
    "alor setar": "Asia/Kuala_Lumpur",
    "alor star": "Asia/Kuala_Lumpur",
    "ayer itam": "Asia/Kuala_Lumpur",
    "balik pulau": "Asia/Kuala_Lumpur",
    "batu caves": "Asia/Kuala_Lumpur",
    "batu ferringhi": "Asia/Kuala_Lumpur",
    "batu maung": "Asia/Kuala_Lumpur",
    "bayan lepas": "Asia/Kuala_Lumpur",
    "bukit fraser": "Asia/Kuala_Lumpur",
    "butterworth": "Asia/Kuala_Lumpur",
    "cameron highlands": "Asia/Kuala_Lumpur",
    "desaru": "Asia/Kuala_Lumpur",
    "federal territory of kuala lumpur": "Asia/Kuala_Lumpur",
    "federal territory of putrajaya": "Asia/Kuala_Lumpur",
    "fraser's hill": "Asia/Kuala_Lumpur",
    "frasers hill": "Asia/Kuala_Lumpur",
    "gelugor": "Asia/Kuala_Lumpur",
    "genting highlands": "Asia/Kuala_Lumpur",
    "george town": "Asia/Kuala_Lumpur",
    "georgetown": "Asia/Kuala_Lumpur",
    "gurney drive": "Asia/Kuala_Lumpur",
    "ipoh": "Asia/Kuala_Lumpur",
    "jb": "Asia/Kuala_Lumpur",
    "johor": "Asia/Kuala_Lumpur",
    "johor bahru": "Asia/Kuala_Lumpur",
    "kangar": "Asia/Kuala_Lumpur",
    "kedah": "Asia/Kuala_Lumpur",
    "kelantan": "Asia/Kuala_Lumpur",
    "kl": "Asia/Kuala_Lumpur",
    "klang": "Asia/Kuala_Lumpur",
    "kota bharu": "Asia/Kuala_Lumpur",
    "kuala lumpur": "Asia/Kuala_Lumpur",
    "kuala selangor": "Asia/Kuala_Lumpur",
    "kuala terengganu": "Asia/Kuala_Lumpur",
    "kuantan": "Asia/Kuala_Lumpur",
    "langkawi": "Asia/Kuala_Lumpur",
    "malacca": "Asia/Kuala_Lumpur",
    "malacca city": "Asia/Kuala_Lumpur",
    "melaka": "Asia/Kuala_Lumpur",
    "melaka city": "Asia/Kuala_Lumpur",
    "mersing": "Asia/Kuala_Lumpur",
    "negeri sembilan": "Asia/Kuala_Lumpur",
    "negri sembilan": "Asia/Kuala_Lumpur",
    "pahang": "Asia/Kuala_Lumpur",
    "pangkor": "Asia/Kuala_Lumpur",
    "pangkor island": "Asia/Kuala_Lumpur",
    "penang": "Asia/Kuala_Lumpur",
    "penang island": "Asia/Kuala_Lumpur",
    "perak": "Asia/Kuala_Lumpur",
    "perhentian": "Asia/Kuala_Lumpur",
    "perhentian islands": "Asia/Kuala_Lumpur",
    "perlis": "Asia/Kuala_Lumpur",
    "petaling jaya": "Asia/Kuala_Lumpur",
    "port dickson": "Asia/Kuala_Lumpur",
    "pulau langkawi": "Asia/Kuala_Lumpur",
    "pulau pangkor": "Asia/Kuala_Lumpur",
    "pulau perhentian": "Asia/Kuala_Lumpur",
    "pulau pinang": "Asia/Kuala_Lumpur",
    "pulau redang": "Asia/Kuala_Lumpur",
    "pulau tikus": "Asia/Kuala_Lumpur",
    "pulau tioman": "Asia/Kuala_Lumpur",
    "putrajaya": "Asia/Kuala_Lumpur",
    "redang": "Asia/Kuala_Lumpur",
    "redang island": "Asia/Kuala_Lumpur",
    "seberang perai": "Asia/Kuala_Lumpur",
    "selangor": "Asia/Kuala_Lumpur",
    "seremban": "Asia/Kuala_Lumpur",
    "shah alam": "Asia/Kuala_Lumpur",
    "taiping": "Asia/Kuala_Lumpur",
    "taman negara": "Asia/Kuala_Lumpur",
    "tanjung bungah": "Asia/Kuala_Lumpur",
    "tanjung tokong": "Asia/Kuala_Lumpur",
    "teluk bahang": "Asia/Kuala_Lumpur",
    "terengganu": "Asia/Kuala_Lumpur",
    "tioman": "Asia/Kuala_Lumpur",
    "tioman island": "Asia/Kuala_Lumpur",
    "trengganu": "Asia/Kuala_Lumpur",
    "wilayah persekutuan kuala lumpur": "Asia/Kuala_Lumpur",
    "wilayah persekutuan putrajaya": "Asia/Kuala_Lumpur",
    # Sabah, Sarawak and Labuan (East Malaysia).
    "bintulu": "Asia/Kuching",
    "federal territory of labuan": "Asia/Kuching",
    "kk": "Asia/Kuching",
    "kota kinabalu": "Asia/Kuching",
    "kuching": "Asia/Kuching",
    "kundasang": "Asia/Kuching",
    "labuan": "Asia/Kuching",
    "miri": "Asia/Kuching",
    "mulu": "Asia/Kuching",
    "ranau": "Asia/Kuching",
    "sabah": "Asia/Kuching",
    "sandakan": "Asia/Kuching",
    "sarawak": "Asia/Kuching",
    "semporna": "Asia/Kuching",
    "wilayah persekutuan labuan": "Asia/Kuching",
}


def normalize_destination(destination: str) -> str:
    """Turn "Penang, Malaysia " into "penang" so lookups are forgiving.

    Only the part before the first comma is used, in lower case, with single spaces.
    """
    return " ".join(destination.split(",")[0].casefold().split())


def resolve_destination_timezone(destination: str) -> DestinationTimezone | None:
    """Return the destination's timezone, or None when it is not supported."""
    return DESTINATION_TIMEZONES.get(normalize_destination(destination))
