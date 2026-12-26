"""Google sign-in (openid email profile). Tokens from this flow are never stored or logged."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
from datetime import datetime, timedelta, timezone

from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from gateway.config import Settings
from gateway.google_oauth import TOKEN_URL, code_challenge, new_code_verifier
from gateway.google_oauth import OAuthHttp

logger = logging.getLogger("gateway.signin")

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
SIGNIN_SCOPE = "openid email profile"
STATE_COOKIE = "agk_google_state"
STATE_MAX_AGE_SECONDS = 600


def build_signin_url(settings: Settings, *, state: str, verifier: str) -> str:
    from urllib.parse import urlencode

    query = urlencode(
        {
            "client_id": settings.google_oauth_client_id,
            "redirect_uri": settings.google_signin_redirect_uri,
            "response_type": "code",
            "scope": SIGNIN_SCOPE,
            "prompt": "select_account",
            "state": state,
            "code_challenge": code_challenge(verifier),
            "code_challenge_method": "S256",
        }
    )
    return f"{AUTH_URL}?{query}"


def exchange_signin_code(settings: Settings, http: OAuthHttp, *, code: str, verifier: str) -> str:
    """Return the ID token. The access token in the response is discarded and not logged."""
    status, body = http.post_form(
        TOKEN_URL,
        {
            "code": code,
            "client_id": settings.google_oauth_client_id,
            "client_secret": settings.google_oauth_client_secret,
            "redirect_uri": settings.google_signin_redirect_uri,
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        },
    )
    token = body.get("id_token") if status == 200 else None
    if not isinstance(token, str) or not token:
        logger.info("google_signin_exchange_failed status=%s", status)
        raise RuntimeError("google_signin_exchange_failed")
    logger.info("google_signin_exchange_ok")
    return token


CLOCK_SKEW_SECONDS = 60


def verify_google_id_token(token: str, client_id: str) -> dict:
    # Without a skew allowance a server clock a few seconds behind Google rejects every
    # fresh token as "used too early" (seen on the owner's PC, 7 s behind).
    claims = id_token.verify_oauth2_token(
        token, google_requests.Request(), client_id, clock_skew_in_seconds=CLOCK_SKEW_SECONDS
    )
    if not isinstance(claims, dict):
        raise ValueError("google_signin_bad_token")
    return claims


def signin_failure(exc: Exception) -> bool:
    return isinstance(exc, (RuntimeError, ValueError, GoogleAuthError))


def identity_from_claims(claims: object) -> tuple[str, str, str | None] | None:
    """Return (sub, email, name) when the ID token is a verified identity. Otherwise None."""
    from gateway.errors import ApiError
    from gateway.requests import normalize_email

    if not isinstance(claims, dict) or claims.get("email_verified") is not True:
        return None
    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub.strip():
        return None
    try:
        email = normalize_email(claims.get("email"))
    except ApiError:
        return None
    name = claims.get("name")
    if isinstance(name, str):
        name = name.strip()[:200] or None
    else:
        name = None
    return sub.strip()[:255], email, name


def new_signin_verifier() -> str:
    return new_code_verifier()


def _epoch(now: datetime) -> int:
    return int(now.replace(tzinfo=timezone.utc).timestamp())


def seal_state(settings: Settings, *, state: str, verifier: str, next_path: str, now: datetime) -> str:
    payload = {
        "exp": _epoch(now) + STATE_MAX_AGE_SECONDS,
        "next": next_path,
        "state": state,
        "verifier": verifier,
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    body = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    mac = hmac.new(settings.session_pepper.encode("utf-8"), body.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{body}.{mac}"


def unseal_state(settings: Settings, sealed: str, now: datetime) -> dict | None:
    if not isinstance(sealed, str) or "." not in sealed:
        return None
    body, mac = sealed.rsplit(".", 1)
    expected = hmac.new(
        settings.session_pepper.encode("utf-8"), body.encode("ascii"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(expected, mac):
        return None
    padded = body + "=" * (-len(body) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except (json.JSONDecodeError, ValueError):
        return None
    if not isinstance(payload, dict):
        return None
    exp = payload.get("exp")
    state = payload.get("state")
    verifier = payload.get("verifier")
    next_path = payload.get("next")
    if not isinstance(exp, int) or _epoch(now) > exp:
        return None
    if not isinstance(state, str) or not isinstance(verifier, str) or not isinstance(next_path, str):
        return None
    return {"state": state, "verifier": verifier, "next": next_path}


def safe_next(raw: object) -> str:
    """Relative path starting with / but not //. Anything else becomes /."""
    if not isinstance(raw, str) or not raw.startswith("/") or raw.startswith("//"):
        return "/"
    if "\\" in raw or any(ch.isspace() or ord(ch) < 32 for ch in raw):
        return "/"
    return raw


def state_cookie_kwargs(settings: Settings) -> dict:
    return {
        "httponly": True,
        "secure": settings.gateway_base_url.startswith("https://"),
        "samesite": "lax",
        "path": "/",
        "max_age": STATE_MAX_AGE_SECONDS,
    }
