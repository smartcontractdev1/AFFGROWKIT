"""Google OAuth hand-off: PKCE S256, code exchange, revoke. Scope is adwords only."""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import secrets
from urllib.parse import urlencode

import httpx

from gateway.config import Settings

logger = logging.getLogger("gateway.oauth")

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
ADWORDS_SCOPE = "https://www.googleapis.com/auth/adwords"


class OAuthHttp:
    def post_form(self, url: str, data: dict[str, str]) -> tuple[int, dict]:
        response = httpx.post(url, data=data, timeout=30.0)
        body: dict = {}
        if response.content:
            try:
                parsed = response.json()
            except json.JSONDecodeError:
                parsed = {}
            if isinstance(parsed, dict):
                body = parsed
        return response.status_code, body


def new_code_verifier() -> str:
    return secrets.token_urlsafe(64)


def code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def build_auth_url(settings: Settings, *, state: str, verifier: str) -> str:
    query = urlencode(
        {
            "client_id": settings.google_oauth_client_id,
            "redirect_uri": settings.oauth_redirect_uri,
            "response_type": "code",
            "scope": ADWORDS_SCOPE,
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
            "code_challenge": code_challenge(verifier),
            "code_challenge_method": "S256",
        }
    )
    return f"{AUTH_URL}?{query}"


def _email_from_id_token(id_token: str) -> str | None:
    parts = id_token.split(".")
    if len(parts) < 2:
        return None
    padded = parts[1] + "=" * (-len(parts[1]) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except (json.JSONDecodeError, ValueError):
        return None
    email = payload.get("email")
    if isinstance(email, str) and email.strip():
        return email.strip()
    return None


def exchange_code(settings: Settings, http: OAuthHttp, *, code: str, verifier: str) -> tuple[str, str | None]:
    status, body = http.post_form(
        TOKEN_URL,
        {
            "code": code,
            "client_id": settings.google_oauth_client_id,
            "client_secret": settings.google_oauth_client_secret,
            "redirect_uri": settings.oauth_redirect_uri,
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        },
    )
    refresh = body.get("refresh_token") if status == 200 else None
    if not isinstance(refresh, str) or not refresh:
        logger.info("oauth_exchange_failed status=%s", status)
        raise RuntimeError("oauth_exchange_failed")
    email = None
    id_token = body.get("id_token")
    if isinstance(id_token, str):
        email = _email_from_id_token(id_token)
    logger.info("oauth_exchange_ok has_email=%s", bool(email))
    return refresh, email


def revoke_token(http: OAuthHttp, refresh_token: str) -> None:
    status, _body = http.post_form(REVOKE_URL, {"token": refresh_token})
    logger.info("oauth_revoke status=%s", status)
    if status != 200:
        raise RuntimeError("oauth_revoke_failed")
