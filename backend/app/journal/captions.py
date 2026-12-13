"""Generate travel captions using DeepSeek."""

import httpx

from app.core.config import settings


class CaptionUnavailable(Exception):
    """DeepSeek could not return a caption."""


def generate_caption(place: str, details: str) -> str:
    """Send only the place and description to DeepSeek."""
    key = settings.deepseek_api_key
    if key is None or not key.get_secret_value().strip():
        raise CaptionUnavailable("The server needs a DeepSeek API key.")
    try:
        response = httpx.post(
            "https://api.deepseek.com/chat/completions",
            headers={"Authorization": f"Bearer {key.get_secret_value().strip()}"},
            json={
                "model": "deepseek-flash",
                "thinking": {"type": "disabled"},
                "max_tokens": 250,
                "messages": [
                    {"role": "system", "content": (
                        "Write one natural social media caption for a travel post. "
                        "Use only the supplied place and details. Do not invent experiences. "
                        "Honor any output language explicitly requested in Details, even if it differs "
                        "from the language of the description. Otherwise write in the main language "
                        "of Details. Default to English if the language is unclear. "
                        "Do not infer the output language from the place name. Return only the caption."
                    )},
                    {"role": "user", "content": f"Location: {place}\nDetails: {details}"},
                ],
            },
            timeout=20.0,
        )
        response.raise_for_status()
        choice = response.json()["choices"][0]
        caption = choice["message"]["content"].strip()
        if not caption or choice["finish_reason"] != "stop":
            raise CaptionUnavailable("DeepSeek did not return a complete caption. Try again.")
        return caption
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 402:
            raise CaptionUnavailable("The DeepSeek account has insufficient balance.") from None
        if exc.response.status_code == 401:
            raise CaptionUnavailable("The server's DeepSeek API key was rejected.") from None
        raise CaptionUnavailable("DeepSeek is unavailable. Try again shortly.") from None
    except (httpx.RequestError, AttributeError, IndexError, KeyError, TypeError, ValueError):
        raise CaptionUnavailable("Could not get a caption from DeepSeek. Try again.") from None
