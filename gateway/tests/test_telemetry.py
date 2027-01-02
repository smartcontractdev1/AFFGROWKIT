"""Anonymous diagnostics: strict body, totals, retention, and no identity columns."""

from datetime import timedelta

from gateway.admin import main
from gateway.db import TelemetryDaily, TelemetryHit

INSTALL = "11111111-1111-4111-8111-111111111111"


def body(**overrides):
    payload = {
        "install_id": INSTALL,
        "app_version": "0.1.1",
        "os": "windows",
        "day": "2026-12-24",
        "events": [{"name": "app_open", "count": 2}],
        "errors": [{"code": "offline", "command": "sync", "count": 1}],
    }
    payload.update(overrides)
    return payload


def test_valid_reports_accumulate_and_admin_prints_totals(world, capsys, monkeypatch):
    first = world.client.post("/v1/telemetry", json=body())
    assert first.status_code == 204, first.text
    second = world.client.post(
        "/v1/telemetry",
        json=body(
            events=[{"name": "app_open", "count": 3}],
            errors=[{"code": "offline", "command": "sync", "count": 4}],
        ),
        headers={"Authorization": "Bearer not-a-session"},
    )
    assert second.status_code == 204, second.text
    db = world.app.state.session_factory()
    try:
        columns = {column.name for column in TelemetryDaily.__table__.columns}
        assert columns.isdisjoint({"user_id", "email", "ip", "message", "customer_id", "campaign_id"})
        hit_columns = {column.name for column in TelemetryHit.__table__.columns}
        assert "ip" not in hit_columns
        event = (
            db.query(TelemetryDaily)
            .filter(TelemetryDaily.kind == "event", TelemetryDaily.name == "app_open")
            .one()
        )
        error = db.query(TelemetryDaily).filter(TelemetryDaily.kind == "error").one()
        assert event.count == 5
        assert error.count == 5
        assert event.install_id == INSTALL
        assert db.query(TelemetryDaily).count() == 2
    finally:
        db.close()
    monkeypatch.setattr("gateway.admin.load_settings", lambda: world.settings)
    monkeypatch.setattr("gateway.admin.utcnow", world.clock.now)
    assert main(["telemetry", "7"]) == 0
    printed = capsys.readouterr().out
    assert "2026-12-24 1" in printed
    assert "app_open 5" in printed
    assert "offline sync 0.1.1 5" in printed
    assert "example.com" not in printed
    assert INSTALL not in printed


def test_unknown_fields_names_and_codes_are_rejected(world):
    extra = body()
    extra["email"] = "owner@example.com"
    rejected = world.client.post("/v1/telemetry", json=extra)
    assert rejected.status_code == 400
    assert rejected.json()["error"]["code"] == "invalid_request"
    unknown = world.client.post(
        "/v1/telemetry",
        json=body(events=[{"name": "clicked_campaign", "count": 1}]),
    )
    assert unknown.status_code == 400
    bad_code = world.client.post(
        "/v1/telemetry",
        json=body(errors=[{"code": "Offline!", "command": "sync", "count": 1}]),
    )
    assert bad_code.status_code == 400
    bad_command = world.client.post(
        "/v1/telemetry",
        json=body(errors=[{"code": "offline", "command": "customer_1001", "count": 1}]),
    )
    assert bad_command.status_code == 400
    db = world.app.state.session_factory()
    try:
        assert db.query(TelemetryDaily).count() == 0
    finally:
        db.close()


def test_old_rows_are_purged_and_the_daily_cap_holds(world):
    db = world.app.state.session_factory()
    try:
        db.add(
            TelemetryDaily(
                install_id=INSTALL,
                day="2026-09-25",
                kind="event",
                name="app_open",
                code="",
                command="",
                app_version="0.1.0",
                os="windows",
                count=9,
            )
        )
        db.commit()
    finally:
        db.close()
    assert world.client.post("/v1/telemetry", json=body()).status_code == 204
    db = world.app.state.session_factory()
    try:
        days = {row.day for row in db.query(TelemetryDaily).all()}
        assert "2026-09-25" not in days
        assert "2026-12-24" in days
    finally:
        db.close()
    kept = world.clock.now().date() - timedelta(days=90)
    db = world.app.state.session_factory()
    try:
        db.add(
            TelemetryDaily(
                install_id=INSTALL,
                day=kept.isoformat(),
                kind="event",
                name="export",
                code="",
                command="",
                app_version="0.1.1",
                os="windows",
                count=1,
            )
        )
        db.commit()
    finally:
        db.close()
    assert world.client.post("/v1/telemetry", json=body(events=[], errors=[])).status_code == 204
    db = world.app.state.session_factory()
    try:
        assert (
            db.query(TelemetryDaily).filter(TelemetryDaily.day == kept.isoformat()).count() == 1
        )
    finally:
        db.close()
    last = None
    for _ in range(18):
        last = world.client.post("/v1/telemetry", json=body(events=[], errors=[]))
        assert last.status_code == 204
    blocked = world.client.post("/v1/telemetry", json=body(events=[], errors=[]))
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "quota_exceeded"


def test_oversized_body_is_rejected(world):
    raw = b'{"pad":"' + (b"x" * (16 * 1024)) + b'"}'
    rejected = world.client.post(
        "/v1/telemetry",
        content=raw,
        headers={"content-type": "application/json"},
    )
    assert rejected.status_code == 400


def test_day_outside_window_is_rejected(world):
    today = world.clock.now().date()
    for day in (today + timedelta(days=2), today - timedelta(days=32)):
        r = world.client.post("/v1/telemetry", json=body(day=day.isoformat()))
        assert r.status_code == 400, day
    assert world.client.post("/v1/telemetry", json=body(day=today.isoformat())).status_code == 204


def test_all_installs_share_a_daily_cap(world, monkeypatch):
    monkeypatch.setattr("gateway.telemetry.MAX_POSTS_ALL_INSTALLS_PER_DAY", 2)
    day = world.clock.now().date().isoformat()
    ids = [f"{n}1111111-1111-4111-8111-111111111111" for n in (2, 3, 4)]
    codes = [world.client.post("/v1/telemetry", json=body(install_id=i, day=day)).status_code for i in ids]
    assert codes == [204, 204, 429]
