"""Plan plus expiry decides feature flags. Phase A: free has no ads, pro has ads."""

from __future__ import annotations

from datetime import datetime


def effective_plan(plan: str, expires_at: datetime | None, now: datetime) -> str:
    """A pro plan past plan_expires_at counts as free. A null expiry does not lapse."""
    if plan == "pro" and (expires_at is None or now <= expires_at):
        return "pro"
    return "free"


def entitlements(plan: str, expires_at: datetime | None, now: datetime) -> dict[str, bool]:
    return {"ads": effective_plan(plan, expires_at, now) == "pro"}
