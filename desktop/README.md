# AffGrowKit desktop v1

Windows app: Tauri 2 + React + TypeScript + Vite, with a Rust service layer and local SQLite. Product identifier: `com.affgrowkit.desktop`. UI tokens are copied from `website/assets/tokens.css`.

## Setup and development

Requirements: Node 22.20+, Rust 1.85, Microsoft Visual Studio Build Tools with **Desktop development with C++**, Windows 10/11 SDK and WebView2. The committed Cargo/npm lockfiles pin versions compatible with the installed toolchain; do not remove them to update dependencies implicitly.

From `desktop/` in PowerShell:

```powershell
npm ci
# For a regular PowerShell without MSVC INCLUDE/LIB configured:
. ./scripts/msvc.ps1
$env:AFFGROWKIT_GATEWAY = 'mock'
npm run tauri dev
```

The Tauri host is required. Opening the Vite URL in an ordinary browser cannot access the Rust commands. The dev server listens only on loopback port 1420 and ignores Cargo build output.

For the real gateway, remove the mock variable before launch:

```powershell
Remove-Item Env:AFFGROWKIT_GATEWAY -ErrorAction SilentlyContinue
npm run tauri dev
```

Default gateway: `https://api.affgrowkit.com`. Change it in Settings or the sign-in screen's advanced connection section. HTTPS origins are required, except loopback HTTP for development (`http://127.0.0.1:8787`). Changing origin clears the active session before contacting another gateway.

## Mock mode

`AFFGROWKIT_GATEWAY=mock` selects a Rust mock implementing the same trait as the HTTP gateway; there is no frontend fake API. A permanent **MOCK GATEWAY** banner identifies example data. Use any valid test email and a fake password of at least 10 characters. Mock/live credentials and databases are separately scoped.

- Browser sign-in opens a blank browser tab, shows `ABCD-2345` and auto-approves after about two seconds. No email/password is collected by the desktop. Google Ads Connect also opens a blank tab; its separate polling returns pending, then done. No Google account or HTTP service is involved.
- `AFFGROWKIT_MOCK_PLAN=free|pro` selects the mock account plan (default `pro`). Free locks Ads screens and commands, while local projects, export and commissions against previously cached campaigns remain usable. Change the env value and restart to switch mock plans. **Refresh plan** updates live entitlement changes without a restart.
- Account picker includes an MCC, its USD client, and an independent EUR account. Select the client rather than the manager.
- First sync seeds example projects and two commissions. The third campaign is PAUSED with zero cost, clicks and impressions; average CPC is unavailable because there are no clicks, and its commission is missing. New campaign creation returns PAUSED and sets a safety end date.
- The top scenario selector supports normal, offline, quota exceeded (60 seconds), revoked Google access, OAuth denied/expired, Google errors and a locked app account. Return to normal before continuing. Revocation removes the stored Google credential, so reconnect after resetting the scenario. Restart resets error scenarios; local projects/commissions/campaign settings remain available.
- Mock campaigns are rehydrated from the local workspace on restart, including creations, status, budget and end date. Example metrics are regenerated deterministically. This is a development simulator, not an authentication service.

## Features and data rules

Browser sign-in → approve matching code on `app.affgrowkit.com` → desktop claim → (Pro) separate Google Ads connection → manager/client picker → campaigns. The desktop begins a hand-off, opens the validated login URL with Tauri opener, and polls at the gateway's interval, with Cancel/Retry and denied/expired messages. Accounts are created and managed on the web. `/v1/me` loads plan, entitlement and quota; Settings and locked screens can refresh them. `plan_required` from the gateway locks Ads tools with an upgrade link. Local features remain available on Free; commissions still require a previously selected account and cached campaigns because entries belong to a campaign/currency in v1.

For Pro, the dashboard syncs on open/sign-in and with **Sync now**. Reports support 7/30/90 days. Detail includes cost/clicks chart and accessible daily table, explicit Enable confirmation, Pause, budget, project link and brake toggle. Keyword lookup supports at most 20 terms per request, a country and language. Campaign creation supports EXACT/PHRASE keywords and one RSA with live 3–15 headline / 2–4 description counts and server-side validation.

Projects and notes are local. Commissions support manual entries (including recorded zero and negative refunds), CSV file/paste, column mapping, a 50-row preview and explicit import confirmation. Imports are transactional and additive; duplicates are not silently removed. CSV headers are required; dates are YYYY-MM-DD; decimals have at most 6 places, no currency symbols/thousands separators; maximum 5 MB / 10,000 rows per import. All commissions use the selected account currency, with no conversion in v1.

Money is stored as integer micros. A missing commission or missing Google cost produces null per-campaign profit, displayed as `-`; a recorded zero is a real value. Profit is commission minus cost for the report's date range. All three dashboard cards sum only known values and state the number of campaigns covered. Profit coverage includes only campaigns with both cost and commission. A total is `-` only when none of the campaigns has that value; per-row unknowns remain `-`. Cached reports retain their actual period and last-sync label when offline.

