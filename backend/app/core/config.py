import os
from functools import lru_cache
from pydantic import SecretStr
from app.core.app_config import APP_CONFIG

try:
    from pydantic_settings import BaseSettings, SettingsConfigDict
except ImportError:
    from pydantic import BaseModel
    class BaseSettings(BaseModel):  # type: ignore[no-redef]
        def __init__(self, **kwargs):
            super().__init__(**kwargs)
            for field in self.model_fields:
                env_val = os.getenv(field)
                if env_val is not None:
                    try:
                        f_type = self.model_fields[field].annotation
                        if f_type is int:
                            setattr(self, field, int(env_val))
                        elif f_type is bool:
                            setattr(self, field, env_val.lower() in ("true", "1", "yes"))
                        elif f_type is SecretStr:
                            setattr(self, field, SecretStr(env_val))
                        else:
                            setattr(self, field, env_val)
                    except Exception:
                        setattr(self, field, env_val)

    def SettingsConfigDict(**kwargs):  # type: ignore[no-redef]
        return kwargs


class Settings(BaseSettings):
    # Public policy details only. Publication requires completing every disclosure.
    LEGAL_POLICIES_PUBLISHED: bool = False
    LEGAL_OPERATOR_NAME: str = ""
    LEGAL_OPERATOR_ADDRESS: str = ""
    LEGAL_PRIVACY_EMAIL: str = ""
    LEGAL_JURISDICTION: str = ""
    LEGAL_PROCESSING_DISCLOSURE: str = ""
    LEGAL_RETENTION_DISCLOSURE: str = ""
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Database
    DATABASE_URL: str = "postgresql+psycopg2://meetpilot:meetpilot@localhost:5432/meetpilot"

    # Redis / Celery
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/1"

    # Self-hosted upstream Vexa; service credentials stay on the backend.
    VEXA_API_URL: str = "http://vexa:8056"
    VEXA_ADMIN_URL: str = "http://vexa:8001"
    VEXA_BOT_AUTH_URL: str = "http://vexa:8099"
    VEXA_NOVNC_URL: str = "http://localhost:6080/vnc_lite.html?scale=true"
    BOT_AUTH_DIR: str = "/app/bot_auth"
    VEXA_ADMIN_TOKEN: str = ""
    VEXA_STT_TOKEN: str = ""
    VEXA_TTS_TOKEN: str = ""
    VEXA_REDIS_URL: str = ""

    # Auth (Legacy JWT & Clerk)
    JWT_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14

    # Clerk Auth
    CLERK_PUBLISHABLE_KEY: str = ""
    CLERK_SECRET_KEY: str = ""
    CLERK_JWKS_URL: str = ""
    CLERK_ISSUER_URL: str = ""
    ALLOW_UNVERIFIED_JWT: bool = False

    # Server-side inference credentials. Provider selection remains in app_config.
    OPENAI_API_KEY: SecretStr = SecretStr("")


    # Gemini & AI Configuration (Configurable Quotas & Models)
    GEMINI_API_KEY: str = ""
    GEMINI_TEXT_MODEL: str = "gemini-2.5-flash"
    GEMINI_AUDIO_MODEL: str = "gemini-2.5-flash"
    GEMINI_FALLBACK_MODEL: str = "gemini-3-flash-preview"
    GEMINI_EMBEDDING_MODEL: str = "gemini-embedding-001"
    GEMINI_RPM_LIMIT: int = APP_CONFIG.ai.remote_rpm_limit
    GEMINI_TPM_LIMIT: int = 1000000
    GEMINI_RPD_LIMIT: int = 1500

    # Local Zero-Cost Inference Engines
    USE_LOCAL_WHISPER: bool = APP_CONFIG.transcription.provider == "local"
    USE_LOCAL_EMBEDDINGS: bool = APP_CONFIG.embeddings.provider == "ollama"

    # Hugging Face ZeroGPU Space (Self-Hosted Whisper + PyAnnote Diarization)
    HF_SPACE_ID: str = APP_CONFIG.transcription.hf_space_id
    HF_API_TOKEN: str = ""
    HF_SPACE_TIMEOUT_SECONDS: int = 600

    # Storage (local | s3)
    STORAGE_BACKEND: str = APP_CONFIG.storage_provider
    STORAGE_DIR: str = APP_CONFIG.storage_dir
    S3_BUCKET: str = ""
    S3_ENDPOINT_URL: str = ""
    S3_REGION: str = "auto"
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_PUBLIC_BASE_URL: str = ""

    # App URLs & Billing (Stripe)
    APP_BASE_URL: str = "http://localhost:3000"
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    STRIPE_PRICE_STARTUP_MONTHLY: str = ""
    STRIPE_PRICE_STARTUP_ANNUAL: str = ""
    STRIPE_PRICE_PRO_MONTHLY: str = ""
    STRIPE_PRICE_PRO_ANNUAL: str = ""

    # Transactional Email (Resend)
    RESEND_API_KEY: str = ""
    RESEND_FROM_EMAIL: str = "huddleup <notifications@huddleup.ai>"

    # CORS
    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:5173"

    # Third-Party Integrations & Encryption at rest
    ENCRYPTION_SECRET_KEY: str = ""
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = "http://localhost:3000/oauth/google/callback"
    ZOOM_CLIENT_ID: str = ""
    ZOOM_CLIENT_SECRET: str = ""
    ZOOM_REDIRECT_URI: str = "http://localhost:3000/oauth/zoom/callback"
    ZOOM_WEBHOOK_SECRET_TOKEN: str = ""

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]



@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
