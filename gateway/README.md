# Gateway

FastAPI service for AffGrowKit. The desktop app calls this API. Google Ads calls go out from here. The OAuth client secret stays here. Refresh tokens and Ads data do not.

Contract: `docs/gateway-api.md`.

Run **one** uvicorn process. The Google OAuth hand-off keeps the refresh token in process memory for at most 300 seconds. A second worker would not see that hand-off.

## Run locally

Python 3.12.

```text
cd gateway
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
```

Fill every name in `.env`. `GATEWAY_BASE_URL` for local dev is `http://127.0.0.1:8787`. `WEB_APP_URL` for local dev is `http://127.0.0.1:5174`. `GATEWAY_DB_PATH` is a file path such as `gateway.db`. `SESSION_PEPPER` is a random string of at least 16 characters.

```text
.venv\Scripts\python -m uvicorn gateway.asgi:app --host 127.0.0.1 --port 8787
```

Missing or empty names in `.env` print the missing names and exit. Values are not printed.

Admin, from the same directory:

```text
.venv\Scripts\python -m gateway.admin lock user@example.com
.venv\Scripts\python -m gateway.admin unlock user@example.com
.venv\Scripts\python -m gateway.admin quota user@example.com
.venv\Scripts\python -m gateway.admin quota user@example.com 1500
.venv\Scripts\python -m gateway.admin plan user@example.com
.venv\Scripts\python -m gateway.admin plan user@example.com pro 2027-01-31
.venv\Scripts\python -m gateway.admin plan user@example.com free
.venv\Scripts\python -m gateway.admin telemetry
.venv\Scripts\python -m gateway.admin telemetry 7
```

`quota` with one argument prints today's use and the limit. A second argument sets that user's daily limit.

`plan` with only the email prints the stored plan. `pro` sets the plan; the date is optional and is stored as 00:00:00 UTC on that day. After that instant the plan counts as `free`. `free` clears the expiry. There is no payment in this phase.

`telemetry` prints anonymous diagnostics for the last 7 UTC days, or the number of days you pass (1–366): active installs per day, top feature counts, and top error codes with the command and app version. It does not print install ids, emails, or addresses. `POST /v1/telemetry` is unauthenticated and rate-limited to 20 requests per install per UTC day. Rows older than 90 days are deleted. Add an event name in `gateway/telemetry_catalog.py` and the same name in `desktop/src-tauri/src/telemetry.rs`.

## Known limits (phase A)

Email addresses of password accounts are not verified yet, so a password account can be created with someone else's email. Google sign-in with that email then gets `email_exists` (no takeover, but the real owner is blocked until support removes it).

## Tests

No live Google calls. The Google client is replaced in tests.

```text
cd gateway
.venv\Scripts\python -m pytest
```

## Environment

| Name | Meaning |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | Web client id from Cloud project `affgrowkit` |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Client secret. Never log it |
| `GATEWAY_BASE_URL` | Public origin, no trailing path. Ads redirect is `{GATEWAY_BASE_URL}/v1/google/callback`. Google sign-in redirect is `{GATEWAY_BASE_URL}/v1/auth/google/callback` |
| `WEB_APP_URL` | Web app origin, no path. Local dev: `http://127.0.0.1:5174`. CORS allows this origin with credentials, and sign-in redirects land here |
| `GATEWAY_DB_PATH` | SQLite file for accounts, hashed sessions, quota, audit |
| `SESSION_PEPPER` | HMAC key for session token hashes. At least 16 characters |
| `DAILY_QUOTA_DEFAULT` | Google operations per user per UTC day, unless admin set a per-user limit |
| `RATE_LIMIT_PER_MINUTE` | Ads commands per user per rolling minute |
| `LOGIN_LIMIT_PER_EMAIL` | Sign-in attempts per email per window |
| `LOGIN_LIMIT_PER_IP` | Sign-in attempts per IP per window. Desktop `begin` and web register use this same per-IP cap and window |
| `LOGIN_WINDOW_SECONDS` | Length of the sign-in window |

