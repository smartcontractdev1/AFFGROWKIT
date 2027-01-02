"""Admin CLI: python -m gateway.admin lock|unlock|quota|plan <email> ..."""

from __future__ import annotations

import sys
from datetime import datetime

from gateway.accounts import normalize_email
from gateway.app import utcnow
from gateway.config import load_settings
from gateway.db import User, init_db, make_engine, make_session_factory
from gateway.errors import ConfigError, invalid_request
from gateway.limits import limit_for, used_today
from gateway.telemetry import report as telemetry_report


def _print_plan(user: User) -> None:
    if user.plan_expires_at is None:
        expiry = "-"
    else:
        expiry = user.plan_expires_at.strftime("%Y-%m-%d")
    print(f"email={user.email} plan={user.plan} expires_at={expiry}")


def _plan(db, user: User, args: list[str]) -> int:
    if not args:
        _print_plan(user)
        return 0
    choice = args[0]
    if choice == "free":
        if len(args) != 1:
            print("Usage: plan <email> free", file=sys.stderr)
            return 1
        user.plan = "free"
        user.plan_expires_at = None
    elif choice == "pro":
        if len(args) > 2:
            print("Usage: plan <email> pro [YYYY-MM-DD]", file=sys.stderr)
            return 1
        user.plan = "pro"
        if len(args) == 2:
            try:
                user.plan_expires_at = datetime.strptime(args[1], "%Y-%m-%d")
            except ValueError:
                print("Date must be YYYY-MM-DD.", file=sys.stderr)
                return 1
        else:
            user.plan_expires_at = None
    else:
        print("Plan must be free or pro.", file=sys.stderr)
        return 1
    db.commit()
    _print_plan(user)
    return 0


def _telemetry(settings, args: list[str]) -> int:
    if len(args) > 1:
        print("Usage: python -m gateway.admin telemetry [days]", file=sys.stderr)
        return 1
    days = 7
    if args:
        try:
            days = int(args[0])
        except ValueError:
            print("days must be an integer from 1 to 366.", file=sys.stderr)
            return 1
        if days < 1 or days > 366:
            print("days must be an integer from 1 to 366.", file=sys.stderr)
            return 1
    engine = make_engine(settings)
    init_db(engine)
    db = make_session_factory(engine)()
    try:
        print(telemetry_report(db, utcnow(), days))
        return 0
    finally:
        db.close()


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    try:
        settings = load_settings()
    except ConfigError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    if not args or args[0] not in {"lock", "unlock", "quota", "plan", "telemetry"}:
        print(
            "Usage: python -m gateway.admin lock|unlock|quota <email> [daily_limit]\n"
            "       python -m gateway.admin plan <email> [free|pro [YYYY-MM-DD]]\n"
            "       python -m gateway.admin telemetry [days]",
            file=sys.stderr,
        )
        return 1
    action = args[0]
    if action == "telemetry":
        return _telemetry(settings, args[1:])
    if len(args) < 2:
        print(
            "Usage: python -m gateway.admin lock|unlock|quota <email> [daily_limit]\n"
            "       python -m gateway.admin plan <email> [free|pro [YYYY-MM-DD]]\n"
            "       python -m gateway.admin telemetry [days]",
            file=sys.stderr,
        )
        return 1
    try:
        email = normalize_email(args[1])
    except invalid_request as exc:
        print(exc.message, file=sys.stderr)
        return 1
    engine = make_engine(settings)
    init_db(engine)
    db = make_session_factory(engine)()
    try:
        user = db.query(User).filter(User.email == email).one_or_none()
        if user is None:
            print("User not found.", file=sys.stderr)
            return 2
        now = utcnow()
        if action == "plan":
            return _plan(db, user, args[2:])
        if action == "lock":
            user.locked = True
            db.commit()
            print(f"email={user.email} locked=true")
            return 0
        if action == "unlock":
            user.locked = False
            db.commit()
            print(f"email={user.email} locked=false")
            return 0
        if len(args) >= 3:
            try:
                limit = int(args[2])
            except ValueError:
                print("daily_limit must be a positive integer.", file=sys.stderr)
                return 1
            if limit < 1:
                print("daily_limit must be a positive integer.", file=sys.stderr)
                return 1
            user.daily_quota_limit = limit
            db.commit()
        print(
            f"email={user.email} locked={str(user.locked).lower()} "
            f"used_today={used_today(db, user.id, now)} limit_today={limit_for(user, settings)}"
        )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
