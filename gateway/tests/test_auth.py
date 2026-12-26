from datetime import timedelta

from gateway.security import SESSION_DAYS
from tests.conftest import PASSWORD, auth, register


def _web(world) -> dict[str, str]:
    return {"Origin": world.settings.web_app_url}


def test_register_login_me_and_hashes_are_not_the_raw_secrets(world):
    created = register(world)
    blob = world.db_path.read_bytes()
    assert PASSWORD.encode() not in blob
    assert created["session_token"].encode() not in blob
    me = world.client.get("/v1/me", headers=auth(created["session_token"]))
    assert me.status_code == 200
    body = me.json()
    assert body["user"]["email"] == "owner@example.com"
    assert body["quota"] == {"used_today": 0, "limit_today": 1500}
    assert "T" in body["user"]["created_at"]

    logged = world.client.post(
        "/v1/auth/web/login",
        json={"email": "Owner@Example.com", "password": PASSWORD},
        headers=_web(world),
    )
    assert logged.status_code == 200
    assert "session_token" not in logged.json()
    assert logged.json()["user"]["id"] == created["user"]["id"]
    removed = world.client.post(
        "/v1/auth/register", json={"email": "new@example.com", "password": PASSWORD}
    )
    assert removed.status_code == 404
    assert world.client.post(
        "/v1/auth/login", json={"email": "owner@example.com", "password": PASSWORD}
    ).status_code == 404


