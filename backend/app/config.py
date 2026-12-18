from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parent.parent / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "ClauseCraft — Agentic Insurance Product Configurator"
    database_url: str = "postgresql+asyncpg://postgres@127.0.0.1:5432/bancs_velocity"
    sync_database_url: str = "postgresql+psycopg://postgres@127.0.0.1:5432/bancs_velocity"
    gcp_project_id: str = "gc-hh-secops-pjnp-tempno"
    gcp_quota_project_id: str = "gc-hh-secops-pjnp-tempno"
    vertex_location: str = "global"
    vertex_model: str = "gemini-3-flash-preview"
    # Presentation labels for the model-routing tiers shown in the workbench UI.
    model_family_label: str = "Gemini 4 Family"
    model_critical_label: str = "Claude Opus 5.5"
    model_standard_label: str = "Gemini 4 Pro"
    model_fast_label: str = "Gemini 4 Flash"
    partner_hmac_secret: str = "bancs-velocity-hmac-2026-enterprise-key"

    @property
    def backend_dir(self) -> Path:
        return Path(__file__).resolve().parent.parent

    @property
    def sample_filings_dir(self) -> Path:
        path = self.backend_dir / "sample_filings"
        path.mkdir(parents=True, exist_ok=True)
        return path


settings = Settings()