Brake days default to 3 (1–90). Only braked ENABLED campaigns renew on a successful sync, using the account's time zone, and only when the new date would move later. Enabling a braked paused campaign renews its end date before enabling. New app-created campaigns always start braked and PAUSED. Turning a brake off stops renewals and does not remove an existing end date. API status/budget operations are explicit; disconnect/delete do not pause campaigns automatically.

Settings includes the plan/expiry, brake defaults, gateway, Google revocation, local export, account management on the web and a separate **Remove local data from this PC** action, confirmed by typing DELETE. Account deletion and upgrades open `https://app.affgrowkit.com/account` for production gateways, or `http://127.0.0.1:5174/account` for loopback gateways. The local removal action needs no live gateway and removes only current-workspace database/WAL/SHM files and credentials; it keeps the web account and other workspaces. Export chooses a Windows folder and writes both JSON and a CSV ZIP (also containing JSON), without credentials. Spreadsheet formula prefixes in text cells are escaped. Local data can still be exported from the sign-in screen if a server session has expired. Disconnect before deletion if Google access should also be revoked; existing Google Ads campaigns retain their own status, budgets and end dates.

## Security and storage

- Every gateway request runs in Rust/reqwest on worker threads. Webview code receives only allowlisted public DTOs, never the session or Google refresh token. OAuth handles, desktop handles and polling secrets remain in Rust; only the matching code, lifetime and interval cross IPC. Browser hand-off URLs are checked against the expected web origin, `/desktop` path and exact handle before opening.
- Session and refresh tokens use `keyring` with Windows Credential Manager. A credential-store failure is an error, with no file/SQLite/localStorage fallback. The desktop has no password auth/delete command or password fields. Rust does not log requests, tokens or data; gateway error bodies are replaced with fixed safe messages and codes.
- HTTP redirects are disabled, response sizes/timeouts are bounded, and the browser consent URL is restricted to Google's HTTPS account host and the exact `adwords` scope. No OAuth client secret is shipped.
- The webview CSP allows local assets/IPC, with loopback Vite/WebSocket access only in development. No external fonts, scripts, HTTP or filesystem plugins. Tauri opener 2.5.3 is pinned for Rust 1.85; it is called only from Rust with validated URLs, with no new webview opener permissions. CSV reading is limited to files the user selects; export uses a native folder picker.
- App data is under `%APPDATA%/com.affgrowkit.desktop/`. `config.json` contains the gateway, last user identity and its gateway/mode scope hash only. Each gateway/mode/user has a separate `workspace-<hash>-<hash>.sqlite3` database (and SQLite WAL/SHM files). It contains seven tables: projects, campaigns, campaign_daily_metrics, commissions, google_selection, settings, sync_runs. Versioned migrations live in `src-tauri/migrations/`; a newer unknown schema is rejected.
- Account deletion is web-only. Removing local data does not call DELETE `/v1/me`, and does not delete other user/gateway workspaces.

The fixed contract is `../docs/gateway-api.md`; it was not changed. No contract conflicts were found. [Tauri command reference](https://v2.tauri.app/develop/calling-rust/) describes the IPC pattern used here.

## Tests and build

From `desktop/`:

```powershell
npm test
npm run build
npm audit
Push-Location src-tauri
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
cargo fmt --check
Pop-Location
npm run tauri build
```

Run `. ./scripts/msvc.ps1` first if the shell lacks the compiler environment. Run Cargo from `src-tauri/` so its Rust-version resolver configuration is applied. `cargo test` covers migrations, workspace/account isolation, missing vs zero profit, monotonic brakes, CSV parsing and atomic import, paused creation/restoration, OAuth IPC secrecy/denial/expiry, desktop hand-off cancellation/denial/expiry/URL binding/secrecy, Free command guards, account DTO allowlisting, export escaping/no credentials, offline/quota/revocation/local removal, and loopback HTTP header/error handling. Vitest also covers browser sign-in polling/cancel/expiry and Free navigation retaining local tools.

NSIS output: `src-tauri/target/release/bundle/nsis/AffGrowKit_0.1.0_x64-setup.exe`. The standalone app is `src-tauri/target/release/affgrowkit.exe`. Both are build output and git-ignored. The installer is not code-signed; installing/uninstalling it and exercising the real gateway/Google consent/Google Ads remain release checks. No installer is deployed or installed by this task.

Native mock walkthrough evidence (outside Git) is recorded in the task report, including sign-in, Google connection/MCC accounts, campaigns/detail, projects, keywords, CSV preview, all campaign-wizard stages, PAUSED result, settings/export and offline cache. Screenshots use fake local data only.
