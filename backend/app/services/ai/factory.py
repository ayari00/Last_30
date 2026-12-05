"""Factory and status inspection for configured AI provider."""

from app.core.config import get_settings
from app.services.ai.base import AIProvider, AIProviderUnavailableError, AIStatusInfo
from app.services.ai.gemini_provider import GeminiAIProvider
from app.services.ai.openai_provider import OpenAICompatibleProvider

PRIVACY_NOTICE = (
    "Only your scenario summary and aggregated figures are shared when requesting AI analysis."
)


def get_ai_status() -> AIStatusInfo:
    """Return non-sensitive AI configuration status."""
    settings = get_settings()
    if settings.ai_provider == "none":
        return AIStatusInfo(
            available=False,
            provider="none",
            model=settings.ai_model,
            reason="Natural-language AI assistant is disabled; manual scenario modeling remains active.",
            privacy_notice=PRIVACY_NOTICE,
        )
    if settings.ai_provider == "gemini":
        if not settings.gemini_api_key.strip():
            return AIStatusInfo(
                available=False,
                provider="gemini",
                model=settings.ai_model,
                reason="Natural-language AI assistant is not configured on this server.",
                privacy_notice=PRIVACY_NOTICE,
            )
        return AIStatusInfo(
            available=True,
            provider="gemini",
            model=settings.ai_model,
            reason="AI assistant ready.",
            privacy_notice=PRIVACY_NOTICE,
        )
    if settings.ai_provider == "openai_compatible":
        if not settings.openai_api_key.strip():
            return AIStatusInfo(
                available=False,
                provider="openai_compatible",
                model=settings.ai_model,
                reason="Natural-language AI assistant is not configured on this server.",
                privacy_notice=PRIVACY_NOTICE,
            )
        return AIStatusInfo(
            available=True,
            provider="openai_compatible",
            model=settings.ai_model,
            reason="AI assistant ready.",
            privacy_notice=PRIVACY_NOTICE,
        )
    return AIStatusInfo(
        available=False,
        provider=settings.ai_provider,
        model=settings.ai_model,
        reason="Unknown AI provider configuration.",
        privacy_notice=PRIVACY_NOTICE,
    )


def get_ai_provider() -> AIProvider:
    """Instantiate the configured AIProvider or raise AIProviderUnavailableError."""
    settings = get_settings()
    status_info = get_ai_status()
    if not status_info.available:
        raise AIProviderUnavailableError(status_info.reason)

    if settings.ai_provider == "gemini":
        return GeminiAIProvider(
            api_key=settings.gemini_api_key,
            model=settings.ai_model,
            timeout_seconds=settings.ai_timeout_seconds,
        )
    if settings.ai_provider == "openai_compatible":
        return OpenAICompatibleProvider(
            api_key=settings.openai_api_key,
            base_url=settings.openai_base_url,
            model=settings.ai_model,
            timeout_seconds=settings.ai_timeout_seconds,
        )
    raise AIProviderUnavailableError(status_info.reason)
