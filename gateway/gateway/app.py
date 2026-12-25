"""FastAPI application. Run one process: the OAuth hand-off is in memory."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse

from gateway.accounts import delete_account, login, logout, profile, register, user_from_token
from gateway.audit import PURGE_INTERVAL_SECONDS, purge_old_audits, write_audit
from gateway.config import Settings
from gateway.db import init_db, make_engine, make_session_factory
from gateway.errors import ApiError, google_error, internal, invalid_request, not_found, unauthorized
from gateway.google_ads import run_command
from gateway.google_client import build_ads_client
from gateway.google_errors import map_google_exception
from gateway.google_oauth import OAuthHttp, build_auth_url, exchange_code, new_code_verifier, revoke_token
from gateway.limits import enforce_quota
from gateway.oauth_store import HANDOFF_SECONDS, HandoffStore
from gateway.requests import parse_command

logger = logging.getLogger("gateway")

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


def _bearer(request: Request) -> str:
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        raise unauthorized()
    token = header[7:].strip()
    if not token:
        raise unauthorized()
    return token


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
                    purge_old_audits(db, app.state.now())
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
    app.state.settings = settings
    app.state.now = now
    app.state.session_factory = session_factory
    app.state.handoffs = HandoffStore()
    app.state.http = oauth_http
    app.state.client_factory = client_factory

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
        return user_from_token(database, settings, _bearer(request), app.state.now())

    @app.post("/v1/auth/register")
    async def register_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            return register(database, settings, body, app.state.now())
        finally:
            database.close()

    @app.post("/v1/auth/login")
    async def login_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            return login(database, settings, body, _client_ip(request), app.state.now())
        finally:
            database.close()

    @app.post("/v1/auth/logout")
    async def logout_route(request: Request):
        database = db()
        try:
            token = _bearer(request)
            require_user(request, database)
            logout(database, settings, token)
            return {}
        finally:
            database.close()

    @app.get("/v1/me")
    async def me_route(request: Request):
        database = db()
        try:
            user = require_user(request, database)
            return profile(database, settings, user, app.state.now())
        finally:
            database.close()

    @app.delete("/v1/me")
    async def delete_route(request: Request):
        body = await _json_object(request)
        database = db()
        try:
            user = require_user(request, database)
            if not isinstance(body, dict):
                raise invalid_request("Body must be a JSON object.")
            delete_account(database, user, body.get("password"))
            return {}
        finally:
            database.close()

    @app.post("/v1/google/connect/begin")
    async def begin_route(request: Request):
        database = db()
        try:
            user = require_user(request, database)
            if user.locked:
                from gateway.errors import forbidden_locked

                raise forbidden_locked()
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
            user = require_user(request, database)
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
            user = require_user(request, database)
            if user.locked:
                from gateway.errors import forbidden_locked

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
            user = require_user(request, database)
            raw = await _json_object(request)
            try:
                parsed = parse_command(command, raw)
            except ApiError as exc:
                _audit(database, user.id, command, _customer_or_none(raw), app.state.now(), False, exc.code)
                raise
            if user.locked:
                from gateway.errors import forbidden_locked

                _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), False, "forbidden_locked")
                raise forbidden_locked()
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
                logger.info("ads_failed command=%s error=%s", command, mapped.code)
                _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), False, mapped.code)
                raise mapped from None
            _audit(database, user.id, command, parsed.get("customer_id"), app.state.now(), True, None)
            logger.info("ads_ok command=%s customer_id=%s", command, parsed.get("customer_id"))
            return result
        finally:
            database.close()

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


async def _json_object(request: Request):
    raw = await request.body()
    if not raw:
        return {}
    try:
        import json

        parsed = json.loads(raw)
    except json.JSONDecodeError:
        raise invalid_request("Body must be JSON.") from None
    return parsed
