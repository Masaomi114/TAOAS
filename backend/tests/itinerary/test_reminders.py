"""Reminders per attraction: kind-of-place guidance plus OSM tag facts, each with a source."""

import pytest

from app.itinerary.reminders import (
    MAX_REMINDERS,
    TYPE_GUIDANCE_SOURCE,
    notes_from_saved,
    reminders_for,
)
from app.itinerary.schemas import ReminderNote


@pytest.mark.parametrize("attraction_type", ["historical", "protected_area", "wildlife"])
def test_sensitive_places_always_get_guidance(attraction_type: str) -> None:
    """The contract requires reminders for these kinds of place, even without tags."""
    notes = reminders_for(attraction_type)
    assert notes and all(note.source == TYPE_GUIDANCE_SOURCE for note in notes)


def test_tag_facts_name_their_tag() -> None:
    """A mosque with fee and wheelchair tags gets those facts, each citing its tag."""
    notes = reminders_for(
        "cultural",
        {"amenity": "place_of_worship", "religion": "muslim", "fee": "no", "wheelchair": "limited"},
    )
    by_text = {note.text: note.source for note in notes}
    assert by_text["Entry is free."].startswith("OpenStreetMap tag fee=no")
    assert "religion=muslim" in by_text["Non-Muslim visitors are usually not admitted during prayer times."]
    assert "wheelchair=limited" in by_text["Only partly accessible by wheelchair."]
    assert all("ODbL" in source for text, source in by_text.items() if source != TYPE_GUIDANCE_SOURCE)


def test_missing_or_other_tag_values_add_nothing() -> None:
    """Unknown values are not turned into facts; no tags means guidance only."""
    assert reminders_for("market") == []
    assert reminders_for("market", {"fee": "maybe", "wheelchair": "unknown"}) == []
    assert [note.text for note in reminders_for("natural", {"heritage": "2"})][-1].startswith("This is a listed heritage")


def test_repeated_sentences_are_dropped_and_the_list_is_short() -> None:
    """A waterfall tagged twice gets one sentence; the list never grows past the limit."""
    notes = reminders_for(
        "natural",
        {
            "natural": "waterfall",
            "waterway": "waterfall",
            "fee": "yes",
            "wheelchair": "no",
            "heritage": "1",
            "boundary": "national_park",
        },
    )
    texts = [note.text for note in notes]
    assert len(texts) == len(set(texts)) <= MAX_REMINDERS
    assert sum("waterfalls" in text for text in texts) == 1


def test_saved_reminders_are_read_back_with_their_sources() -> None:
    """New versions save objects; plain strings count as kind-of-place guidance."""
    saved = ["Take your rubbish with you.", {"text": "Entry is free.", "source": "OpenStreetMap tag fee=no"}]
    assert notes_from_saved(saved) == [
        ReminderNote(text="Take your rubbish with you.", source=TYPE_GUIDANCE_SOURCE),
        ReminderNote(text="Entry is free.", source="OpenStreetMap tag fee=no"),
    ]
