"""Daily operation quota and per-minute command rate limit."""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from gateway.config import Settings
from gateway.db import QuotaEvent, RateHit, User
from gateway.errors import forbidden_locked, quota_exceeded

# Google operations each command performs. list_accounts is one unit even
# when a manager has many children, so one click cannot empty the daily cap.
# create_search_campaign is 2 lookups plus one atomic mutate: budget, campaign,
# country, language, ad group, ad, and one operation per keyword.
COMMAND_OPERATIONS = {
    "list_accounts": 1,
    "campaign_report": 1,
    "keyword_metrics": 3,
    "set_campaign_status": 1,
    "set_daily_budget": 2,
    "set_end_date": 1,
}


def operation_cost(command: str, body: dict | None = None) -> int:
    if command == "create_search_campaign":
        keywords = (body or {}).get("keywords") or []
        return 8 + len(keywords)
    try:
        return COMMAND_OPERATIONS[command]
    except KeyError:
        raise KeyError(command) from None


def limit_for(user: User, settings: Settings) -> int:
    if user.daily_quota_limit is not None:
        return int(user.daily_quota_limit)
    return settings.daily_quota_default


def used_today(db: Session, user_id: str, now: datetime) -> int:
    start = datetime(now.year, now.month, now.day)
    end = start + timedelta(days=1)
    rows = (
        db.query(QuotaEvent.amount)
        .filter(
            QuotaEvent.user_id == user_id,
            QuotaEvent.created_at >= start,
            QuotaEvent.created_at < end,
        )
        .all()
    )
    return sum(amount for (amount,) in rows)


def _seconds_until_midnight(now: datetime) -> int:
    tomorrow = datetime(now.year, now.month, now.day) + timedelta(days=1)
    return max(1, int((tomorrow - now).total_seconds()))


def _seconds_until_minute_slot(oldest: datetime, now: datetime) -> int:
    return max(1, int((oldest + timedelta(seconds=60) - now).total_seconds()))


def enforce_quota(
    db: Session,
    user: User,
    settings: Settings,
    command: str,
    now: datetime,
    body: dict | None = None,
) -> int:
    if user.locked:
        raise forbidden_locked()
    cost = operation_cost(command, body)
    limit = limit_for(user, settings)
    used = used_today(db, user.id, now)
    if used + cost > limit:
        raise quota_exceeded(
            _seconds_until_midnight(now),
            "Daily Google Ads quota is used up.",
        )
    window_start = now - timedelta(seconds=60)
    hits = (
        db.query(RateHit.created_at)
        .filter(RateHit.user_id == user.id, RateHit.created_at > window_start)
        .all()
    )
    if len(hits) >= settings.rate_limit_per_minute:
        oldest = min(stamp for (stamp,) in hits)
        raise quota_exceeded(
            _seconds_until_minute_slot(oldest, now),
            "Too many Google Ads commands this minute.",
        )
    db.add(QuotaEvent(user_id=user.id, amount=cost, created_at=now))
    db.add(RateHit(user_id=user.id, created_at=now))
    db.commit()
    return cost
