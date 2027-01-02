"""Anonymous diagnostics. No user id, email, IP, Ads id, or error text is stored."""

from __future__ import annotations

import re
from datetime import datetime, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from gateway.db import TelemetryDaily, TelemetryHit
from gateway.errors import invalid_request, quota_exceeded
from gateway.telemetry_catalog import COMMANDS, EVENT_NAMES

BODY_FIELDS = {"install_id", "app_version", "os", "day", "events", "errors"}
EVENT_FIELDS = {"name", "count"}
ERROR_FIELDS = {"code", "command", "count"}
MAX_ITEMS = 50
MAX_COUNT = 10_000
MAX_BODY_BYTES = 16 * 1024
MAX_POSTS_PER_DAY = 20
# All installs together. Stops a flood of made-up install ids from growing the DB.
MAX_POSTS_ALL_INSTALLS_PER_DAY = 5_000
# The desktop keeps unsent days for at most 30 days; a day outside this window is refused.
MAX_DAY_AGE = 31
KEEP_DAYS = 90

_UUID4 = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
)
_VERSION = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+$")
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_CODE = re.compile(r"^[a-z_]{1,40}$")


def purge_old_telemetry(db: Session, now: datetime) -> int:
    cutoff = (now.date() - timedelta(days=KEEP_DAYS)).isoformat()
    deleted = (
        db.query(TelemetryDaily)
        .filter(TelemetryDaily.day < cutoff)
        .delete(synchronize_session=False)
    )
    hit_cutoff = now - timedelta(days=2)
    db.query(TelemetryHit).filter(TelemetryHit.created_at < hit_cutoff).delete(
        synchronize_session=False
    )
    db.commit()
    return int(deleted)


def ingest(db: Session, raw: bytes, parsed: object, now: datetime) -> None:
    if len(raw) > MAX_BODY_BYTES:
        raise invalid_request("Body is too large.")
    body = _object(parsed, BODY_FIELDS, "Body")
    install_id = _uuid4(body["install_id"])
    app_version = _version(body["app_version"])
    system = body["os"]
    if system not in {"windows", "macos"}:
        raise invalid_request("os must be windows or macos.")
    day = _day(body["day"])
    if not (now.date() - timedelta(days=MAX_DAY_AGE)).isoformat() <= day <= (now.date() + timedelta(days=1)).isoformat():
        raise invalid_request("day is outside the accepted window.")
    events = _items(body["events"], "events", _event)
    errors = _items(body["errors"], "errors", _error)
    purge_old_telemetry(db, now)
    start = datetime(now.year, now.month, now.day)
    end = start + timedelta(days=1)
    posts = (
        db.query(TelemetryHit)
        .filter(
            TelemetryHit.install_id == install_id,
            TelemetryHit.created_at >= start,
            TelemetryHit.created_at < end,
        )
        .count()
    )
    if posts >= MAX_POSTS_PER_DAY:
        raise quota_exceeded(_seconds_until(end, now), "Too many diagnostic reports today.")
    all_posts = (
        db.query(TelemetryHit)
        .filter(TelemetryHit.created_at >= start, TelemetryHit.created_at < end)
        .count()
    )
    if all_posts >= MAX_POSTS_ALL_INSTALLS_PER_DAY:
        raise quota_exceeded(_seconds_until(end, now), "Diagnostics are paused for today.")
    for name, count in events:
        _add(db, install_id, day, "event", name, "", "", app_version, system, count)
    for code, command, count in errors:
        _add(db, install_id, day, "error", "", code, command, app_version, system, count)
    db.add(TelemetryHit(install_id=install_id, created_at=now))
    db.commit()


