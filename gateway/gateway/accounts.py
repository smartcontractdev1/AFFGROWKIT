"""App accounts: register, login, session, delete."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from gateway.config import Settings
from gateway.db import AuditLog, LoginAttempt, QuotaEvent, RateHit, SessionToken, User
from gateway.errors import forbidden_locked, invalid_request, quota_exceeded, unauthorized
from gateway.limits import limit_for, used_today
from gateway.requests import normalize_email, require_password
from gateway.security import hash_password, hash_session_token, new_session_token, session_expiry, verify_password


def _public_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "created_at": user.created_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def register(db: Session, settings: Settings, body: object, now: datetime) -> dict:
    if not isinstance(body, dict):
        raise invalid_request("Body must be a JSON object.")
    email = normalize_email(body.get("email"))
    password = require_password(body.get("password"))
    if db.query(User).filter(User.email == email).one_or_none():
        raise invalid_request("An account with this email already exists.")
    user = User(
        id=str(uuid.uuid4()),
        email=email,
        password_hash=hash_password(password),
        created_at=now,
        locked=False,
        daily_quota_limit=None,
    )
    db.add(user)
    db.commit()
    return _issue(db, settings, user, now)


def _issue(db: Session, settings: Settings, user: User, now: datetime) -> dict:
    token = new_session_token()
    db.add(
        SessionToken(
            id=str(uuid.uuid4()),
            user_id=user.id,
            token_hash=hash_session_token(settings, token),
            expires_at=session_expiry(now),
            created_at=now,
        )
    )
    db.commit()
    return {"session_token": token, "user": {"id": user.id, "email": user.email}}


def login(db: Session, settings: Settings, body: object, ip: str, now: datetime) -> dict:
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
    return _issue(db, settings, user, now)


def _enforce_login_limit(db: Session, settings: Settings, email: str, ip: str, now: datetime) -> None:
    window_start = now - timedelta(seconds=settings.login_window_seconds)
    by_email = (
        db.query(LoginAttempt)
        .filter(LoginAttempt.email == email, LoginAttempt.created_at > window_start)
        .count()
    )
    by_ip = (
        db.query(LoginAttempt)
        .filter(LoginAttempt.ip == ip, LoginAttempt.created_at > window_start)
        .count()
    )
    if by_email >= settings.login_limit_per_email or by_ip >= settings.login_limit_per_ip:
        raise quota_exceeded(settings.login_window_seconds, "Too many sign-in attempts.")


def user_from_token(db: Session, settings: Settings, token: str, now: datetime) -> User:
    row = (
        db.query(SessionToken)
        .filter(SessionToken.token_hash == hash_session_token(settings, token))
        .one_or_none()
    )
    if row is None or now >= row.expires_at:
        raise unauthorized()
    user = db.get(User, row.user_id)
    if user is None:
        raise unauthorized()
    return user


def logout(db: Session, settings: Settings, token: str) -> None:
    digest = hash_session_token(settings, token)
    db.query(SessionToken).filter(SessionToken.token_hash == digest).delete(synchronize_session=False)
    db.commit()


def profile(db: Session, settings: Settings, user: User, now: datetime) -> dict:
    return {
        "user": _public_user(user),
        "quota": {
            "used_today": used_today(db, user.id, now),
            "limit_today": limit_for(user, settings),
        },
    }


def delete_account(db: Session, user: User, password: object) -> None:
    if not isinstance(password, str) or not verify_password(user.password_hash, password):
        raise unauthorized("Email or password is wrong.")
    user_id = user.id
    db.query(SessionToken).filter(SessionToken.user_id == user_id).delete(synchronize_session=False)
    db.query(AuditLog).filter(AuditLog.user_id == user_id).delete(synchronize_session=False)
    db.query(QuotaEvent).filter(QuotaEvent.user_id == user_id).delete(synchronize_session=False)
    db.query(RateHit).filter(RateHit.user_id == user_id).delete(synchronize_session=False)
    db.query(LoginAttempt).filter(LoginAttempt.email == user.email).delete(synchronize_session=False)
    db.query(User).filter(User.id == user_id).delete(synchronize_session=False)
    db.commit()
