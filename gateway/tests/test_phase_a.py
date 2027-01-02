"""Phase A: Google sign-in, cookie sessions, desktop hand-off, plans, account delete."""

from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

from gateway.admin import main
from gateway.app import create_app
from gateway.config import load_settings
from gateway.db import AuditLog, DesktopHandoff, QuotaEvent, SessionToken, User
from gateway.google_oauth import code_challenge
from gateway.google_signin import STATE_COOKIE, exchange_signin_code, unseal_state
from tests.conftest import PASSWORD, auth, register, write_env

_CODE = re.compile(r"^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$")


def _attrs(response, name: str) -> set[str]:
    headers = response.headers.get_list("set-cookie")
    match = [value for value in headers if value.startswith(name + "=")]
    assert match, headers
    return {part.strip().lower() for part in match[0].split(";")[1:]}


def _claims(**overrides) -> dict:
    claims = {
        "sub": "sub-ada",
        "email": "ada@example.com",
        "email_verified": True,
        "name": "Ada",
    }
    claims.update(overrides)
    return claims


def _google(world, claims: dict, next_path: str = "/", *, state: str | None = None):
    world.signin.claims = claims
    world.signin.fail_exchange = False
    start = world.client.get(
        "/v1/auth/google/start", params={"next": next_path}, follow_redirects=False
    )
    assert start.status_code == 302, start.text
    query = parse_qs(urlparse(start.headers["location"]).query)
    chosen = query["state"][0] if state is None else state
    callback = world.client.get(
        "/v1/auth/google/callback",
        params={"code": "good-code", "state": chosen},
        follow_redirects=False,
    )
    return start, callback, query


def _users(world) -> list[User]:
    database = world.app.state.session_factory()
    try:
        return database.query(User).all()
    finally:
        database.close()


def test_google_signin_creates_then_finds_by_sub_and_rejects_bad_cases(world):
    start, callback, query = _google(world, _claims(), "/account")
    assert query["scope"] == ["openid email profile"]
    assert query["prompt"] == ["select_account"]
    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == ["http://127.0.0.1:8787/v1/auth/google/callback"]
    assert "access_type" not in query
    sealed = start.cookies.get(STATE_COOKIE)
    opened = unseal_state(world.settings, sealed, world.clock.now())
    assert opened is not None
    assert code_challenge(opened["verifier"]) == query["code_challenge"][0]
    assert callback.status_code == 302
    assert callback.headers["location"] == "http://127.0.0.1:5174/account"
    assert world.signin.exchanged[-1]["verifier"] == opened["verifier"]
    me = world.client.get("/v1/me")
    assert me.status_code == 200
    first = me.json()["user"]
    assert first["email"] == "ada@example.com"
    assert first["name"] == "Ada"
    assert first["auth_methods"] == ["google"]
    assert b"fake-id-token" not in world.db_path.read_bytes()

    _start2, again, _query2 = _google(world, _claims(name="Ada Lovelace"))
    assert again.headers["location"] == "http://127.0.0.1:5174/"
    second = world.client.get("/v1/me").json()["user"]
    assert second["id"] == first["id"]
    assert second["name"] == "Ada Lovelace"
    assert len(_users(world)) == 1

    world.client.cookies.clear()
    world.client.post(
        "/v1/auth/web/register",
        json={"email": "taken@example.com", "password": PASSWORD},
        headers={"Origin": world.settings.web_app_url},
    )
    _start3, blocked, _query3 = _google(world, _claims(sub="other-sub", email="taken@example.com", name="Other"))
    assert blocked.headers["location"] == "http://127.0.0.1:5174/signin?error=email_exists"
    owner = next(user for user in _users(world) if user.email == "taken@example.com")
    assert owner.google_sub is None
    assert owner.password_hash

    before = len(_users(world))
    _start4, unverified, _query4 = _google(world, _claims(sub="no-verify", email="new@example.com", email_verified=False))
    assert unverified.headers["location"].endswith("/signin?error=google_failed")
    _start5, bad_state, _query5 = _google(world, _claims(sub="bad-state", email="other@example.com"), state="nope")
    assert bad_state.headers["location"].endswith("/signin?error=google_failed")
    _start6, evil, _query6 = _google(world, _claims(sub="evil-sub", email="safe@example.com"), "//evil.com")
    assert evil.headers["location"] == "http://127.0.0.1:5174/"
    assert "evil.com" not in evil.headers["location"]
    assert len(_users(world)) == before + 1


