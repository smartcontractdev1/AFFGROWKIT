"""Plan plus expiry decides feature flags.

Early access (02/01/2027, owner's decision): every plan gets Ads, to grow users first.
To tighten later, remove a feature from FREE_FEATURES; the gate in app.py stays as is.
"""

from __future__ import annotations

from datetime import datetime

FEATURES: tuple[str, ...] = ("ads",)
FREE_FEATURES: frozenset[str] = frozenset({"ads"})


def effective_plan(plan: str, expires_at: datetime | None, now: datetime) -> str:
    """A pro plan past plan_expires_at counts as free. A null expiry does not lapse."""
    if plan == "pro" and (expires_at is None or now <= expires_at):
        return "pro"
    return "free"


def entitlements(plan: str, expires_at: datetime | None, now: datetime) -> dict[str, bool]:
    pro = effective_plan(plan, expires_at, now) == "pro"
    return {feature: pro or feature in FREE_FEATURES for feature in FEATURES}
