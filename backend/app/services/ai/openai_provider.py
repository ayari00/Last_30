"""OpenAI-compatible HTTP AI provider implementation."""

import base64
import json
import logging
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.services.ai.base import (
    AIOutputValidationError,
    AIProvider,
    AIProviderUnavailableError,
)
from app.services.ai.gemini_provider import extract_json_text

logger = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)


class OpenAICompatibleProvider(AIProvider):
    """AIProvider supporting OpenAI-compatible chat completions APIs."""

    def __init__(
        self,
        api_key: str,
        base_url: str,
        model: str,
        timeout_seconds: int = 30,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._timeout_seconds = timeout_seconds

    @property
    def provider_name(self) -> str:
        return "openai_compatible"

    @property
    def model_name(self) -> str:
        return self._model

    def generate_structured_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
        image_bytes: bytes | None = None,
        mime_type: str | None = None,
    ) -> T:
        schema_hint = json.dumps(response_model.model_json_schema(), indent=2)
        text_prompt = (
            f"{user_prompt}\n\nRespond strictly with JSON conforming to this schema:\n{schema_hint}"
        )

        if image_bytes is not None and mime_type:
            b64 = base64.b64encode(image_bytes).decode("ascii")
            user_content: object = [
                {"type": "text", "text": text_prompt},
                {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{b64}"}},
            ]
        else:
            user_content = text_prompt

        payload = {
            "model": self._model,
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
        }

        try:
            with httpx.Client(timeout=self._timeout_seconds) as client:
                resp = client.post(
                    f"{self._base_url}/chat/completions",
                    headers={
                        "Authorization": f"Bearer {self._api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
                resp.raise_for_status()
                body = resp.json()
        except Exception as exc:
            logger.warning("OpenAI-compatible provider call failed (%s).", type(exc).__name__)
            raise AIProviderUnavailableError(
                "AI service is currently unavailable or timed out."
            ) from exc

        try:
            content = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise AIOutputValidationError("Unexpected AI provider response structure.") from exc

        try:
            return response_model.model_validate_json(extract_json_text(str(content)))
        except ValidationError as exc:
            logger.warning("AI output failed schema validation (%s).", response_model.__name__)
            raise AIOutputValidationError(
                "AI returned an invalid or incomplete structured response."
            ) from exc