def test_cookie_flags_origin_and_carrier_are_separate(world, tmp_path):
    created = world.client.post(
        "/v1/auth/web/register",
        json={"email": "owner@example.com", "password": PASSWORD},
        headers={"Origin": world.settings.web_app_url},
    )
    assert created.status_code == 200
    assert "session_token" not in created.json()
    attrs = _attrs(created, "agk_session")
    assert "httponly" in attrs
    assert "samesite=lax" in attrs
    assert "path=/" in attrs
    assert "secure" not in attrs
    assert not any(part.startswith("domain=") for part in attrs)
    web_token = world.client.cookies.get("agk_session")
    assert world.client.get("/v1/me").status_code == 200
    allowed = world.client.options(
        "/v1/me",
        headers={
            "Origin": world.settings.web_app_url,
            "Access-Control-Request-Method": "GET",
        },
    )
    assert allowed.headers.get("access-control-allow-origin") == world.settings.web_app_url
    assert allowed.headers.get("access-control-allow-credentials") == "true"
    blocked_origin = world.client.options(
        "/v1/me",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert blocked_origin.headers.get("access-control-allow-origin") is None

    missing = world.client.post("/v1/auth/logout")
    assert missing.status_code == 403
    assert missing.json()["error"]["code"] == "invalid_request"
    wrong = world.client.post("/v1/auth/logout", headers={"Origin": "https://evil.example"})
    assert wrong.status_code == 403
    assert world.client.get("/v1/me").status_code == 200
    gone = world.client.post(
        "/v1/auth/logout", headers={"Origin": world.settings.web_app_url}, json={}
    )
    assert gone.status_code == 200
    assert world.client.get("/v1/me").status_code == 401

    logged = world.client.post(
        "/v1/auth/web/login",
        json={"email": "owner@example.com", "password": PASSWORD},
        headers={"Origin": world.settings.web_app_url},
    )
    assert logged.status_code == 200
    web_token = world.client.cookies.get("agk_session")
    as_bearer = world.client.get("/v1/me", headers=auth(web_token))
    assert as_bearer.status_code == 401

    desktop = register(world, "desk@example.com")
    world.client.cookies.set("agk_session", desktop["session_token"])
    assert world.client.get("/v1/me").status_code == 401
    assert world.client.get("/v1/me", headers=auth(desktop["session_token"])).status_code == 200

    env = tmp_path / "https.env"
    write_env(
        env,
        GATEWAY_DB_PATH=str(tmp_path / "https.db"),
        GATEWAY_BASE_URL="https://api.affgrowkit.com",
        WEB_APP_URL="https://app.affgrowkit.com",
    )
    app = create_app(load_settings(env), now=world.clock.now, http=world.http, client_factory=lambda *a, **k: world.google)
    client = __import__("fastapi.testclient", fromlist=["TestClient"]).TestClient(app)
    secure = client.post(
        "/v1/auth/web/register",
        json={"email": "s@b.co", "password": PASSWORD},
        headers={"Origin": "https://app.affgrowkit.com"},
    )
    assert "secure" in _attrs(secure, "agk_session")
    assert "httponly" in _attrs(secure, "agk_session")


def test_desktop_handoff_approve_deny_expiry_and_wrong_secret(world, tmp_path):
    origin = {"Origin": world.settings.web_app_url}
    assert world.client.post(
        "/v1/auth/web/register",
        json={"email": "a@b.co", "password": PASSWORD},
        headers=origin,
    ).status_code == 200
    begun = world.client.post("/v1/auth/desktop/begin")
    assert begun.status_code == 200
    body = begun.json()
    assert _CODE.fullmatch(body["user_code"])
    assert body["expires_in"] == 600
    assert body["interval"] == 2
    assert body["login_url"] == f"http://127.0.0.1:5174/desktop?handle={body['handle']}"
    assert body["poll_secret"].encode() not in world.db_path.read_bytes()
    info = world.client.get("/v1/auth/desktop/info", params={"handle": body["handle"]})
    assert info.json()["user_code"] == body["user_code"]
    assert info.json()["expires_in"] <= 600
    pending = world.client.post(
        "/v1/auth/desktop/claim",
        json={"handle": body["handle"], "poll_secret": body["poll_secret"]},
    )
    assert pending.json() == {"status": "pending"}
    wrong = world.client.post(
        "/v1/auth/desktop/claim",
        json={"handle": body["handle"], "poll_secret": "not-the-secret"},
    )
    assert wrong.status_code == 404
    assert wrong.json()["error"]["code"] == "not_found"
    assert world.client.post(
        "/v1/auth/desktop/approve", json={"handle": body["handle"]}, headers=origin
    ).json() == {}
    done = world.client.post(
        "/v1/auth/desktop/claim",
        json={"handle": body["handle"], "poll_secret": body["poll_secret"]},
    )
    assert done.json()["status"] == "done"
    assert done.json()["session_token"]
    assert done.json()["session_token"].encode() not in world.db_path.read_bytes()
    second = world.client.post(
        "/v1/auth/desktop/claim",
        json={"handle": body["handle"], "poll_secret": body["poll_secret"]},
    )
    assert second.status_code == 200
    assert second.json() == {"status": "expired"}

    denied_begin = world.client.post("/v1/auth/desktop/begin").json()
    assert world.client.post(
        "/v1/auth/desktop/deny", json={"handle": denied_begin["handle"]}, headers=origin
    ).status_code == 200
    denied = world.client.post(
        "/v1/auth/desktop/claim",
        json={"handle": denied_begin["handle"], "poll_secret": denied_begin["poll_secret"]},
    )
    assert denied.json() == {"status": "denied"}

    expiring = world.client.post("/v1/auth/desktop/begin").json()
    world.clock.advance(seconds=600)
    expired = world.client.post(
        "/v1/auth/desktop/claim",
        json={"handle": expiring["handle"], "poll_secret": expiring["poll_secret"]},
    )
    assert expired.json() == {"status": "expired"}

    from gateway.audit import purge_expired_handoffs

    database = world.app.state.session_factory()
    try:
        assert database.query(DesktopHandoff).count() >= 1
        assert purge_expired_handoffs(database, world.clock.now()) >= 1
        left = database.query(DesktopHandoff).all()
        assert all(row.expires_at > world.clock.now() for row in left)
    finally:
        database.close()

    env = tmp_path / "begin-limit.env"
    write_env(env, GATEWAY_DB_PATH=str(tmp_path / "begin.db"), LOGIN_LIMIT_PER_IP="2")
    app = create_app(load_settings(env), now=world.clock.now, http=world.http, client_factory=lambda *a, **k: world.google)
    client = __import__("fastapi.testclient", fromlist=["TestClient"]).TestClient(app)
    assert client.post("/v1/auth/desktop/begin").status_code == 200
    assert client.post("/v1/auth/desktop/begin").status_code == 200
    blocked = client.post("/v1/auth/desktop/begin")
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "quota_exceeded"


def test_free_plan_has_ads_in_early_access(world, monkeypatch):
    monkeypatch.setattr("gateway.admin.load_settings", lambda: world.settings)
    created = register(world, "early@example.com")
    token = created["session_token"]
    headers = {**auth(token), "X-Google-Refresh-Token": "refresh-SHOULD-NOT-LOG-9f3a"}
    assert main(["plan", "early@example.com", "free"]) == 0
    me = world.client.get("/v1/me", headers=auth(token)).json()
    assert me["plan"]["code"] == "free"
    assert me["entitlements"] == {"ads": True}
    assert world.client.post("/v1/ads/list_accounts", headers=headers, json={}).status_code == 200
    assert world.client.post("/v1/google/connect/begin", headers=auth(token)).status_code == 200


def test_plans_gate_ads_and_connect_begin(world, monkeypatch, capsys):
    """The gate still works when a feature is taken out of the free plan."""
    monkeypatch.setattr("gateway.entitlements.FREE_FEATURES", frozenset())
    monkeypatch.setattr("gateway.admin.load_settings", lambda: world.settings)
    created = register(world)
    email = created["user"]["email"]
    token = created["session_token"]
    headers = {**auth(token), "X-Google-Refresh-Token": "refresh-SHOULD-NOT-LOG-9f3a"}
    assert main(["plan", email]) == 0
    assert f"email={email} plan=pro expires_at=-" in capsys.readouterr().out

    assert main(["plan", email, "free"]) == 0
    blocked = world.client.post("/v1/ads/list_accounts", headers=headers, json={})
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "plan_required"
    assert blocked.json()["error"]["detail"] == {"feature": "ads"}
    begin = world.client.post("/v1/google/connect/begin", headers=auth(token))
    assert begin.status_code == 403
    assert begin.json()["error"]["detail"]["feature"] == "ads"
    disconnect = world.client.post(
        "/v1/google/disconnect",
        headers=auth(token),
        json={"refresh_token": "refresh-SHOULD-NOT-LOG-9f3a"},
    )
    assert disconnect.status_code == 200
    assert disconnect.json() == {}

    assert main(["plan", email, "pro", "2026-12-26"]) == 0
    started = world.client.post("/v1/google/connect/begin", headers=auth(token))
    assert started.status_code == 200
    assert world.client.post("/v1/ads/list_accounts", headers=headers, json={}).status_code == 200
    me = world.client.get("/v1/me", headers=auth(token)).json()
    assert me["plan"]["code"] == "pro"
    assert me["entitlements"] == {"ads": True}

    assert main(["plan", email, "pro", "2026-12-25"]) == 0
    claim = world.client.post(
        "/v1/google/connect/claim",
        headers=auth(token),
        json={"handle": started.json()["handle"]},
    )
    assert claim.status_code == 200
    assert claim.json() == {"status": "pending"}
    expired = world.client.post("/v1/ads/list_accounts", headers=headers, json={})
    assert expired.status_code == 403
    assert expired.json()["error"]["code"] == "plan_required"
    after = world.client.get("/v1/me", headers=auth(token)).json()
    assert after["plan"]["code"] == "free"
    assert after["plan"]["expires_at"].startswith("2026-12-25")
    assert after["entitlements"] == {"ads": False}
    assert main(["plan", email, "nope"]) == 1


def test_delete_me_password_google_and_desktop(world):
    desktop = register(world, "desk@example.com")
    refused = world.client.request(
        "DELETE",
        "/v1/me",
        headers=auth(desktop["session_token"]),
        json={"password": PASSWORD},
    )
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "invalid_request"
    assert world.client.get("/v1/me", headers=auth(desktop["session_token"])).status_code == 200

    origin = {"Origin": world.settings.web_app_url}
    _start, fresh, _query = _google(world, _claims(sub="fresh-sub", email="fresh@example.com"))
    assert fresh.status_code == 302
    world.clock.advance(minutes=15)
    assert world.client.request(
        "DELETE", "/v1/me", headers=origin, json={"confirm_email": "Fresh@Example.com"}
    ).status_code == 200
    assert world.client.get("/v1/me").status_code == 401

    _start2, old, _query2 = _google(world, _claims(sub="old-sub", email="old@example.com"))
    assert old.status_code == 302
    assert world.client.get("/v1/me").status_code == 200
    world.clock.advance(minutes=15, seconds=1)
    stale = world.client.request(
        "DELETE", "/v1/me", headers=origin, json={"confirm_email": "old@example.com"}
    )
    assert stale.status_code == 401
    assert stale.json()["error"]["code"] == "reauth_required"
    assert world.client.get("/v1/me").status_code == 200

    begun = world.client.post("/v1/auth/desktop/begin").json()
    assert world.client.post(
        "/v1/auth/desktop/approve", json={"handle": begun["handle"]}, headers=origin
    ).status_code == 200
    database = world.app.state.session_factory()
    try:
        user = database.query(User).filter(User.email == "old@example.com").one()
        database.add(
            AuditLog(
                user_id=user.id,
                command="list_accounts",
                customer_id=None,
                created_at=world.clock.now(),
                ok=True,
                error_code=None,
            )
        )
        database.add(QuotaEvent(user_id=user.id, amount=1, created_at=world.clock.now()))
        database.commit()
        user_id = user.id
        assert database.query(DesktopHandoff).filter(DesktopHandoff.user_id == user_id).count() == 1
        assert database.query(SessionToken).filter(SessionToken.user_id == user_id).count() >= 1
    finally:
        database.close()

    # The session is older than 15 minutes, so sign in again and delete.
    _start3, renewed, _query3 = _google(world, _claims(sub="old-sub", email="old@example.com"))
    assert renewed.status_code == 302
    deleted = world.client.request(
        "DELETE", "/v1/me", headers=origin, json={"confirm_email": "old@example.com"}
    )
    assert deleted.status_code == 200
    database = world.app.state.session_factory()
    try:
        assert database.query(User).filter(User.email == "old@example.com").count() == 0
        assert database.query(SessionToken).filter(SessionToken.user_id == user_id).count() == 0
        assert database.query(DesktopHandoff).filter(DesktopHandoff.user_id == user_id).count() == 0
        assert database.query(AuditLog).filter(AuditLog.user_id == user_id).count() == 0
        assert database.query(QuotaEvent).filter(QuotaEvent.user_id == user_id).count() == 0
    finally:
        database.close()


def test_sessions_can_be_listed_and_revoked(world):
    created = register(world)
    listed = world.client.get("/v1/me/sessions", headers=auth(created["session_token"]))
    assert listed.status_code == 200
    rows = listed.json()["sessions"]
    assert {row["kind"] for row in rows} == {"web", "desktop"}
    current = [row for row in rows if row["current"]]
    assert len(current) == 1 and current[0]["kind"] == "desktop"
    web_id = next(row["id"] for row in rows if row["kind"] == "web")
    assert world.client.delete(
        f"/v1/me/sessions/{web_id}", headers=auth(created["session_token"])
    ).status_code == 200
    assert world.client.get("/v1/me").status_code == 401
    assert world.client.get("/v1/me", headers=auth(created["session_token"])).status_code == 200


def test_signin_exchange_does_not_log_tokens(world, caplog):
    import logging

    caplog.set_level(logging.DEBUG)
    token = exchange_signin_code(
        world.settings, world.http, code="auth-code", verifier="verifier-value"
    )
    assert token
    assert token not in caplog.text
    assert "access-SHOULD-NOT-LOG-9f3a" not in caplog.text
    assert "test-client-secret" not in caplog.text
    posted = world.http.calls[-1]
    assert posted["data"]["redirect_uri"] == "http://127.0.0.1:8787/v1/auth/google/callback"
    assert posted["data"]["code_verifier"] == "verifier-value"
    assert posted["data"]["code"] == "auth-code"


def test_google_only_login_matches_wrong_password(world):
    _google(world, _claims())
    wrong = world.client.post(
        "/v1/auth/web/login",
        json={"email": "ada@example.com", "password": PASSWORD},
        headers={"Origin": world.settings.web_app_url},
    )
    missing = world.client.post(
        "/v1/auth/web/login",
        json={"email": "no@example.com", "password": PASSWORD},
        headers={"Origin": world.settings.web_app_url},
    )
    assert wrong.status_code == 401
    assert wrong.json()["error"]["message"] == missing.json()["error"]["message"]


def test_id_token_verify_allows_clock_skew(monkeypatch):
    """A gateway clock a few seconds behind Google must not reject fresh tokens."""
    from gateway import google_signin

    seen = {}

    def fake_verify(token, request, audience, **kwargs):
        seen.update(kwargs, audience=audience)
        return {"sub": "1", "email": "a@example.com", "email_verified": True}

    monkeypatch.setattr(google_signin.id_token, "verify_oauth2_token", fake_verify)
    google_signin.verify_google_id_token("t", "client-id")
    assert seen["audience"] == "client-id"
    assert seen["clock_skew_in_seconds"] >= 30
