from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    # App
    app_name: str = "OP Table CV Service"
    debug: bool = False
    log_level: str = "INFO"
    port: int = 8000
    host: str = "0.0.0.0"

    # PostgreSQL
    database_url: str = "postgresql://postgres:postgres@localhost:5432/optable"

    # Redis
    redis_url: str = "redis://localhost:6379"

    # API (Node.js backend)
    api_base_url: str = "http://localhost:3001"
    api_internal_secret: str = "change-me-in-production"

    # Scanner settings (Step 8)
    phash_index_path: str = "/tmp/phash_index.pkl"
    phash_hamming_threshold: int = 10
    scan_max_image_size_mb: float = 5.0
    scan_confidence_threshold: float = 0.7


settings = Settings()
