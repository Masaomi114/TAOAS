"""DeepSeek chat-completion provider used by backend modules."""

from abc import ABC, abstractmethod
from typing import Any, Literal, Sequence

import httpx
from pydantic import BaseModel, ConfigDict, Field

from app.integrations.base import ExternalServiceError, post_json

DEEPSEEK_SERVICE = "DeepSeek"
DEEPSEEK_TIMEOUT_SECONDS = 60.0

# How much the model reasons before answering ("none" turns reasoning off).
ReasoningEffort = Literal["none", "low", "high", "max"]


class ChatMessage(BaseModel):
    """One message in a model conversation."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1)


class LanguageProvider(ABC):
    """Interface for language-model providers used by backend modules."""

    @abstractmethod
    def complete(
        self,
        messages: Sequence[ChatMessage],
        *,
        response_format: Literal["text", "json_object"] = "text",
        temperature: float = 0.3,
        reasoning_effort: ReasoningEffort | None = None,
        max_tokens: int = 1200,
    ) -> str:
        """Return the assistant response for the supplied conversation."""


class DeepSeekProvider(LanguageProvider):
    """Small provider around DeepSeek's OpenAI-compatible Chat API."""

    def __init__(
        self,
        api_key: str | None,
        model: str = "deepseek-flash",
        base_url: str = "https://api.deepseek.com",
        http_client: httpx.Client | None = None,
        reasoning_effort: ReasoningEffort = "none",
    ) -> None:
        self.api_key = api_key
        self.model = model.strip()
        self.base_url = base_url.rstrip("/")
        self.http_client = http_client
        # Used by every request that does not choose its own effort.
        self.reasoning_effort = reasoning_effort

    def complete(
        self,
        messages: Sequence[ChatMessage],
        *,
        response_format: Literal["text", "json_object"] = "text",
        temperature: float = 0.3,
        reasoning_effort: ReasoningEffort | None = None,
        max_tokens: int = 1200,
    ) -> str:
        """Return assistant text or raise a sanitized service error.

        Leave reasoning_effort as None to use the provider's configured effort.
        """
        if not self.api_key:
            raise ExternalServiceError(DEEPSEEK_SERVICE, "API key is not configured")
        if not self.model:
            raise ExternalServiceError(DEEPSEEK_SERVICE, "model name is not configured")
        if not messages:
            raise ValueError("messages must contain at least one item")
        if not 0 <= temperature <= 2:
            raise ValueError("temperature must be between 0 and 2")
        if not 1 <= max_tokens <= 384_000:
            raise ValueError("max_tokens must be between 1 and 384000")

        request_body: dict[str, Any] = {
            "model": self.model,
            "messages": [message.model_dump() for message in messages],
            "temperature": temperature,
            "reasoning_effort": reasoning_effort or self.reasoning_effort,
            "max_tokens": max_tokens,
        }
        if response_format == "json_object":
            request_body["response_format"] = {"type": "json_object"}

        result = post_json(
            DEEPSEEK_SERVICE,
            f"{self.base_url}/chat/completions",
            request_body,
            headers={"Authorization": f"Bearer {self.api_key}"},
            client=self.http_client,
            timeout_seconds=DEEPSEEK_TIMEOUT_SECONDS,
        )
        try:
            content = result["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            raise ExternalServiceError(DEEPSEEK_SERVICE, "sent an unexpected response format")
        if not isinstance(content, str) or not content.strip():
            raise ExternalServiceError(DEEPSEEK_SERVICE, "returned an empty response")
        return content
