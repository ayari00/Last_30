"""Abstract AI provider interface and custom exceptions."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)


class AIProviderUnavailableError(RuntimeError):
    """Raised when no AI provider is configured or the upstream AI service fails/times out."""


class AIOutputValidationError(ValueError):
    """Raised when an AI provider returns malformed or schema-invalid output."""


@dataclass(frozen=True)
class AIStatusInfo:
    available: bool
    provider: str
    model: str
    reason: str
    privacy_notice: str


class AIProvider(ABC):
    """Modular interface for structured LLM calls."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Human-readable provider identifier."""

    @property
    @abstractmethod
    def model_name(self) -> str:
        """Configured model identifier."""

    @abstractmethod
    def generate_structured_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
        image_bytes: bytes | None = None,
        mime_type: str | None = None,
    ) -> T:
        """Call the LLM and return a validated Pydantic model instance."""
