"""Google Gemini AI provider implementation."""

import json
import logging
import re
import time
from typing import TypeVar

from google import genai
from google.genai import types
from pydantic import BaseModel, ValidationError

from app.services.ai.base import (
    AIOutputValidationError,
    AIProvider,
    AIProviderUnavailableError,
)

logger = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)

FALLBACK_GEMINI_MODELS = (
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
)

_MODEL_COOLDOWN_SECONDS = 120.0
_model_cooldown_until: dict[str, float] = {}


def clear_model_cooldowns() -> None:
    """Reset in-memory Gemini model cooldown state (mainly for deterministic tests)."""
    _model_cooldown_until.clear()


def extract_json_text(raw_text: str) -> str:
    """Strip optional markdown code fences around JSON responses."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


class GeminiAIProvider(AIProvider):
    """AIProvider backed by the official google-genai SDK with model fallback on transient errors."""

    def __init__(self, api_key: str, model: str, timeout_seconds: int = 30) -> None:
        self._api_key = api_key
        self._model = model
        self._timeout_seconds = timeout_seconds
        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=timeout_seconds * 1000),
        )

    @property
    def provider_name(self) -> str:
        return "gemini"

    @property
    def model_name(self) -> str:
        return self._model

    def _candidate_models(self) -> list[str]:
        candidates = list(dict.fromkeys(m for m in (self._model, *FALLBACK_GEMINI_MODELS) if m))
        now = time.monotonic()
        healthy = [m for m in candidates if _model_cooldown_until.get(m, 0.0) <= now]
        cooled = [m for m in candidates if _model_cooldown_until.get(m, 0.0) > now]
        return [*healthy, *cooled]

    def generate_structured_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
        image_bytes: bytes | None = None,
        mime_type: str | None = None,
    ) -> T:
        schema_hint = json.dumps(response_model.model_json_schema(), indent=2)
        contents: list[object] = [
            f"{user_prompt}\n\nRespond strictly with JSON conforming to this schema:\n{schema_hint}"
        ]
        if image_bytes is not None and mime_type:
            contents.append(types.Part.from_bytes(data=image_bytes, mime_type=mime_type))

        response = None
        last_exc: Exception | None = None
        candidates = self._candidate_models()
        for idx, model_candidate in enumerate(candidates):
            has_more_candidates = idx < len(candidates) - 1
            attempt_timeout = min(self._timeout_seconds, 12) if has_more_candidates else self._timeout_seconds
            try:
                response = self._client.models.generate_content(
                    model=model_candidate,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=system_prompt,
                        temperature=0.1,
                        response_mime_type="application/json",
                        http_options=types.HttpOptions(timeout=attempt_timeout * 1000),
                    ),
                )
                _model_cooldown_until.pop(model_candidate, None)
                break
            except Exception as exc:
                last_exc = exc
                status_code = getattr(exc, "code", None)
                logger.warning(
                    "Gemini model '%s' failed (%s, code=%s).",
                    model_candidate,
                    type(exc).__name__,
                    status_code,
                )
                # Only fall back on upstream overload/timeout/deprecation errors, not auth failures
                if status_code in (401, 403):
                    break
                _model_cooldown_until[model_candidate] = time.monotonic() + _MODEL_COOLDOWN_SECONDS

        if response is None:
            raise AIProviderUnavailableError(
                "AI service is currently unavailable or experiencing high demand."
            ) from last_exc

        raw_text = getattr(response, "text", None) or ""
        if not raw_text.strip():
            raise AIOutputValidationError("AI provider returned an empty response.")

        try:
            return response_model.model_validate_json(extract_json_text(raw_text))
        except ValidationError as exc:
            logger.warning("Gemini output failed schema validation (%s).", response_model.__name__)
            raise AIOutputValidationError(
                "AI returned an invalid or incomplete structured response."
            ) from exc
