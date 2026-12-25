"""App fixture pointed at a temp database and a fake Google client."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from gateway.app import create_app
from gateway.config import load_settings
from tests.fakes import FakeGoogle, FakeHttp

PASSWORD = "correct-horse-battery"


class Clock:
    def __init__(self) -> None:
        self.current = datetime(2026, 12, 25, 12, 0, 0)

    def now(self) -> datetime:
        return self.current

    def advance(self, **kwargs) -> None:
        self.current += timedelta(**kwargs)


def write_env(path: Path, **overrides: str) -> None:
    values = {
        "GOOGLE_OAUTH_CLIENT_ID": "client.apps.googleusercontent.com",
        "GOOGLE_OAUTH_CLIENT_SECRET": "test-client-secret",
        "GATEWAY_BASE_URL": "http://127.0.0.1:8787",
        "GATEWAY_DB_PATH": overrides.get("GATEWAY_DB_PATH", "gateway.db"),
        "SESSION_PEPPER": "pepper-at-least-16",
        "DAILY_QUOTA_DEFAULT": "1500",
        "RATE_LIMIT_PER_MINUTE": "30",
        "LOGIN_LIMIT_PER_EMAIL": "5",
        "LOGIN_LIMIT_PER_IP": "20",
        "LOGIN_WINDOW_SECONDS": "60",
    }
    values.update(overrides)
    path.write_text("\n".join(f"{key}={value}" for key, value in values.items()) + "\n", encoding="utf-8")


@pytest.fixture
def world(tmp_path: Path):
    env_path = tmp_path / ".env"
    db_path = tmp_path / "app.db"
    write_env(env_path, GATEWAY_DB_PATH=str(db_path))
    settings = load_settings(env_path)
    clock = Clock()
    http = FakeHttp()
    google = FakeGoogle()
    built: list[tuple] = []

    def factory(app_settings, refresh_token: str, login_customer_id: str | None = None):
        built.append((refresh_token, login_customer_id))
        if google.explode:  # type: ignore[attr-defined]
            raise google.explode  # type: ignore[attr-defined]
        return google

    google.explode = None  # type: ignore[attr-defined]
    app = create_app(settings, now=clock.now, http=http, client_factory=factory)
    client = TestClient(app)
    return SimpleNamespace(
        client=client,
        settings=settings,
        clock=clock,
        http=http,
        google=google,
        built=built,
        db_path=db_path,
        env_path=env_path,
        app=app,
    )


def register(world, email: str = "owner@example.com", password: str = PASSWORD) -> dict:
    response = world.client.post("/v1/auth/register", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}
