"""FastAPI application. Run one process: the OAuth hand-off is in memory."""

from __future__ import annotations

import asyncio
import json
import logging
import secrets
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response

from gateway.accounts import (
    KIND_DESKTOP,
    KIND_WEB,
    authenticate,
    begin_desktop,
    delete_account,
    delete_session,
    desktop_approve,
    desktop_claim,
    desktop_deny,
    desktop_info,
    finish_google_signin,
    list_sessions,
    login_web,
    logout_session,
    profile,
    register_web,
)
from gateway.audit import PURGE_INTERVAL_SECONDS, daily_cleanup, write_audit
from gateway.config import Settings
from gateway.db import init_db, make_engine, make_session_factory
from gateway.entitlements import entitlements
from gateway.errors import (
    ApiError,
    forbidden_invalid,
    forbidden_locked,
    google_error,
    internal,
    invalid_request,
    not_found,
    plan_required,
    unauthorized,
)
from gateway.google_ads import run_command
from gateway.telemetry import ingest as ingest_telemetry
from gateway.google_client import build_ads_client
from gateway.google_errors import map_google_exception
from gateway.google_oauth import OAuthHttp, build_auth_url, exchange_code, new_code_verifier, revoke_token
from gateway.google_signin import (
    STATE_COOKIE,
    build_signin_url,
    exchange_signin_code,
    identity_from_claims,
    new_signin_verifier,
    seal_state,
    signin_failure,
    state_cookie_kwargs,
    unseal_state,
    verify_google_id_token,
    safe_next,
)
from gateway.limits import enforce_quota
from gateway.oauth_store import HANDOFF_SECONDS, HandoffStore
from gateway.requests import parse_command

logger = logging.getLogger("gateway")

SESSION_COOKIE = "agk_session"
SESSION_MAX_AGE = 30 * 24 * 60 * 60

_CONNECTED = """<!doctype html>
<meta charset="utf-8">
<title>AffGrowKit</title>
<p>Connected — return to AffGrowKit</p>
"""
_DENIED = """<!doctype html>
<meta charset="utf-8">
<title>AffGrowKit</title>
<p>Google Ads was not connected. Return to AffGrowKit.</p>
"""
_STALE = """<!doctype html>
<meta charset="utf-8">
<title>AffGrowKit</title>
<p>This connection link is no longer valid. Return to AffGrowKit and try again.</p>
"""


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _error_body(exc: ApiError) -> dict:
    error = {"code": exc.code, "message": exc.message}
    if "retry_after" in exc.extra:
        error["retry_after"] = exc.extra["retry_after"]
    if "detail" in exc.extra:
        error["detail"] = exc.extra["detail"]
    return {"error": error}


