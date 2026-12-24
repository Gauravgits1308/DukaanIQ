from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ml_service_name: str = "dukaaniq-ml-service"
    ml_service_version: str = "0.1.0"
    ml_service_env: str = "development"
    ml_service_host: str = "127.0.0.1"
    ml_service_port: int = 8000
    log_level: str = "INFO"


settings = Settings()