def test_register_rejects_short_password_and_duplicate_email(world):
    short = world.client.post(
        "/v1/auth/web/register",
        json={"email": "a@b.co", "password": "short"},
        headers=_web(world),
    )
    assert short.status_code == 400
    assert short.json()["error"]["code"] == "invalid_request"
    register(world, "a@b.co")
    again = world.client.post(
        "/v1/auth/web/register",
        json={"email": "a@b.co", "password": PASSWORD},
        headers=_web(world),
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "conflict"


def test_login_unknown_and_wrong_password_are_unauthorized(world):
    register(world)
    missing = world.client.post(
        "/v1/auth/web/login", json={"email": "no@b.co", "password": PASSWORD}, headers=_web(world)
    )
    wrong = world.client.post(
        "/v1/auth/web/login",
        json={"email": "owner@example.com", "password": "not-the-password"},
        headers=_web(world),
    )
    assert missing.status_code == 401
    assert wrong.status_code == 401
    assert missing.json()["error"]["code"] == wrong.json()["error"]["code"] == "unauthorized"


def test_login_is_limited_per_email_and_per_ip(world, tmp_path):
    from gateway.app import create_app
    from gateway.config import load_settings
    from tests.conftest import write_env

    env = tmp_path / "limited.env"
    db = tmp_path / "limited.db"
    write_env(
        env,
        GATEWAY_DB_PATH=str(db),
        LOGIN_LIMIT_PER_EMAIL="2",
        LOGIN_LIMIT_PER_IP="3",
        LOGIN_WINDOW_SECONDS="60",
    )
    settings = load_settings(env)
    app = create_app(settings, now=world.clock.now, http=world.http, client_factory=lambda *args: world.google)
    client = app and __import__("fastapi.testclient", fromlist=["TestClient"]).TestClient(app)
    origin = {"Origin": settings.web_app_url}
    for _ in range(2):
        response = client.post(
            "/v1/auth/web/login",
            json={"email": "a@b.co", "password": "wrong-password"},
            headers=origin,
        )
        assert response.status_code == 401
    blocked = client.post(
        "/v1/auth/web/login", json={"email": "a@b.co", "password": PASSWORD}, headers=origin
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "quota_exceeded"
    assert blocked.json()["error"]["retry_after"] >= 1

    other = client.post(
        "/v1/auth/web/login", json={"email": "b@b.co", "password": "wrong-password"}, headers=origin
    )
    assert other.status_code == 401
    ip_blocked = client.post(
        "/v1/auth/web/login", json={"email": "c@b.co", "password": "wrong-password"}, headers=origin
    )
    assert ip_blocked.status_code == 429

    world.clock.advance(seconds=61)
    after = client.post(
        "/v1/auth/web/login", json={"email": "a@b.co", "password": "wrong-password"}, headers=origin
    )
    assert after.status_code == 401


def test_session_expires_after_30_days(world):
    created = register(world)
    headers = auth(created["session_token"])
    world.clock.advance(days=SESSION_DAYS - 1)
    assert world.client.get("/v1/me", headers=headers).status_code == 200
    world.clock.advance(days=1, seconds=1)
    expired = world.client.get("/v1/me", headers=headers)
    assert expired.status_code == 401
    assert expired.json()["error"]["code"] == "unauthorized"


def test_logout_and_delete_account(world):
    created = register(world)
    headers = auth(created["session_token"])
    assert world.client.post("/v1/auth/logout", headers=headers).json() == {}
    assert world.client.get("/v1/me", headers=headers).status_code == 401

    logged_in = world.client.post(
        "/v1/auth/web/login",
        json={"email": "owner@example.com", "password": PASSWORD},
        headers=_web(world),
    )
    assert logged_in.status_code == 200
    web = {"Origin": world.settings.web_app_url}
    bad = world.client.request(
        "DELETE", "/v1/me", headers=web, json={"password": "nope-nope-nope"}
    )
    assert bad.status_code == 401
    gone = world.client.request("DELETE", "/v1/me", headers=web, json={"password": PASSWORD})
    assert gone.status_code == 200
    assert gone.json() == {}
    assert world.client.get("/v1/me", headers=web).status_code == 401
    again = world.client.post(
        "/v1/auth/web/login",
        json={"email": "owner@example.com", "password": PASSWORD},
        headers=_web(world),
    )
    assert again.status_code == 401


def test_register_and_login_reject_cross_site_form(world):
    plain = '{"email":"attacker@example.com","password":"correct-horse-battery"}'
    no_origin = world.client.post(
        "/v1/auth/web/register",
        content=plain,
        headers={"Content-Type": "text/plain"},
    )
    assert no_origin.status_code == 403
    assert no_origin.json()["error"]["code"] == "invalid_request"
    assert "set-cookie" not in {key.lower() for key in no_origin.headers}

    text = world.client.post(
        "/v1/auth/web/register",
        content=plain,
        headers={"Origin": world.settings.web_app_url, "Content-Type": "text/plain"},
    )
    assert text.status_code == 403
    assert text.json()["error"]["code"] == "invalid_request"
    login = world.client.post(
        "/v1/auth/web/login",
        content=plain,
        headers={"Origin": world.settings.web_app_url, "Content-Type": "text/plain"},
    )
    assert login.status_code == 403
    assert login.json()["error"]["code"] == "invalid_request"

    created = world.client.post(
        "/v1/auth/web/register",
        content=plain,
        headers={"Origin": world.settings.web_app_url, "Content-Type": "application/json; charset=utf-8"},
    )
    assert created.status_code == 200
    assert "agk_session" in created.headers.get("set-cookie", "")
    stale = world.client.post(
        "/v1/auth/logout",
        content="not-json",
        headers={"Origin": world.settings.web_app_url, "Content-Type": "text/plain"},
    )
    assert stale.status_code == 403
    assert world.client.get("/v1/me").status_code == 200


def test_register_is_limited_per_ip(world, tmp_path):
    from gateway.app import create_app
    from gateway.config import load_settings
    from tests.conftest import write_env

    env = tmp_path / "register-limit.env"
    write_env(env, GATEWAY_DB_PATH=str(tmp_path / "register-limit.db"), LOGIN_LIMIT_PER_IP="2")
    settings = load_settings(env)
    app = create_app(settings, now=world.clock.now, http=world.http, client_factory=lambda *a: world.google)
    client = __import__("fastapi.testclient", fromlist=["TestClient"]).TestClient(app)
    origin = {"Origin": settings.web_app_url}
    first = client.post(
        "/v1/auth/web/register", json={"email": "a@b.co", "password": PASSWORD}, headers=origin
    )
    second = client.post(
        "/v1/auth/web/register", json={"email": "b@b.co", "password": PASSWORD}, headers=origin
    )
    assert first.status_code == 200
    assert second.status_code == 200
    blocked = client.post(
        "/v1/auth/web/register", json={"email": "c@b.co", "password": PASSWORD}, headers=origin
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "quota_exceeded"
    assert blocked.json()["error"]["retry_after"] >= 1


def test_missing_bearer_is_unauthorized(world):
    response = world.client.get("/v1/me")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"
