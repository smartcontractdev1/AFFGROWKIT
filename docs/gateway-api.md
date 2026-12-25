# Gateway API v1 (contract between desktop app and gateway)

Base URL: `https://api.affgrowkit.com` (dev: `http://127.0.0.1:8787`). JSON in, JSON out. All paths start with `/v1`.

Errors: HTTP status + `{"error": {"code": "<snake_case>", "message": "<human text>"}}`.
Codes used by the app: `unauthorized`, `forbidden_locked`, `quota_exceeded` (with `retry_after` seconds),
`invalid_request`, `google_auth_revoked` (refresh token no longer valid → app must reconnect),
`google_error` (with Google's error code in `detail`), `not_found`, `internal`.

## Auth (app account)

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/v1/auth/register` | `{email, password}` (password ≥ 10 chars) | `{session_token, user: {id, email}}` |
| POST | `/v1/auth/login` | `{email, password}` | same |
| POST | `/v1/auth/logout` | — | `{}` |
| GET | `/v1/me` | — | `{user: {id, email, created_at}, quota: {used_today, limit_today}}` |
| DELETE | `/v1/me` | `{password}` | `{}` — deletes user + their gateway logs |

Session: header `Authorization: Bearer <session_token>`. Tokens are random, stored hashed, expire after 30 days.
Passwords hashed with argon2. Login is rate-limited per email and per IP.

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

## Limits and audit

- Per-user daily operation quota (default 1500, configurable) and per-minute rate limit; admin CLI can lock / unlock
  a user (`forbidden_locked`).
- Audit row per command: `user_id, command, customer_id, created_at, ok, error_code`. Nothing else.
  Rows older than 90 days are purged daily.
