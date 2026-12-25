"""Admin CLI: python -m gateway.admin lock|unlock|quota <email> [limit]."""

from __future__ import annotations

import sys

from gateway.accounts import normalize_email
from gateway.app import utcnow
from gateway.config import load_settings
from gateway.db import User, init_db, make_engine, make_session_factory
from gateway.errors import ConfigError, invalid_request
from gateway.limits import limit_for, used_today


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    try:
        settings = load_settings()
    except ConfigError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    if not args or args[0] not in {"lock", "unlock", "quota"} or len(args) < 2:
        print(
            "Usage: python -m gateway.admin lock|unlock|quota <email> [daily_limit]",
            file=sys.stderr,
        )
        return 1
    action = args[0]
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
