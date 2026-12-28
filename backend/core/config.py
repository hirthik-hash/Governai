# backend/core/config.py

from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

# The built-in development secret. It is public (it is in this file), so
# api.bootstrap.build_app() refuses to start in production while it is
# still the configured value.
DEFAULT_JWT_SECRET = "dev-only-secret-change-before-any-real-deployment"

# Environments where the API docs are served (and, in a later step, demo data is allowed).
LOCAL_ENVIRONMENTS = ("development", "test")


class Settings(BaseSettings):
    """
    Central application configuration, loaded from environment
    variables (and .env in development). Every other module should
    import `settings` from here rather than reading os.environ
    directly - this keeps all configuration discoverable in one place.
    """

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # General
    app_env: str = "development"
    debug: bool = True

    # Database (Phase 3+)
    database_url: str = "sqlite:///./governai_dev.db"

    # How SQLite waits for the disk (Phase 7). WAL with FULL is the default: about 1.8 times the write throughput of the SQLite default (DELETE) with every commit still durable. See docs/performance.md.
    #   journal_mode  DELETE (the SQLite default) or WAL (readers and writers do not block each other,
    #                 and a commit syncs the disk once instead of several times)
    #   synchronous   FULL (a commit survives a power cut) or NORMAL (in WAL mode the database stays
    #                 consistent, but the last few commits can be lost in a power cut)
    # They apply to file databases only. Set them with SQLITE_JOURNAL_MODE and SQLITE_SYNCHRONOUS.
    sqlite_journal_mode: Literal["DELETE", "WAL"] = "WAL"
    sqlite_synchronous: Literal["FULL", "NORMAL"] = "FULL"

    # Redis (Phase 3+)
    redis_url: str = "redis://localhost:6379/0"

    # Auth (Phase 3+). The secret must be at least 32 characters.
    jwt_secret_key: str = DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expiry_minutes: int = 60
    # Development only: the password every demo user gets. Never applied
    # when app_env is "production".
    demo_user_password: str = "Demo-Passw0rd-Change-Me"

    # Ollama / AI layer (Phase 4+)
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "mistral:7b-instruct"

    # Browser origins allowed to call the API (Day 101). In .env this is
    # JSON, e.g. CORS_ALLOWED_ORIGINS=["https://app.example.com"]. Never "*":
    # create_app() refuses it.
    cors_allowed_origins: list[str] = ["http://localhost:3000"]

    # Governance thresholds - mirrors the constants currently
    # hardcoded in fsm/transitions.py. Not wired in yet (see note
    # below); this just gives them one obvious future home.
    escalation_timeout_seconds: int = 1800
    hard_denial_risk_threshold: int = 85
    escalation_risk_threshold: int = 40

    # Logging
    log_level: str = "INFO"

    # Abuse protection (Phase 7). See core/rate_limit.py.
    rate_limit_window_seconds: int = 900     # sign-in failures are counted over 15 minutes
    rate_limit_login_failures: int = 5       # per user id and client address
    rate_limit_login_ip_failures: int = 30   # per client address, whatever the user id
    rate_limit_ai_per_minute: int = 20       # AI-backed routes, per signed-in user
    rate_limit_submit_per_minute: int = 60   # access requests, per signed-in user

    def is_local(self) -> bool:
        return self.app_env.strip().lower() in LOCAL_ENVIRONMENTS

    def is_production(self) -> bool:
        return self.app_env == "production"


# Single shared instance - import this, don't instantiate Settings()
# elsewhere.
settings = Settings()
