"""API error shape from docs/gateway-api.md."""


class ConfigError(Exception):
    """gateway/.env is missing a required name. The message lists names only."""


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra: object) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra


def unauthorized(message: str = "Sign in required.") -> ApiError:
    return ApiError(401, "unauthorized", message)


def forbidden_locked() -> ApiError:
    return ApiError(403, "forbidden_locked", "This account is locked.")


def quota_exceeded(retry_after: int, message: str) -> ApiError:
    return ApiError(429, "quota_exceeded", message, retry_after=int(retry_after))


def invalid_request(message: str) -> ApiError:
    return ApiError(400, "invalid_request", message)


def forbidden_invalid(message: str) -> ApiError:
    """403 with code invalid_request. Used for cookie Origin checks and desktop-only refusals."""
    return ApiError(403, "invalid_request", message)


def plan_required(feature: str) -> ApiError:
    return ApiError(
        403,
        "plan_required",
        "This plan does not include that feature.",
        detail={"feature": feature},
    )


def reauth_required() -> ApiError:
    return ApiError(401, "reauth_required", "Sign in again before deleting this account.")


def conflict(message: str) -> ApiError:
    return ApiError(409, "conflict", message)


def google_auth_revoked() -> ApiError:
    return ApiError(
        401,
        "google_auth_revoked",
        "Google Ads access was revoked. Connect the account again.",
    )


def google_error(detail: str) -> ApiError:
    return ApiError(502, "google_error", "Google Ads returned an error.", detail=detail)


def not_found(message: str = "Not found.") -> ApiError:
    return ApiError(404, "not_found", message)


def internal() -> ApiError:
    return ApiError(500, "internal", "Something went wrong.")
