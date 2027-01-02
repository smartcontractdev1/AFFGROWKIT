# Gateway API v1 (contract between the desktop app, the web app and the gateway)

Base URL: `https://api.affgrowkit.com` (dev: `http://127.0.0.1:8787`). JSON in, JSON out. All paths start with `/v1`.

Errors: HTTP status + `{"error": {"code": "<snake_case>", "message": "<human text>"}}`.
Codes used by the app: `unauthorized`, `forbidden_locked`, `quota_exceeded` (with `retry_after` seconds),
`invalid_request`, `google_auth_revoked` (refresh token no longer valid → app must reconnect),
`google_error` (with Google's error code in `detail`), `not_found`, `internal`.

## Accounts (phase A, 26/12/2026)

One account store for the web app (`app.affgrowkit.com`, Vercel) and the desktop app. Accounts are created and
managed **on the web app only**: sign in with Google, or email + password. The desktop app signs in through the
browser (desktop hand-off below) and never asks for a password.

New error codes: `plan_required` (403, the user's plan does not include this feature, `detail: {feature}`),
`reauth_required` (401, a fresh sign-in is needed before this action), `conflict` (409).

### Sessions

Two carriers of the same session kind (random token, stored hashed with `SESSION_PEPPER`, 30-day expiry):

- **Web**: HttpOnly cookie `agk_session` set by the gateway, host-only on the gateway host, `SameSite=Lax`, `Path=/`,
  `Secure` when `GATEWAY_BASE_URL` is https. The web app calls the API with `credentials: "include"`.
  CORS allows exactly `WEB_APP_URL` as origin, with credentials. Any cookie-authenticated request that is not
  GET/HEAD must carry `Origin` equal to `WEB_APP_URL`, else 403 `invalid_request`.
- **Desktop**: header `Authorization: Bearer <session_token>`, obtained only from the desktop hand-off.

Every session row records `kind` (`web` | `desktop`) and `created_at`. A bearer token is never accepted as a cookie
and vice versa.

### Web sign-in

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/v1/auth/google/start?next=<path>` | — | 302 to Google. Scopes `openid email profile` only, `prompt=select_account`, `state` + PKCE S256 bound to a short-lived HttpOnly cookie. `next` must be a relative path starting with `/` and not `//`; anything else becomes `/`. |
| GET | `/v1/auth/google/callback` | — | Exchanges the code (redirect URI `{GATEWAY_BASE_URL}/v1/auth/google/callback`), verifies the ID token (signature, `aud` = client id, `iss`, `exp`, `email_verified` true). Finds the user by Google `sub`; if none and no account has that email → creates one. If an email+password account already has that email → **no automatic linking**: 302 to `{WEB_APP_URL}/signin?error=email_exists`. Success → sets web cookie, 302 to `{WEB_APP_URL}{next}`. Denied/failed → 302 to `{WEB_APP_URL}/signin?error=google_failed`. |
| POST | `/v1/auth/web/register` | `{email, password}` (password ≥ 10 chars) | sets web cookie, `{user}`. 409 `conflict` if the email exists. |
| POST | `/v1/auth/web/login` | `{email, password}` | sets web cookie, `{user}`. Rate-limited per email and per IP. Google-only accounts → 401 `unauthorized` with the same message as a wrong password. |
| POST | `/v1/auth/logout` | — | Ends the current session (cookie or bearer). Clears the cookie. `{}` |

The Google sign-in token, ID token and Google access token are never stored or logged. The gateway stores only
the Google `sub`, email and display name. The old `/v1/auth/register` and `/v1/auth/login` (bearer) are removed.

### Account

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/v1/me` | — | `{user: {id, email, name|null, created_at, auth_methods: ["google"|"password"]}, plan: {code: "free"|"pro", expires_at|null}, entitlements: {ads: bool}, quota: {used_today, limit_today}}` |
| DELETE | `/v1/me` | `{password}` for password accounts; `{confirm_email}` for Google-only accounts | Web session only (desktop → 403 `invalid_request`). Google-only: the session must be ≤ 15 minutes old, else 401 `reauth_required` (web re-runs Google sign-in with `next=/account`). Deletes user, sessions, hand-offs, quota and audit rows. `{}` |
| GET | `/v1/me/sessions` | — | `{sessions: [{id, kind, created_at, current: bool}]}` |
| DELETE | `/v1/me/sessions/{id}` | — | Signs that session out (e.g. a lost PC). `{}` |

### Desktop hand-off (sign in through the browser)

1. Desktop: `POST /v1/auth/desktop/begin` (no auth, rate-limited per IP) →
   `{handle, poll_secret, user_code: "ABCD-2345", login_url: "{WEB_APP_URL}/desktop?handle=<handle>", expires_in: 600, interval: 2}`.
   The app shows `user_code` and opens `login_url` in the default browser.
2. Web `/desktop` page (signs in first if needed): `GET /v1/auth/desktop/info?handle=` (web session) →
   `{user_code, expires_in}`. The page shows the code and asks "Does this code match your AffGrowKit app?".
3. Web: `POST /v1/auth/desktop/approve {handle}` or `POST /v1/auth/desktop/deny {handle}` (web session) → `{}`.
4. Desktop polls `POST /v1/auth/desktop/claim {handle, poll_secret}` every `interval` seconds →
   `{status: "pending"}` | `{status: "done", session_token, user}` (the desktop session is created at this moment
   and returned once) | `{status: "denied"}` | `{status: "expired"}`.

Stored in SQLite: handle, hash of `poll_secret`, `user_code`, approving user id, status, expiry. No session token is
stored before claim. Wrong `poll_secret` → `{status: "expired"}`-shaped 404 `not_found`. Hand-offs are single use and
purged after expiry.

### Plans and entitlements

- Column `plan` (`free` default, `pro`) and `plan_expires_at` (nullable, UTC). A `pro` plan past `plan_expires_at`
  counts as `free`.
- Entitlements are computed in one module from the plan. Phase A table was `free` → `{ads: false}`, `pro` → `{ads: true}`. Early access (02/01/2027): `free` → `{ads: true}` too (`FREE_FEATURES`); the 403 gate stays for later.
- `ads: false` → `POST /v1/google/connect/begin` and every `POST /v1/ads/<command>` return 403 `plan_required`
  `{feature: "ads"}`. `connect/claim` and `disconnect` stay allowed (so a user can always revoke).
- Admin CLI: `plan <email>` prints plan; `plan <email> pro [YYYY-MM-DD]`; `plan <email> free`.
- No payment in phase A: the owner sets plans by hand.

## Google connection (OAuth hand-off)

1. `POST /v1/google/connect/begin` (auth) → `{auth_url, handle, expires_in: 300}`.
   `auth_url` = Google consent with scope `https://www.googleapis.com/auth/adwords`, `access_type=offline`,
   `prompt=consent`, `state` bound to `handle` (random, single use), PKCE S256.
2. App opens `auth_url` in the default browser.
3. Google redirects to `GET /v1/google/callback?code=…&state=…` → gateway exchanges the code with the client secret,
   keeps `{refresh_token, google_email}` **in process memory only**, keyed by `handle`, ≤ 300 s, then shows a simple
   page "Connected — return to AffGrowKit".
4. App polls `POST /v1/google/connect/claim` `{handle}` (auth, same user) every 2 s →
   `{status: "pending"}` or `{status: "done", refresh_token, google_email}` (returned once, then erased) or
   `{status: "denied" | "expired"}`.
5. `POST /v1/google/disconnect` `{refresh_token}` → gateway calls Google's revoke endpoint → `{}`.

## Ads commands

`POST /v1/ads/<command>` (auth). Header `X-Google-Refresh-Token: <token>`. Body always includes
`customer_id` (digits only) except `list_accounts`; optional `login_customer_id` for accounts under a manager.
Each command counts its Google operations toward the user's daily quota.

| Command | Body (besides customer ids) | Returns |
|---|---|---|
| `list_accounts` | — | `{accounts: [{customer_id, name, currency, time_zone, is_manager, parent_manager_id|null}]}` (manager children included) |
| `campaign_report` | `{days: 30}` (1–90) | `{currency, campaigns: [{campaign_id, name, status, channel, daily_budget_micros, end_date|null, cost_micros, clicks, impressions, avg_cpc_micros|null, daily: [{date, cost_micros, clicks, impressions}]}]}` |
| `keyword_metrics` | `{keywords: [≤ 20], country_code: "US", language: "en"}` | `{keywords: [{text, avg_monthly_searches|null, low_bid_micros|null, high_bid_micros|null, competition|null}]}` |
| `create_search_campaign` | `{name, daily_budget_micros, country_code, language, keywords: [{text, match: "EXACT"|"PHRASE"}], ad: {final_url, headlines: [3–15], descriptions: [2–4]}, max_cpc_micros|null, end_date}` | `{campaign_id, ad_group_id, status: "PAUSED"}` — always PAUSED, rejects any other status |
| `set_campaign_status` | `{campaign_id, status: "ENABLED"|"PAUSED"}` | `{campaign_id, status}` |
| `set_daily_budget` | `{campaign_id, daily_budget_micros}` | `{campaign_id, daily_budget_micros}` |
| `set_end_date` | `{campaign_id, end_date: "YYYY-MM-DD"}` | `{campaign_id, end_date}` |

Numbers Google does not return stay `null` (never 0). Money is always micros of the account currency.

## Anonymous diagnostics

`POST /v1/telemetry` does not require a session. A bearer token is ignored and is not stored.
The gateway does not read the client address into this table. Body, at most 16 KB, with exactly these fields:

```json
{"install_id":"<uuid v4>","app_version":"0.1.1","os":"windows","day":"2026-12-24","events":[{"name":"app_open","count":1}],"errors":[{"code":"offline","command":"sync","count":1}]}
```

`os` is `windows` or `macos`. `name` is one of: `app_open`, `sign_in`, `ads_connect`, `campaign_sync`, `keyword_lookup`, `campaign_create`, `campaign_status`, `budget_change`, `commission_import`, `export`, `language_vi`, `language_en`, `update_install`. `code` matches `^[a-z_]{1,40}$`. `command` is a desktop or Ads command name, or `ui`, or `panic`. `count` is an integer from 1 to 10000. Each list has at most 50 items. Any other field is `400 invalid_request`.

Rows accumulate in `telemetry_daily` by install, day, kind, name, code, command, version, and OS. There is no user id, email, IP, customer id, or error text. More than 20 posts for one install on one UTC day returns `429 quota_exceeded`. Rows older than 90 days are deleted when a report is stored and during the daily cleanup. Success is `204` with an empty body.

`python -m gateway.admin telemetry [days]` prints active installs per day, the top events, and the top errors (`code`, `command`, version). `days` defaults to 7.

## Limits and audit

- Per-user daily operation quota (default 1500, configurable) and per-minute rate limit; admin CLI can lock / unlock
  a user (`forbidden_locked`).
- Audit row per command: `user_id, command, customer_id, created_at, ok, error_code`. Nothing else.
  Rows older than 90 days are purged daily.
