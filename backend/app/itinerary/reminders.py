"""Responsible-travel reminders for one attraction, each with its source.

Two kinds of reminder are combined:

1. Guidance for the kind of place (historical sites, protected areas, ...).
   This is M3's own advice, so its source says so. Historical sites,
   protected areas and wildlife always get at least one (contract rule).
2. Facts from the attraction's OpenStreetMap tags, e.g. fee=yes or
   wheelchair=no. Only tags that are present are used, and the reminder names
   the tag as its source. Nothing is written about a specific place that the
   data does not say, and missing tags never produce a reminder.
"""

from app.itinerary.schemas import ReminderNote

TYPE_GUIDANCE_SOURCE = "M3 responsible-travel guidance for this kind of place"
# At most this many reminders per visit, so the most useful ones stay readable.
MAX_REMINDERS = 5

TYPE_REMINDERS: dict[str, list[str]] = {
    "historical": [
        "Do not touch, climb on, or write on historical structures.",
        "Take your rubbish with you.",
    ],
    "protected_area": [
        "Stay on marked trails and do not pick plants.",
        "Take your rubbish with you.",
    ],
    "wildlife": [
        "Keep a safe distance from wildlife and do not feed animals.",
        "Take your rubbish with you.",
    ],
    "cultural": [
        "Respect local customs; dress modestly at places of worship.",
    ],
    "natural": [
        "Take your rubbish with you.",
    ],
}

# (tag key, tag value or None for "any value") -> reminder. Checked in this order.
TAG_REMINDERS: list[tuple[str, str | None, str]] = [
    ("amenity", "place_of_worship", "This is a place of worship: remove your shoes where asked and keep quiet."),
    ("religion", "muslim", "Non-Muslim visitors are usually not admitted during prayer times."),
    ("fee", "yes", "An entrance fee is charged."),
    ("fee", "no", "Entry is free."),
    ("wheelchair", "no", "Not accessible by wheelchair."),
    ("wheelchair", "limited", "Only partly accessible by wheelchair."),
    ("wheelchair", "yes", "Accessible by wheelchair."),
    ("natural", "beach", "Use sun protection and swim only where it is safe."),
    ("natural", "peak", "Start early, bring water and check the weather; summit routes may need a permit or guide."),
    ("natural", "waterfall", "Rocks near waterfalls are slippery; stay out of the water after heavy rain."),
    ("waterway", "waterfall", "Rocks near waterfalls are slippery; stay out of the water after heavy rain."),
    ("natural", "cave_entrance", "Bring a torch and wear shoes with good grip."),
    ("boundary", "national_park", "Bring water and sun protection, and tell someone your route."),
    ("heritage", None, "This is a listed heritage site: follow the site's rules."),
]


def osm_source(key: str, value: str) -> str:
    """The source text of a reminder made from one OSM tag."""
    return f"OpenStreetMap tag {key}={value} (© OpenStreetMap contributors, ODbL)"


def reminders_for(attraction_type: str, osm_tags: dict[str, str] | None = None) -> list[ReminderNote]:
    """Reminders for one attraction: kind-of-place guidance first, then tag facts.

    The same sentence is never repeated, and at most MAX_REMINDERS are returned.
    """
    notes = [ReminderNote(text=text, source=TYPE_GUIDANCE_SOURCE) for text in TYPE_REMINDERS.get(attraction_type, [])]
    for key, wanted, text in TAG_REMINDERS:
        value = (osm_tags or {}).get(key)
        if value is None or (wanted is not None and value != wanted):
            continue
        if any(note.text == text for note in notes):
            continue
        notes.append(ReminderNote(text=text, source=osm_source(key, value)))
    return notes[:MAX_REMINDERS]


def notes_from_saved(saved: list) -> list[ReminderNote]:
    """Read reminders as saved in a version: {"text", "source"} objects.

    Plain strings (saved before sources were kept) count as kind-of-place guidance.
    """
    return [
        ReminderNote(text=entry, source=TYPE_GUIDANCE_SOURCE)
        if isinstance(entry, str)
        else ReminderNote.model_validate(entry)
        for entry in saved
    ]
