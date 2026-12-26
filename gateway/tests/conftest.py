"""App fixture pointed at a temp database and a fake Google client."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from gateway.app import create_app
from gateway.config import load_settings
from gateway.db import User
from tests.fakes import FakeGoogle, FakeHttp, ScriptedSignin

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
        "WEB_APP_URL": "http://127.0.0.1:5174",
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
    signin = ScriptedSignin()
    app = create_app(
        settings,
        now=clock.now,
        http=http,
        client_factory=factory,
        signin_exchange=signin.exchange,
        signin_verify=signin.verify,
    )
    client = TestClient(app)
    return SimpleNamespace(
        client=client,
        settings=settings,
        clock=clock,
        http=http,
        google=google,
        signin=signin,
        built=built,
        db_path=db_path,
        env_path=env_path,
        app=app,
    )


def origin_headers(app) -> dict[str, str]:
    return {"Origin": app.state.settings.web_app_url}


def register(world, email: str = "owner@example.com", password: str = PASSWORD, *, plan: str = "pro", client=None, app=None) -> dict:
    """Web register, optional plan, then a desktop session. Ads tests need a pro bearer token."""
    client = client or world.client
    app = app or world.app
    headers = origin_headers(app)
    response = client.post("/v1/auth/web/register", json={"email": email, "password": password}, headers=headers)
    assert response.status_code == 200, response.text
    if plan != "free":
        database = app.state.session_factory()
        try:
            user = database.query(User).filter(User.email == email.strip().lower()).one()
            user.plan = plan
            user.plan_expires_at = None
            database.commit()
        finally:
            database.close()
    begun = client.post("/v1/auth/desktop/begin")
    assert begun.status_code == 200, begun.text
    payload = begun.json()
    approved = client.post(
        "/v1/auth/desktop/approve", json={"handle": payload["handle"]}, headers=headers
    )
    assert approved.status_code == 200, approved.text
    claimed = client.post(
        "/v1/auth/desktop/claim",
        json={"handle": payload["handle"], "poll_secret": payload["poll_secret"]},
    )
    assert claimed.status_code == 200, claimed.text
    body = claimed.json()
    assert body["status"] == "done"
    assert payload["poll_secret"].encode() not in Path(app.state.settings.gateway_db_path).read_bytes()
    return {"session_token": body["session_token"], "user": body["user"]}


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}
