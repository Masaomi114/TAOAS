"""Generate travel captions through the shared language provider."""

from app.integrations import registry
from app.integrations.base import ExternalServiceError
from app.integrations.deepseek import ChatMessage


class CaptionUnavailable(Exception):
    """The language provider could not return a caption."""


def generate_caption(place: str, details: str) -> str:
    """Send only the place and description to the configured provider."""
    messages = [
        ChatMessage(
            role="system",
            content=(
                "Write one natural social media caption for a travel post. "
                "Use only the supplied place and details. Do not invent experiences. "
                "Honor any output language explicitly requested in Details, even if it differs "
                "from the language of the description. Otherwise write in the main language "
                "of Details. Default to English if the language is unclear. "
                "Do not infer the output language from the place name. Return only the caption."
            ),
        ),
        ChatMessage(role="user", content=f"Location: {place}\nDetails: {details}"),
    ]
    try:
        provider = registry.get_language_provider()
        caption = provider.complete(messages, temperature=0.8, max_tokens=250).strip()
    except ExternalServiceError:
        raise CaptionUnavailable("DeepSeek is unavailable. Try again shortly.") from None
    if not caption:
        raise CaptionUnavailable("DeepSeek did not return a caption. Try again.")
    return caption
