from datetime import timedelta

from gateway.admin import main
from gateway.audit import purge_old_audits
from gateway.db import AuditLog
from gateway.limits import operation_cost
from tests.conftest import auth, register


def test_quota_counts_operations_and_blocks_when_full(world, monkeypatch):
    monkeypatch.setattr("gateway.admin.load_settings", lambda: world.settings)
    monkeypatch.setattr("gateway.admin.utcnow", world.clock.now)
    created = register(world)
    token = created["session_token"]
    headers = {**auth(token), "X-Google-Refresh-Token": "refresh-SHOULD-NOT-LOG-9f3a"}
    first = world.client.post(
        "/v1/ads/campaign_report", headers=headers, json={"customer_id": "123", "days": 7}
    )
    assert first.status_code == 200
    me = world.client.get("/v1/me", headers=auth(token))
    assert me.json()["quota"]["used_today"] == operation_cost("campaign_report")

    assert main(["quota", created["user"]["email"], "1"]) == 0
    blocked = world.client.post(
        "/v1/ads/campaign_report", headers=headers, json={"customer_id": "123", "days": 7}
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "quota_exceeded"
    assert blocked.json()["error"]["retry_after"] >= 1
    assert world.google.kinds().count("search") == 1

    invalid = world.client.post(
        "/v1/ads/campaign_report", headers=headers, json={"customer_id": "12-3", "days": 7}
    )
    assert invalid.status_code == 400
    me = world.client.get("/v1/me", headers=auth(token))
    assert me.json()["quota"]["used_today"] == 1
    assert me.json()["quota"]["limit_today"] == 1


def test_per_minute_rate_limit(world, tmp_path):
    from gateway.app import create_app
    from gateway.config import load_settings
    from tests.conftest import write_env

    env = tmp_path / ".env"
    db = tmp_path / "rate.db"
    write_env(env, GATEWAY_DB_PATH=str(db), RATE_LIMIT_PER_MINUTE="2", DAILY_QUOTA_DEFAULT="100")
    settings = load_settings(env)
    app = create_app(settings, now=world.clock.now, http=world.http, client_factory=lambda *a, **k: world.google)
    from fastapi.testclient import TestClient

    client = TestClient(app)
    created = register(world, "a@b.co", client=client, app=app)
    token = created["session_token"]
    headers = {**auth(token), "X-Google-Refresh-Token": "refresh-SHOULD-NOT-LOG-9f3a"}
    for _ in range(2):
        assert client.post(
            "/v1/ads/set_end_date",
            headers=headers,
            json={"customer_id": "123", "campaign_id": "5", "end_date": "2027-01-01"},
        ).status_code == 200
    blocked = client.post(
        "/v1/ads/set_end_date",
        headers=headers,
        json={"customer_id": "123", "campaign_id": "5", "end_date": "2027-01-02"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["retry_after"] >= 1
    world.clock.advance(seconds=61)
    assert client.post(
        "/v1/ads/set_end_date",
        headers=headers,
        json={"customer_id": "123", "campaign_id": "5", "end_date": "2027-01-03"},
    ).status_code == 200


def test_locked_user_is_forbidden_and_admin_can_unlock(world, monkeypatch):
    monkeypatch.setattr("gateway.admin.load_settings", lambda: world.settings)
    created = register(world)
    assert main(["lock", created["user"]["email"]]) == 0
    logged = world.client.post(
        "/v1/auth/web/login",
        json={"email": created["user"]["email"], "password": "correct-horse-battery"},
        headers={"Origin": world.settings.web_app_url},
    )
    assert logged.status_code == 403
    assert logged.json()["error"]["code"] == "forbidden_locked"
    headers = {**auth(created["session_token"]), "X-Google-Refresh-Token": "refresh-SHOULD-NOT-LOG-9f3a"}
    blocked = world.client.post("/v1/ads/list_accounts", headers=headers, json={})
    assert blocked.status_code == 403
    assert main(["unlock", created["user"]["email"]]) == 0
    logged = world.client.post(
        "/v1/auth/web/login",
        json={"email": created["user"]["email"], "password": "correct-horse-battery"},
        headers={"Origin": world.settings.web_app_url},
    )
    assert logged.status_code == 200


def test_audit_columns_purge_and_delete(world):
    created = register(world)
    token = created["session_token"]
    headers = {**auth(token), "X-Google-Refresh-Token": "refresh-SHOULD-NOT-LOG-9f3a"}
    assert world.client.post("/v1/ads/list_accounts", headers=headers, json={}).status_code == 200
    world.google.explode = RefreshError("invalid_grant")
    failed = world.client.post(
        "/v1/ads/campaign_report", headers=headers, json={"customer_id": "1234567890", "days": 30}
    )
    assert failed.json()["error"]["code"] == "google_auth_revoked"

    db = world.app.state.session_factory()
    try:
        columns = {column.name for column in AuditLog.__table__.columns}
        assert columns == {"id", "user_id", "command", "customer_id", "created_at", "ok", "error_code"}
        rows = db.query(AuditLog).order_by(AuditLog.id).all()
        assert [(row.command, row.customer_id, row.ok, row.error_code) for row in rows] == [
            ("list_accounts", None, True, None),
            ("campaign_report", "1234567890", False, "google_auth_revoked"),
        ]
        secret = "refresh-SHOULD-NOT-LOG-9f3a"
        for row in rows:
            blob = f"{row.user_id}|{row.command}|{row.customer_id}|{row.ok}|{row.error_code}"
            assert secret not in blob
        old = world.clock.now() - timedelta(days=90, seconds=1)
        kept = world.clock.now() - timedelta(days=90)
        db.add(
            AuditLog(
                user_id=created["user"]["id"],
                command="old",
                customer_id=None,
                created_at=old,
                ok=True,
                error_code=None,
            )
        )
        db.add(
            AuditLog(
                user_id=created["user"]["id"],
                command="kept",
                customer_id=None,
                created_at=kept,
                ok=True,
                error_code=None,
            )
        )
        db.commit()
        assert purge_old_audits(db, world.clock.now()) == 1
        commands = {row.command for row in db.query(AuditLog).all()}
        assert "old" not in commands
        assert "kept" in commands
    finally:
        db.close()

    deleted = world.client.request(
        "DELETE",
        "/v1/me",
        headers={"Origin": world.settings.web_app_url},
        json={"password": "correct-horse-battery"},
    )
    assert deleted.status_code == 200
    db = world.app.state.session_factory()
    try:
        assert db.query(AuditLog).count() == 0
    finally:
        db.close()


class RefreshError(Exception):
    pass