def report(db: Session, now: datetime, days: int) -> str:
    if days < 1 or days > 366:
        raise ValueError("days")
    start = (now.date() - timedelta(days=days - 1)).isoformat()
    lines = [f"window_days={days} from={start}"]
    installs = (
        db.query(TelemetryDaily.day, func.count(func.distinct(TelemetryDaily.install_id)))
        .filter(TelemetryDaily.day >= start)
        .group_by(TelemetryDaily.day)
        .order_by(TelemetryDaily.day)
        .all()
    )
    lines.append("installs")
    if not installs:
        lines.append("  -")
    for day, total in installs:
        lines.append(f"  {day} {int(total)}")
    lines.append("events")
    events = (
        db.query(TelemetryDaily.name, func.sum(TelemetryDaily.count))
        .filter(TelemetryDaily.day >= start, TelemetryDaily.kind == "event")
        .group_by(TelemetryDaily.name)
        .order_by(func.sum(TelemetryDaily.count).desc(), TelemetryDaily.name)
        .limit(20)
        .all()
    )
    if not events:
        lines.append("  -")
    for name, total in events:
        lines.append(f"  {name} {int(total)}")
    lines.append("errors")
    errors = (
        db.query(
            TelemetryDaily.code,
            TelemetryDaily.command,
            TelemetryDaily.app_version,
            func.sum(TelemetryDaily.count),
        )
        .filter(TelemetryDaily.day >= start, TelemetryDaily.kind == "error")
        .group_by(TelemetryDaily.code, TelemetryDaily.command, TelemetryDaily.app_version)
        .order_by(func.sum(TelemetryDaily.count).desc(), TelemetryDaily.code)
        .limit(20)
        .all()
    )
    if not errors:
        lines.append("  -")
    for code, command, version, total in errors:
        lines.append(f"  {code} {command} {version} {int(total)}")
    return "\n".join(lines)


def _add(db, install_id, day, kind, name, code, command, app_version, system, count) -> None:
    row = (
        db.query(TelemetryDaily)
        .filter(
            TelemetryDaily.install_id == install_id,
            TelemetryDaily.day == day,
            TelemetryDaily.kind == kind,
            TelemetryDaily.name == name,
            TelemetryDaily.code == code,
            TelemetryDaily.command == command,
            TelemetryDaily.app_version == app_version,
            TelemetryDaily.os == system,
        )
        .one_or_none()
    )
    if row is None:
        db.add(
            TelemetryDaily(
                install_id=install_id,
                day=day,
                kind=kind,
                name=name,
                code=code,
                command=command,
                app_version=app_version,
                os=system,
                count=count,
            )
        )
        return
    row.count = min(MAX_COUNT, int(row.count) + count)


def _items(value, field: str, parse):
    if not isinstance(value, list) or len(value) > MAX_ITEMS:
        raise invalid_request(f"{field} must be a list of at most {MAX_ITEMS} items.")
    merged: dict = {}
    for item in value:
        parsed = parse(item)
        key, count = parsed[0], parsed[-1]
        if field == "errors":
            key = parsed[:2]
            bucket = merged.get(key, 0)
            merged[key] = min(MAX_COUNT, bucket + count)
        else:
            merged[key] = min(MAX_COUNT, merged.get(key, 0) + count)
    if field == "errors":
        return [(code, command, count) for (code, command), count in merged.items()]
    return [(name, count) for name, count in merged.items()]


def _event(item) -> tuple[str, int]:
    body = _object(item, EVENT_FIELDS, "Event")
    name = body["name"]
    if not isinstance(name, str) or name not in EVENT_NAMES:
        raise invalid_request("Unknown event name.")
    return name, _count(body["count"])


def _error(item) -> tuple[str, str, int]:
    body = _object(item, ERROR_FIELDS, "Error")
    code = body["code"]
    command = body["command"]
    if not isinstance(code, str) or not _CODE.fullmatch(code):
        raise invalid_request("Error code is not allowed.")
    if not isinstance(command, str) or command not in COMMANDS:
        raise invalid_request("Unknown command.")
    return code, command, _count(body["count"])


def _object(value, fields: set[str], label: str) -> dict:
    if not isinstance(value, dict):
        raise invalid_request(f"{label} must be a JSON object.")
    if set(value) != fields:
        raise invalid_request(f"{label} fields are not allowed.")
    return value


def _uuid4(value: object) -> str:
    if not isinstance(value, str) or not _UUID4.fullmatch(value):
        raise invalid_request("install_id must be a uuid v4.")
    return value


def _version(value: object) -> str:
    if not isinstance(value, str) or not _VERSION.fullmatch(value) or len(value) > 32:
        raise invalid_request("app_version must look like 1.2.3.")
    return value


def _day(value: object) -> str:
    if not isinstance(value, str) or not _DAY.fullmatch(value):
        raise invalid_request("day must be YYYY-MM-DD.")
    try:
        datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        raise invalid_request("day must be YYYY-MM-DD.") from None
    return value


def _count(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= MAX_COUNT:
        raise invalid_request("count must be an integer from 1 to 10000.")
    return value


def _seconds_until(end: datetime, now: datetime) -> int:
    return max(1, int((end - now).total_seconds()))
