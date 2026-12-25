"""Map Google client failures onto the gateway error codes. Details are codes, not ad text."""

from __future__ import annotations

from gateway.errors import ApiError, google_auth_revoked, google_error

_REVOKED_MARKERS = (
    "OAUTH_TOKEN_REVOKED",
    "INVALID_GRANT",
    "invalid_grant",
    "UNAUTHENTICATED",
)


def _detail(exc: Exception) -> str:
    failure = getattr(exc, "failure", None)
    errors = getattr(failure, "errors", None) or []
    if errors:
        code = getattr(errors[0], "error_code", None)
        text = str(code).strip() if code is not None else ""
        if text:
            return text.splitlines()[0][:200]
    return type(exc).__name__


def _is_revoked(exc: Exception, detail: str) -> bool:
    if type(exc).__name__ == "RefreshError":
        return True
    blob = f"{detail} {exc}"
    return any(marker in blob for marker in _REVOKED_MARKERS)


def map_google_exception(exc: Exception) -> ApiError:
    detail = _detail(exc)
    if _is_revoked(exc, detail):
        return google_auth_revoked()
    return google_error(detail)