def _client_ip(request: Request) -> str:
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def create_app(
    settings: Settings,
    *,
    now=utcnow,
    http: OAuthHttp | None = None,
    client_factory=build_ads_client,
    signin_exchange=None,
    signin_verify=None,
) -> FastAPI:
    engine = make_engine(settings)
    init_db(engine)
    session_factory = make_session_factory(engine)
    oauth_http = http or OAuthHttp()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        stop = asyncio.Event()

        async def loop() -> None:
            while not stop.is_set():
                db = session_factory()
                try:
                    daily_cleanup(db, app.state.now())
                finally:
                    db.close()
                with suppress(asyncio.TimeoutError):
                    await asyncio.wait_for(stop.wait(), timeout=PURGE_INTERVAL_SECONDS)

        task = asyncio.create_task(loop())
        try:
            yield
        finally:
            stop.set()
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    app = FastAPI(lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_app_url],
        allow_credentials=True,
        allow_methods=["GET", "POST", "DELETE", "HEAD", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Google-Refresh-Token"],
    )
    app.state.settings = settings
    app.state.now = now
    app.state.session_factory = session_factory
    app.state.handoffs = HandoffStore()
    app.state.http = oauth_http
    app.state.client_factory = client_factory
    app.state.signin_exchange = signin_exchange or exchange_signin_code
    app.state.signin_verify = signin_verify or verify_google_id_token

    logging.getLogger("gateway").setLevel(logging.INFO)
    logging.getLogger("google.ads").setLevel(logging.CRITICAL)
    logging.getLogger("google.auth").setLevel(logging.CRITICAL)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    @app.exception_handler(ApiError)
    async def on_api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(status_code=exc.status, content=_error_body(exc))

    @app.exception_handler(Exception)
    async def on_unexpected(_request: Request, exc: Exception) -> JSONResponse:
        logger.error("unhandled %s", type(exc).__name__)
        return JSONResponse(status_code=500, content=_error_body(internal()))

    def db():
        return session_factory()

    def require_user(request: Request, database):
        header = request.headers.get("authorization", "")
        if header.startswith("Bearer "):
            token = header[7:].strip()
            if not token:
                raise unauthorized()
            return authenticate(database, settings, token, app.state.now(), kind=KIND_DESKTOP)
        cookie = request.cookies.get(SESSION_COOKIE)
        if not cookie:
            raise unauthorized()
        if request.method not in {"GET", "HEAD"}:
            _require_web_write(request, settings)
        return authenticate(database, settings, cookie, app.state.now(), kind=KIND_WEB)

    def require_web(request: Request, database):
        user, session = require_user(request, database)
        if session.kind != KIND_WEB:
            raise forbidden_invalid("This action is only available in the web app.")
        return user, session

    def require_ads(user) -> None:
        flags = entitlements(user.plan, user.plan_expires_at, app.state.now())
        if not flags["ads"]:
            raise plan_required("ads")

    @app.get("/v1/auth/google/start")
    async def google_start(request: Request):
        nxt = safe_next(request.query_params.get("next"))
        state = secrets.token_urlsafe(24)
        verifier = new_signin_verifier()
        sealed = seal_state(
            settings, state=state, verifier=verifier, next_path=nxt, now=app.state.now()
        )
        response = RedirectResponse(
            build_signin_url(settings, state=state, verifier=verifier), status_code=302
        )
        response.set_cookie(STATE_COOKIE, sealed, **state_cookie_kwargs(settings))
        return response

    @app.get("/v1/auth/google/callback")
    async def google_callback(request: Request):
        opened = unseal_state(settings, request.cookies.get(STATE_COOKIE, ""), app.state.now())
        state = request.query_params.get("state", "")
        if opened is None or not _same_secret(opened["state"], state):
            logger.warning("google_signin outcome=failed reason=state")
            return _signin_error(settings, "google_failed")
        code = request.query_params.get("code", "")
        if request.query_params.get("error") or not code:
            logger.warning("google_signin outcome=failed reason=google_denied_or_no_code")
            return _signin_error(settings, "google_failed")
        try:
            raw_token = app.state.signin_exchange(
                settings, app.state.http, code=code, verifier=opened["verifier"]
            )
            claims = app.state.signin_verify(raw_token, settings.google_oauth_client_id)
        except Exception as exc:  # noqa: BLE001 — token values stay out of the log
            if not signin_failure(exc):
                logger.error("unhandled %s", type(exc).__name__)
                return _signin_error(settings, "google_failed")
            logger.warning("google_signin outcome=failed reason=%s", type(exc).__name__)
            return _signin_error(settings, "google_failed")
        identity = identity_from_claims(claims)
        if identity is None:
            logger.warning("google_signin outcome=failed reason=identity")
            return _signin_error(settings, "google_failed")
        sub, email, name = identity
        database = db()
        try:
            outcome, token = finish_google_signin(
                database, settings, sub=sub, email=email, name=name, now=app.state.now()
            )
        finally:
            database.close()
        if outcome == "email_exists":
            logger.info("google_signin outcome=email_exists")
            return _signin_error(settings, "email_exists")
        if outcome != "session" or not token:
            logger.warning("google_signin outcome=failed reason=%s", outcome)
            return _signin_error(settings, "google_failed")
        logger.info("google_signin outcome=ok")
        return _signin_success(settings, token, opened["next"])

    @app.post("/v1/auth/web/register")
    async def register_route(request: Request):
        _require_web_write(request, settings)
        body = await _json_object(request)
        database = db()
        try:
            payload, token = register_web(
                database, settings, body, _client_ip(request), app.state.now()
            )
        finally:
            database.close()
        return _json_session(settings, payload, token)

    @app.post("/v1/auth/web/login")
    async def login_route(request: Request):
        _require_web_write(request, settings)
        body = await _json_object(request)
        database = db()
        try:
            payload, token = login_web(
                database, settings, body, _client_ip(request), app.state.now()
            )
        finally:
            database.close()
        return _json_session(settings, payload, token)

    @app.post("/v1/auth/logout")
    async def logout_route(request: Request):
        database = db()
        try:
            _user, session = require_user(request, database)
            logout_session(database, session)
        finally:
            database.close()
        response = JSONResponse({})
        _clear_session_cookie(response, settings)
        return response

    @app.post("/v1/auth/desktop/begin")
    async def desktop_begin_route(request: Request):
        database = db()
        try:
            return begin_desktop(database, settings, _client_ip(request), app.state.now())
        finally:
            database.close()

    @app.get("/v1/auth/desktop/info")
    async def desktop_info_route(request: Request):
        database = db()
        try:
            require_web(request, database)
            return desktop_info(database, request.query_params.get("handle"), app.state.now())
        finally:
            database.close()

    @app.post("/v1/auth/desktop/approve")
    async def desktop_approve_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            user, _session = require_web(request, database)
            desktop_approve(database, user, body.get("handle") if isinstance(body, dict) else None, app.state.now())
            return {}
        finally:
            database.close()

    @app.post("/v1/auth/desktop/deny")
    async def desktop_deny_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            require_web(request, database)
            desktop_deny(database, body.get("handle") if isinstance(body, dict) else None, app.state.now())
            return {}
        finally:
            database.close()

    @app.post("/v1/auth/desktop/claim")
    async def desktop_claim_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            return desktop_claim(database, settings, body, app.state.now())
        finally:
            database.close()

    @app.get("/v1/me")
    async def me_route(request: Request):
        database = db()
        try:
            user, _session = require_user(request, database)
            return profile(database, settings, user, app.state.now())
        finally:
            database.close()

    @app.delete("/v1/me")
    async def delete_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            user, session = require_user(request, database)
            delete_account(database, user, session, body, app.state.now())
        finally:
            database.close()
        response = JSONResponse({})
        _clear_session_cookie(response, settings)
        return response

    @app.get("/v1/me/sessions")
    async def sessions_route(request: Request):
        database = db()
        try:
            user, session = require_user(request, database)
            return list_sessions(database, user, session)
        finally:
            database.close()

    @app.delete("/v1/me/sessions/{session_id}")
    async def delete_session_route(session_id: str, request: Request):
        database = db()
        try:
            user, _session = require_user(request, database)
            delete_session(database, user, session_id)
        finally:
            database.close()
        response = JSONResponse({})
        return response

    @app.post("/v1/google/connect/begin")
    async def begin_route(request: Request):
        database = db()
        try:
            user, _session = require_user(request, database)
            if user.locked:
                raise forbidden_locked()
            require_ads(user)
            verifier = new_code_verifier()
            handoff = app.state.handoffs.begin(user.id, verifier, app.state.now())
            return {
                "auth_url": build_auth_url(settings, state=handoff.state, verifier=verifier),
                "handle": handoff.handle,
                "expires_in": HANDOFF_SECONDS,
            }
        finally:
            database.close()

    @app.get("/v1/google/callback")
    async def callback_route(request: Request):
        now = app.state.now()
        state = request.query_params.get("state", "")
        handoff = app.state.handoffs.take_state(state, now)
        if handoff is None:
            return HTMLResponse(_STALE)
        if request.query_params.get("error"):
            app.state.handoffs.mark_denied(handoff.handle, now)
            return HTMLResponse(_DENIED)
        code = request.query_params.get("code", "")
        if not code:
            app.state.handoffs.mark_denied(handoff.handle, now)
            return HTMLResponse(_DENIED)
        try:
            refresh, email = exchange_code(
                settings, app.state.http, code=code, verifier=handoff.code_verifier
            )
        except RuntimeError:
            app.state.handoffs.mark_denied(handoff.handle, now)
            return HTMLResponse(_DENIED)
        app.state.handoffs.mark_ready(handoff.handle, refresh, email, now)
        logger.info("oauth_callback_ready")
        return HTMLResponse(_CONNECTED)

    @app.post("/v1/google/connect/claim")
    async def claim_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            user, _session = require_user(request, database)
            if not isinstance(body, dict) or not isinstance(body.get("handle"), str):
                raise invalid_request("handle is required.")
            status, refresh, email = app.state.handoffs.claim(
                body["handle"], user.id, app.state.now()
            )
            logger.info("oauth_claim status=%s", status if status != "done" else "done")
            if status == "missing":
                raise not_found("Connection handle was not found.")
            if status == "pending":
                return {"status": "pending"}
            if status == "expired":
                return {"status": "expired"}
            if status == "denied":
                return {"status": "denied"}
            return {"status": "done", "refresh_token": refresh, "google_email": email}
        finally:
            database.close()

    @app.post("/v1/google/disconnect")
    async def disconnect_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            user, _session = require_user(request, database)
            if user.locked:
                raise forbidden_locked()
            if not isinstance(body, dict) or not isinstance(body.get("refresh_token"), str):
                raise invalid_request("refresh_token is required.")
            if not body["refresh_token"].strip():
                raise invalid_request("refresh_token is required.")
            try:
                revoke_token(app.state.http, body["refresh_token"])
            except RuntimeError:
                raise google_error("revoke_failed") from None
            return {}
        finally:
            database.close()

    @app.post("/v1/ads/{command}")
    async def ads_route(command: str, request: Request):
        database = db()
        try:
            user, _session = require_user(request, database)
            raw = await _json_object(request)
            if user.locked:
                _audit(
                    database,
                    user.id,
                    command,
                    _customer_or_none(raw),
                    app.state.now(),
                    False,
                    "forbidden_locked",
                )
                raise forbidden_locked()
            try:
                require_ads(user)
            except ApiError as exc:
                _audit(
                    database,
                    user.id,
                    command,
                    _customer_or_none(raw),
                    app.state.now(),
                    False,
                    exc.code,
                )
                raise
            try:
                parsed = parse_command(command, raw)
            except ApiError as exc:
                _audit(database, user.id, command, _customer_or_none(raw), app.state.now(), False, exc.code)
                raise
            refresh = request.headers.get("x-google-refresh-token", "")
            if not refresh.strip():
                _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), False, "invalid_request")
                raise invalid_request("X-Google-Refresh-Token is required.")
            try:
                enforce_quota(database, user, settings, command, app.state.now(), parsed)
            except ApiError as exc:
                _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), False, exc.code)
                raise
            try:
                client = app.state.client_factory(
                    settings, refresh, parsed.get("login_customer_id")
                )
                result = run_command(client, command, parsed, app.state.now())
            except ApiError as exc:
                _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), False, exc.code)
                raise
            except Exception as exc:  # noqa: BLE001 — mapped, then re-raised as ApiError
                mapped = map_google_exception(exc)
                logger.warning("ads_failed command=%s error=%s detail=%s", command, mapped.code, mapped.extra.get("detail"))
                _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), False, mapped.code)
                raise mapped from None
            _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), True, None)
            logger.info("ads_ok command=%s customer_id=%s", command, parsed.get("customer_id"))
            return result
        finally:
            database.close()

    @app.post("/v1/telemetry", status_code=204)
    async def telemetry_route(request: Request):
        # No session, no user id, no client address. A bearer token is ignored.
        raw = await request.body()
        if not raw:
            raise invalid_request("Body must be JSON.")
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            raise invalid_request("Body must be JSON.") from None
        database = db()
        try:
            ingest_telemetry(database, raw, parsed, app.state.now())
        finally:
            database.close()
        return Response(status_code=204)

    return app


