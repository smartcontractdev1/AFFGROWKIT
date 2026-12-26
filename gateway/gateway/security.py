"""Passwords (argon2) and session tokens (random, stored as HMAC)."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from gateway.config import Settings

_HASHER = PasswordHasher()
SESSION_DAYS = 30


def hash_password(password: str) -> str:
    return _HASHER.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    if not password_hash:
        return False
    try:
        return _HASHER.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_session_token(settings: Settings, token: str) -> str:
    return hmac.new(
        settings.session_pepper.encode("utf-8"),
        token.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def session_expiry(now: datetime) -> datetime:
    return now + timedelta(days=SESSION_DAYS)