There is no developer token. Google retired developer tokens on 09/09/2026. Access belongs to the Cloud project. This service pins `google-ads` 35.2.0 and builds the client with `client_id`, `client_secret`, `refresh_token`, and `use_proto_plus` only, API version `v26`. `GoogleAdsClient.load_from_dict` accepts that dict. `developer_token` stays `None`, and the library's metadata interceptor adds the `developer-token` header only when the value is present.

Operation costs counted against the daily quota:

| Command | Operations |
|---|---|
| `list_accounts` | 1 |
| `campaign_report` | 1 |
| `keyword_metrics` | 3 |
| `create_search_campaign` | 8 + keyword count |
| `set_campaign_status` | 1 |
| `set_daily_budget` | 2 |
| `set_end_date` | 1 |

`list_accounts` is one unit even when a manager account has many children, so one click cannot empty the daily cap. Audit rows store only `user_id`, `command`, `customer_id`, `created_at`, `ok`, `error_code` (plus the row id). A task inside the process deletes audit rows older than 90 days about once a day, and also once at startup. The same task deletes desktop sign-in hand-offs that have expired.

Google sign-in (`/v1/auth/google/callback`) receives a one-time code in the query string. Do not log that URL, the ID token, or the access token. The service stores the Google `sub`, email, and display name only. A `free` plan cannot start an Ads connection or run an Ads command (`403 plan_required`). `connect/claim` and `disconnect` stay available so the user can always revoke.

`create_search_campaign` always sends campaign status `PAUSED`. The ad group, campaign criteria, keywords, and responsive search ad are `ENABLED`, so enabling the campaign later can serve. Bidding is Maximize Clicks (`target_spend`). When `max_cpc_micros` is set it becomes `cpc_bid_ceiling_micros`; otherwise there is no ceiling and no ad-group bid. Budget, campaign, criteria, ad group, keywords, and the ad go in one `GoogleAdsService.mutate` with temporary resource names, so a failure creates nothing. The quota cost is 8 plus one per keyword: two lookups, then one mutate operation each for the budget, campaign, location, language, ad group, ad, and each keyword. A body that asks for another status is rejected before any Google call. Keyword Planner zeros are returned as `null`. A campaign metric Google actually returns as 0 stays 0. Average CPC is `null` when clicks are 0 or cost is missing.

## Google Cloud (owner creates this)

In project **affgrowkit**, create an OAuth client of type **Web application**.

Authorized redirect URIs:

- `https://api.affgrowkit.com/v1/google/callback`
- `http://127.0.0.1:8787/v1/google/callback`
- `https://api.affgrowkit.com/v1/auth/google/callback`
- `http://127.0.0.1:8787/v1/auth/google/callback`

Put the client id and secret in `.env`. Do not create a developer token. The consent screen needs `https://www.googleapis.com/auth/adwords` for Ads, plus `openid`, `email`, and `profile` for sign-in. Both flows use this same OAuth client. The Cloud project's Google Ads API access level is what allows the Ads calls.

## Deploy sketch (do not apply from this repo)

This is a sketch for the VPS. It does not deploy anything.

1. Linux user `affgrowkit`, home `/opt/affgrowkit`, no login shell for other services.
2. Copy `gateway/` to `/opt/affgrowkit/gateway`. Create `.venv` there and install `requirements.txt`. Put `.env` in that directory, mode `0600`, owner `affgrowkit`. `GATEWAY_BASE_URL=https://api.affgrowkit.com`. Point `GATEWAY_DB_PATH` at `/opt/affgrowkit/gateway/gateway.db`.
3. systemd unit `affgrowkit-gateway.service`: `User=affgrowkit`, `WorkingDirectory=/opt/affgrowkit/gateway`, `ExecStart=/opt/affgrowkit/gateway/.venv/bin/uvicorn gateway.asgi:app --host 127.0.0.1 --port 8787`. One process, no `--workers`. `Restart=on-failure`.
4. nginx server `api.affgrowkit.com`: TLS certificate, `proxy_pass http://127.0.0.1:8787`, forward `Host` and `X-Forwarded-For`. Do not log request headers or bodies (they contain the session and the refresh token).

The desktop app never receives the client secret. The gateway does not write refresh tokens, Ads metrics, or ad text to the database or the log.