def _audit(database, user_id, command, customer_id, now, ok, error_code) -> None:
    write_audit(
        database,
        user_id=user_id,
        command=command,
        customer_id=customer_id,
        now=now,
        ok=ok,
        error_code=error_code,
    )


def _customer_or_none(body: object) -> str | None:
    if isinstance(body, dict) and isinstance(body.get("customer_id"), str) and body["customer_id"].isdigit():
        return body["customer_id"][:32]
    return None


def _require_web_write(request: Request, settings: Settings) -> None:
    """Cookie writes must come from the web app as JSON, not a cross-site form."""
    if request.headers.get("origin") != settings.web_app_url:
        raise forbidden_invalid("Origin is not allowed.")
    media = request.headers.get("content-type", "")
    if media.split(";", 1)[0].strip().lower() != "application/json":
        raise forbidden_invalid("Content-Type must be application/json.")


async def _json_object(request: Request):
    raw = await request.body()
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        raise invalid_request("Body must be JSON.") from None
    return parsed


def _same_secret(left: str, right: str) -> bool:
    try:
        return secrets.compare_digest(left, right)
    except (TypeError, ValueError):
        return False


def _cookie_secure(settings: Settings) -> bool:
    return settings.gateway_base_url.startswith("https://")


def _set_session_cookie(response, settings: Settings, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_MAX_AGE,
        httponly=True,
        secure=_cookie_secure(settings),
        samesite="lax",
        path="/",
    )


def _clear_session_cookie(response, settings: Settings) -> None:
    response.delete_cookie(
        SESSION_COOKIE,
        path="/",
        secure=_cookie_secure(settings),
        samesite="lax",
        httponly=True,
    )


def _clear_state_cookie(response, settings: Settings) -> None:
    flags = state_cookie_kwargs(settings)
    response.delete_cookie(
        STATE_COOKIE,
        path=flags["path"],
        secure=flags["secure"],
        samesite=flags["samesite"],
        httponly=True,
    )


def _json_session(settings: Settings, payload: dict, token: str) -> JSONResponse:
    response = JSONResponse(payload)
    _set_session_cookie(response, settings, token)
    return response


def _signin_error(settings: Settings, code: str) -> RedirectResponse:
    response = RedirectResponse(f"{settings.web_app_url}/signin?error={code}", status_code=302)
    _clear_state_cookie(response, settings)
    return response


def _signin_success(settings: Settings, token: str, next_path: str) -> RedirectResponse:
    response = RedirectResponse(f"{settings.web_app_url}{next_path}", status_code=302)
    _set_session_cookie(response, settings, token)
    _clear_state_cookie(response, settings)
    return response
