"""Temporary adapter: decide attraction priorities from the traveller's preferences.

The plan is that priorities come from earlier modules: Module 1 (destination)
saves the factor weights the user chose, e.g. natural_attractions 0.6 and
cultural_sites 0.4. Its public functions (get_analysis_snapshot etc.) are not
implemented yet, so this adapter derives the same two weights from the trip's
interests and request text. When Module 1 publishes its service, replace only
load_preference_profile(); priority_for() keeps working unchanged.

Rules (from the proposal: local culture first when it matches the interests):

- A user_priority chosen in the request always wins: 1 high, 2 medium, 3 low.
- Without any matching preference words, every attraction is "medium".
  Missing preferences are never treated as liking or disliking something.
- Otherwise the attraction's group weight decides:
  - cultural group (cultural, historical, market): weight >= 0.4 is "high"
  - natural group (natural, protected_area, wildlife): weight >= 0.6 is "high"
  - any group with weight >= 0.3 is "medium", lower weights are "low"
  - "other" attractions are always "medium"
"""

import re
from dataclasses import dataclass
from typing import Literal

from app.trips.schemas import TripInputSnapshot

Priority = Literal["high", "medium", "low"]

PRIORITY_BY_USER_CHOICE: dict[int, Priority] = {1: "high", 2: "medium", 3: "low"}

NATURAL_TYPES = {"natural", "protected_area", "wildlife"}
CULTURAL_TYPES = {"cultural", "historical", "market"}

# Words in the interests or request text that point to each group.
NATURE_WORDS = [
    "nature", "natural", "mountain", "hill", "waterfall", "forest", "beach", "park",
    "hiking", "trekking", "wildlife", "animal", "bird", "butterfly", "scenery",
    "outdoor", "garden", "sea", "island",
]
CULTURE_WORDS = [
    "culture", "cultural", "heritage", "history", "historical", "museum", "temple",
    "mosque", "church", "market", "food", "hawker", "art", "local", "architecture",
    "tradition", "festival", "shopping",
]

HIGH_CULTURAL_WEIGHT = 0.4
HIGH_NATURAL_WEIGHT = 0.6
MEDIUM_WEIGHT = 0.3

# Where the weights came from, so it can be explained and replaced later.
PROFILE_SOURCE = "Trip interests and request text (temporary until Module 1 weights are available)"


@dataclass(frozen=True)
class PreferenceProfile:
    """Relative weight of nature and culture for one trip; both add up to 1.

    status is "unavailable" when no preference words were found. The weights
    are then None and every attraction gets the neutral "medium" priority.
    """

    natural_weight: float | None
    cultural_weight: float | None
    status: Literal["available", "unavailable"]
    source: str


def _count_matches(text: str, words: list[str]) -> int:
    """Count how many of the words start one of the text's words.

    "markets" matches "market", but "start" does not match "art".
    """
    text_words = re.findall(r"[a-z]+", text)
    return sum(
        1 for word in words if any(text_word.startswith(word) for text_word in text_words)
    )


def load_preference_profile(trip: TripInputSnapshot) -> PreferenceProfile:
    """Derive nature/culture weights from the trip's interests and request text."""
    text = " ".join(trip.interests + [trip.request_text or ""]).lower()
    nature = _count_matches(text, NATURE_WORDS)
    culture = _count_matches(text, CULTURE_WORDS)
    total = nature + culture
    if total == 0:
        return PreferenceProfile(None, None, "unavailable", PROFILE_SOURCE)
    return PreferenceProfile(
        natural_weight=nature / total,
        cultural_weight=culture / total,
        status="available",
        source=PROFILE_SOURCE,
    )


def priority_for(
    attraction_type: str, profile: PreferenceProfile, user_priority: int | None
) -> Priority:
    """Return the priority of one attraction (see the rules at the top of this file)."""
    if user_priority is not None:
        return PRIORITY_BY_USER_CHOICE[user_priority]
    if profile.status == "unavailable":
        return "medium"
    if attraction_type in CULTURAL_TYPES:
        weight = profile.cultural_weight or 0.0
        high_limit = HIGH_CULTURAL_WEIGHT
    elif attraction_type in NATURAL_TYPES:
        weight = profile.natural_weight or 0.0
        high_limit = HIGH_NATURAL_WEIGHT
    else:
        return "medium"
    if weight >= high_limit:
        return "high"
    if weight >= MEDIUM_WEIGHT:
        return "medium"
    return "low"
