"""App accounts, web sessions, and the desktop browser hand-off."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from gateway.config import Settings
from gateway.db import (
    AuditLog,
    DesktopHandoff,
    LoginAttempt,
    QuotaEvent,
    RateHit,
    SessionToken,
    User,
)
from gateway.entitlements import effective_plan, entitlements
from gateway.errors import (
    conflict,
    forbidden_invalid,
    forbidden_locked,
    invalid_request,
    not_found,
    quota_exceeded,
    reauth_required,
    unauthorized,
)
from gateway.limits import limit_for, used_today
from gateway.requests import normalize_email, require_password
from gateway.security import (
    hash_password,
    hash_session_token,
    new_session_token,
    session_expiry,
    verify_password,
)

KIND_WEB = "web"
KIND_DESKTOP = "desktop"
DESKTOP_BEGIN_MARKER = "desktop-begin"
REGISTER_IP_MARKER = "web-register"
_IP_COUNTER_MARKERS = (DESKTOP_BEGIN_MARKER, REGISTER_IP_MARKER)
DESKTOP_TTL_SECONDS = 600
DESKTOP_INTERVAL_SECONDS = 2
DELETE_FRESH_SECONDS = 15 * 60
USER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def public_user(user: User) -> dict:
    methods: list[str] = []
    if user.google_sub:
        methods.append("google")
    if user.password_hash:
        methods.append("password")
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "created_at": _iso(user.created_at),
        "auth_methods": methods,
    }


def profile(db: Session, settings: Settings, user: User, now: datetime) -> dict:
    code = effective_plan(user.plan, user.plan_expires_at, now)
    expires = _iso(user.plan_expires_at) if user.plan_expires_at is not None else None
    return {
        "user": public_user(user),
        "plan": {"code": code, "expires_at": expires},
        "entitlements": entitlements(user.plan, user.plan_expires_at, now),
        "quota": {
            "used_today": used_today(db, user.id, now),
            "limit_today": limit_for(user, settings),
        },
    }


def register_web(db: Session, settings: Settings, body: object, ip: str, now: datetime) -> tuple[dict, str]:
    _enforce_register_limit(db, settings, ip, now)
    if not isinstance(body, dict):
        raise invalid_request("Body must be a JSON object.")
    email = normalize_email(body.get("email"))
    password = require_password(body.get("password"))
    if db.query(User).filter(User.email == email).one_or_none():
        raise conflict("An account with this email already exists.")
    user = User(
        id=str(uuid.uuid4()),
        email=email,
        password_hash=hash_password(password),
        google_sub=None,
        name=None,
        plan="free",
        plan_expires_at=None,
        created_at=now,
        locked=False,
        daily_quota_limit=None,
    )
    db.add(user)
    db.commit()
    token = issue_session(db, settings, user, now, KIND_WEB)
    return {"user": public_user(user)}, token


def login_web(db: Session, settings: Settings, body: object, ip: str, now: datetime) -> tuple[dict, str]:
    if not isinstance(body, dict):
        raise invalid_request("Body must be a JSON object.")
    email = normalize_email(body.get("email"))
    password = body.get("password")
    if not isinstance(password, str) or not password:
        raise invalid_request("password is required.")
    _enforce_login_limit(db, settings, email, ip, now)
    db.add(LoginAttempt(email=email, ip=ip, created_at=now))
    db.commit()
    user = db.query(User).filter(User.email == email).one_or_none()
    if user is None or not verify_password(user.password_hash, password):
        raise unauthorized("Email or password is wrong.")
    if user.locked:
        raise forbidden_locked()
    token = issue_session(db, settings, user, now, KIND_WEB)
    return {"user": public_user(user)}, token


def issue_session(db: Session, settings: Settings, user: User, now: datetime, kind: str) -> str:
    token = new_session_token()
    db.add(
        SessionToken(
            id=str(uuid.uuid4()),
            user_id=user.id,
            token_hash=hash_session_token(settings, token),
            kind=kind,
            expires_at=session_expiry(now),
            created_at=now,
        )
    )
    db.commit()
    return token


def authenticate(
    db: Session, settings: Settings, token: str, now: datetime, *, kind: str
) -> tuple[User, SessionToken]:
    row = (
        db.query(SessionToken)
        .filter(SessionToken.token_hash == hash_session_token(settings, token))
        .one_or_none()
    )
    if row is None or now >= row.expires_at or row.kind != kind:
        raise unauthorized()
    user = db.get(User, row.user_id)
    if user is None:
        raise unauthorized()
    return user, row


def logout_session(db: Session, row: SessionToken) -> None:
    db.query(SessionToken).filter(SessionToken.id == row.id).delete(synchronize_session=False)
    db.commit()


def list_sessions(db: Session, user: User, current: SessionToken) -> dict:
    rows = (
        db.query(SessionToken)
        .filter(SessionToken.user_id == user.id)
        .order_by(SessionToken.created_at, SessionToken.id)
        .all()
    )
    return {
        "sessions": [
            {
                "id": row.id,
                "kind": row.kind,
                "created_at": _iso(row.created_at),
                "current": row.id == current.id,
            }
            for row in rows
        ]
    }


def delete_session(db: Session, user: User, session_id: str) -> None:
    deleted = (
        db.query(SessionToken)
        .filter(SessionToken.id == session_id, SessionToken.user_id == user.id)
        .delete(synchronize_session=False)
    )
    db.commit()
    if not deleted:
        raise not_found("Session was not found.")


def delete_account(db: Session, user: User, session: SessionToken, body: object, now: datetime) -> None:
    if session.kind != KIND_WEB:
        raise forbidden_invalid("Delete this account from the web app.")
    if not isinstance(body, dict):
        raise invalid_request("Body must be a JSON object.")
    if user.password_hash:
        password = body.get("password")
        if not isinstance(password, str) or not verify_password(user.password_hash, password):
            raise unauthorized("Email or password is wrong.")
    else:
        if now - session.created_at > timedelta(seconds=DELETE_FRESH_SECONDS):
            raise reauth_required()
        confirm = body.get("confirm_email")
        if not isinstance(confirm, str):
            raise invalid_request("confirm_email must match this account.")
        if normalize_email(confirm) != user.email:
            raise invalid_request("confirm_email must match this account.")
    _delete_user_rows(db, user)


def finish_google_signin(
    db: Session,
    settings: Settings,
    *,
    sub: str,
    email: str,
    name: str | None,
    now: datetime,
) -> tuple[str, str]:
    """Return ('session', token) or ('email_exists', ''). Never links a password account."""
    user = db.query(User).filter(User.google_sub == sub).one_or_none()
    if user is None:
        existing = db.query(User).filter(User.email == email).one_or_none()
        if existing is not None:
            return "email_exists", ""
        user = User(
            id=str(uuid.uuid4()),
            email=email,
            password_hash=None,
            google_sub=sub,
            name=name,
            plan="free",
            plan_expires_at=None,
            created_at=now,
            locked=False,
            daily_quota_limit=None,
        )
        db.add(user)
        db.commit()
    else:
        if name:
            user.name = name
        if email != user.email:
            taken = db.query(User).filter(User.email == email, User.id != user.id).one_or_none()
            if taken is not None:
                db.commit()
                return "email_exists", ""
            user.email = email
        db.commit()
    if user.locked:
        return "locked", ""
    token = issue_session(db, settings, user, now, KIND_WEB)
    return "session", token


def begin_desktop(db: Session, settings: Settings, ip: str, now: datetime) -> dict:
    _enforce_begin_limit(db, settings, ip, now)
    handle = secrets.token_urlsafe(24)
    poll_secret = secrets.token_urlsafe(32)
    user_code = _user_code()
    db.add(
        DesktopHandoff(
            handle=handle,
            poll_secret_hash=hash_session_token(settings, poll_secret),
            user_code=user_code,
            user_id=None,
            status="pending",
            expires_at=now + timedelta(seconds=DESKTOP_TTL_SECONDS),
            created_at=now,
        )
    )
    db.commit()
    return {
        "handle": handle,
        "poll_secret": poll_secret,
        "user_code": user_code,
        "login_url": f"{settings.web_app_url}/desktop?handle={handle}",
        "expires_in": DESKTOP_TTL_SECONDS,
        "interval": DESKTOP_INTERVAL_SECONDS,
    }


def desktop_info(db: Session, handle: object, now: datetime) -> dict:
    row = _live_handoff(db, handle, now)
    remaining = int((row.expires_at - now).total_seconds())
    return {"user_code": row.user_code, "expires_in": max(0, remaining)}


def desktop_approve(db: Session, user: User, handle: object, now: datetime) -> None:
    row = _live_handoff(db, handle, now)
    if row.status != "pending":
        raise invalid_request("This sign-in request is no longer pending.")
    row.status = "approved"
    row.user_id = user.id
    db.commit()


def desktop_deny(db: Session, handle: object, now: datetime) -> None:
    row = _live_handoff(db, handle, now)
    if row.status != "pending":
        raise invalid_request("This sign-in request is no longer pending.")
    row.status = "denied"
    db.commit()


def desktop_claim(db: Session, settings: Settings, body: object, now: datetime) -> dict:
    if not isinstance(body, dict):
        raise invalid_request("Body must be a JSON object.")
    handle = body.get("handle")
    poll_secret = body.get("poll_secret")
    if not isinstance(handle, str) or not handle or not isinstance(poll_secret, str) or not poll_secret:
        raise invalid_request("handle and poll_secret are required.")
    row = db.get(DesktopHandoff, handle)
    digest = hash_session_token(settings, poll_secret)
    if row is None or not _same_text(row.poll_secret_hash, digest):
        raise not_found("Sign-in request was not found.")
    if now >= row.expires_at or row.status == "consumed":
        return {"status": "expired"}
    if row.status == "pending":
        return {"status": "pending"}
    if row.status == "denied":
        return {"status": "denied"}
    if row.status != "approved" or not row.user_id:
        return {"status": "expired"}
    user = db.get(User, row.user_id)
    if user is None:
        return {"status": "expired"}
    token = new_session_token()
    db.add(
        SessionToken(
            id=str(uuid.uuid4()),
            user_id=user.id,
            token_hash=hash_session_token(settings, token),
            kind=KIND_DESKTOP,
            expires_at=session_expiry(now),
            created_at=now,
        )
    )
    row.status = "consumed"
    db.commit()
    return {"status": "done", "session_token": token, "user": public_user(user)}


def _live_handoff(db: Session, handle: object, now: datetime) -> DesktopHandoff:
    if not isinstance(handle, str) or not handle:
        raise invalid_request("handle is required.")
    row = db.get(DesktopHandoff, handle)
    if row is None or now >= row.expires_at or row.status in {"denied", "consumed"}:
        raise not_found("Sign-in request was not found.")
    return row


def _enforce_login_limit(db: Session, settings: Settings, email: str, ip: str, now: datetime) -> None:
    window_start = now - timedelta(seconds=settings.login_window_seconds)
    by_email = (
        db.query(LoginAttempt)
        .filter(LoginAttempt.email == email, LoginAttempt.created_at > window_start)
        .count()
    )
    by_ip = (
        db.query(LoginAttempt)
        .filter(
            LoginAttempt.ip == ip,
            LoginAttempt.email.notin_(_IP_COUNTER_MARKERS),
            LoginAttempt.created_at > window_start,
        )
        .count()
    )
    if by_email >= settings.login_limit_per_email or by_ip >= settings.login_limit_per_ip:
        raise quota_exceeded(settings.login_window_seconds, "Too many sign-in attempts.")


def _enforce_register_limit(db: Session, settings: Settings, ip: str, now: datetime) -> None:
    window_start = now - timedelta(seconds=settings.login_window_seconds)
    by_ip = (
        db.query(LoginAttempt)
        .filter(
            LoginAttempt.email == REGISTER_IP_MARKER,
            LoginAttempt.ip == ip,
            LoginAttempt.created_at > window_start,
        )
        .count()
    )
    if by_ip >= settings.login_limit_per_ip:
        raise quota_exceeded(settings.login_window_seconds, "Too many registration attempts.")
    db.add(LoginAttempt(email=REGISTER_IP_MARKER, ip=ip, created_at=now))
    db.commit()


def _enforce_begin_limit(db: Session, settings: Settings, ip: str, now: datetime) -> None:
    window_start = now - timedelta(seconds=settings.login_window_seconds)
    by_ip = (
        db.query(LoginAttempt)
        .filter(
            LoginAttempt.email == DESKTOP_BEGIN_MARKER,
            LoginAttempt.ip == ip,
            LoginAttempt.created_at > window_start,
        )
        .count()
    )
    if by_ip >= settings.login_limit_per_ip:
        raise quota_exceeded(settings.login_window_seconds, "Too many sign-in attempts.")
    db.add(LoginAttempt(email=DESKTOP_BEGIN_MARKER, ip=ip, created_at=now))
    db.commit()


def _delete_user_rows(db: Session, user: User) -> None:
    user_id = user.id
    db.query(SessionToken).filter(SessionToken.user_id == user_id).delete(synchronize_session=False)
    db.query(DesktopHandoff).filter(DesktopHandoff.user_id == user_id).delete(synchronize_session=False)
    db.query(AuditLog).filter(AuditLog.user_id == user_id).delete(synchronize_session=False)
    db.query(QuotaEvent).filter(QuotaEvent.user_id == user_id).delete(synchronize_session=False)
    db.query(RateHit).filter(RateHit.user_id == user_id).delete(synchronize_session=False)
    db.query(LoginAttempt).filter(LoginAttempt.email == user.email).delete(synchronize_session=False)
    db.query(User).filter(User.id == user_id).delete(synchronize_session=False)
    db.commit()


def _user_code() -> str:
    chars = "".join(secrets.choice(USER_CODE_ALPHABET) for _ in range(8))
    return f"{chars[:4]}-{chars[4:]}"


def _same_text(left: str, right: str) -> bool:
    try:
        return secrets.compare_digest(left, right)
    except (TypeError, ValueError):
        return False


def _iso(value: datetime) -> str:
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")
