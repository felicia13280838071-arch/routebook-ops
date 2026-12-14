from functools import lru_cache
from pathlib import Path
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", env_file_encoding="utf-8", extra="ignore")
    amap_web_service_key: SecretStr = SecretStr("")
    amap_js_key: SecretStr = SecretStr("")
    amap_js_security_code: SecretStr = SecretStr("")
    deepseek_api_key: SecretStr = SecretStr("")
    deepseek_model: str = "deepseek-flash"
    kimi_api_key: SecretStr = SecretStr("")
    kimi_base_url: str = "https://api.moonshot.cn/v1"
    kimi_model: str = ""
    routebook_db_path: Path = ROOT / "backend" / "data" / "routebook.sqlite3"
    routebook_demo_mode: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
