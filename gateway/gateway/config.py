"""Load gateway/.env. No defaults and no process-environment fallback."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from gateway.errors import ConfigError

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"

REQUIRED = (
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "GATEWAY_BASE_URL",
    "GATEWAY_DB_PATH",
    "SESSION_PEPPER",
    "DAILY_QUOTA_DEFAULT",
    "RATE_LIMIT_PER_MINUTE",
    "LOGIN_LIMIT_PER_EMAIL",
    "LOGIN_LIMIT_PER_IP",
    "LOGIN_WINDOW_SECONDS",
    "WEB_APP_URL",
)


def parse_env_file(path: Path) -> dict[str, str]:
    if not path.is_file():
        raise ConfigError(
            f"Missing {path.name}. Copy .env.example to .env and set every name before start."
        )
    values: dict[str, str] = {}
    for line_no, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            raise ConfigError(f"{path.name}:{line_no} is not KEY=VALUE.")
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        if not key:
            raise ConfigError(f"{path.name}:{line_no} has an empty name.")
        values[key] = value
    return values


def _required(values: dict[str, str]) -> dict[str, str]:
    missing = [key for key in REQUIRED if not values.get(key, "").strip()]
    if missing:
        raise ConfigError(
            "Refusing to start. Set these names in gateway/.env: " + ", ".join(missing)
        )
    return values


def _positive_int(values: dict[str, str], key: str) -> int:
    raw = values[key].strip()
    try:
        number = int(raw)
    except ValueError:
        raise ConfigError(f"{key} in gateway/.env must be a positive integer.") from None
    if number < 1:
        raise ConfigError(f"{key} in gateway/.env must be a positive integer.")
    return number


@dataclass(frozen=True)
class Settings:
    google_oauth_client_id: str
    google_oauth_client_secret: str
    gateway_base_url: str
    gateway_db_path: str
    session_pepper: str
    daily_quota_default: int
    rate_limit_per_minute: int
    login_limit_per_email: int
    login_limit_per_ip: int
    login_window_seconds: int
    web_app_url: str

    @property
    def oauth_redirect_uri(self) -> str:
        return self.gateway_base_url.rstrip("/") + "/v1/google/callback"

    @property
    def google_signin_redirect_uri(self) -> str:
        return self.gateway_base_url.rstrip("/") + "/v1/auth/google/callback"


def load_settings(path: Path | None = None) -> Settings:
    env_path = path or ENV_PATH
    values = _required(parse_env_file(env_path))
    pepper = values["SESSION_PEPPER"]
    if len(pepper) < 16:
        raise ConfigError("SESSION_PEPPER in gateway/.env must be at least 16 characters.")
    base = values["GATEWAY_BASE_URL"].strip().rstrip("/")
    if not (base.startswith("http://") or base.startswith("https://")):
        raise ConfigError("GATEWAY_BASE_URL in gateway/.env must be an http(s) URL.")
    web_app = _origin(values["WEB_APP_URL"], "WEB_APP_URL")
    return Settings(
        google_oauth_client_id=values["GOOGLE_OAUTH_CLIENT_ID"].strip(),
        google_oauth_client_secret=values["GOOGLE_OAUTH_CLIENT_SECRET"].strip(),
        gateway_base_url=base,
        gateway_db_path=values["GATEWAY_DB_PATH"].strip(),
        session_pepper=pepper,
        daily_quota_default=_positive_int(values, "DAILY_QUOTA_DEFAULT"),
        rate_limit_per_minute=_positive_int(values, "RATE_LIMIT_PER_MINUTE"),
        login_limit_per_email=_positive_int(values, "LOGIN_LIMIT_PER_EMAIL"),
        login_limit_per_ip=_positive_int(values, "LOGIN_LIMIT_PER_IP"),
        login_window_seconds=_positive_int(values, "LOGIN_WINDOW_SECONDS"),
        web_app_url=web_app,
    )


def _origin(raw: str, key: str) -> str:
    from urllib.parse import urlsplit

    cleaned = raw.strip()
    parts = urlsplit(cleaned)
    if (
        parts.scheme not in {"http", "https"}
        or not parts.netloc
        or parts.path not in {"", "/"}
        or parts.query
        or parts.fragment
        or parts.username
        or parts.password
    ):
        raise ConfigError(f"{key} in gateway/.env must be an http(s) origin with no path.")
    return f"{parts.scheme}://{parts.netloc}"
