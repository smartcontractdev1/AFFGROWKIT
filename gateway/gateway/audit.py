"""Audit rows and the daily 90-day purge."""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from gateway.db import AuditLog

PURGE_AFTER_DAYS = 90
PURGE_INTERVAL_SECONDS = 24 * 60 * 60


def write_audit(
    db: Session,
    *,
    user_id: str,
    command: str,
    customer_id: str | None,
    now: datetime,
    ok: bool,
    error_code: str | None,
) -> None:
    db.add(
        AuditLog(
            user_id=user_id,
            command=command,
            customer_id=customer_id,
            created_at=now,
            ok=ok,
            error_code=error_code,
        )
    )
    db.commit()


def purge_old_audits(db: Session, now: datetime) -> int:
    cutoff = now - timedelta(days=PURGE_AFTER_DAYS)
    deleted = (
        db.query(AuditLog)
        .filter(AuditLog.created_at < cutoff)
        .delete(synchronize_session=False)
    )
    db.commit()
    return int(deleted)
