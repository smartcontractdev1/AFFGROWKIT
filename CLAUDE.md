# AffGrowKit — rules for every agent

AffGrowKit is a paid Windows desktop app for affiliate marketers. v1 serves **solo users** only.
Product owner: the user (Vietnamese, answer in Vietnamese). Tech lead: Claude, in the AFFILIATE GLOBAL repo.
This repo is separate from the owner's personal system (AFFILIATE GLOBAL, `D:/Vibe coding/AFFILIATE GLOBAL`):
you may READ that repo to copy code, never edit it, never import from it.

## Architecture (decided 24–25/12/2026)

| Part | Folder | Tech | Runs on |
|---|---|---|---|
| Public site | `website/` | Static HTML/CSS/JS, no build step | Vercel (`affgrowkit.com`) |
| Gateway | `gateway/` | Python 3.12, FastAPI, SQLite (SQLAlchemy) | Owner's VPS, own Linux user + own DB (`api.affgrowkit.com`) |
| Desktop app | `desktop/` | Tauri 2 (Rust) + React + TypeScript, SQLite on the user's machine | User's Windows PC |
| Web app | `webapp/` | Vite + React + TypeScript, static build | Vercel (`app.affgrowkit.com`) — accounts, plans, desktop sign-in approval; catalog later (phase B) |

- **All Google Ads calls go through the gateway.** The desktop app never talks to Google Ads directly and never
  contains the OAuth client secret.
- **The gateway never stores Google tokens or Google Ads data.** The refresh token lives on the user's PC
  (Windows Credential Manager) and is sent with each request; the gateway uses it for that request only.
  The only exception: the OAuth hand-off keeps a fresh token in process memory for ≤ 5 minutes until the app claims it.
- **User's private data (projects, campaigns, metrics, commissions) lives only in the desktop SQLite DB.**
- Contract between app and gateway: `docs/gateway-api.md`. Change it only with the tech lead.
- Python libraries of the owner (schemacrawl, brandkw, admockup) are NOT used in v1. From v2 they run as Tauri
  sidecar processes or on the gateway; never rewrite them in Rust.

## Promises already published in `website/privacy.html` — code must keep them

- Scopes requested: `https://www.googleapis.com/auth/adwords` only when the user connects Google Ads (desktop).
  Web sign-in with Google requests only `openid email profile`; the gateway keeps only Google `sub`, email and name.
  The two consents are never combined.
- Token stored on the user's PC, encrypted by Windows (Credential Manager / DPAPI).
- Gateway logs only: user id, command name, Google Ads customer id, time, success/error. No metrics, no ad text,
  no tokens. Logs deleted after **90 days**.
- Account deletion completes within **30 days**. App has Export and Delete.
- New campaigns are **always created PAUSED**. No Google data used for ads, sale, or AI training.
- Missing data is shown as `-`, never as `0`.

## MVP v1 features

1. App account, created on the web app (Google sign-in or email + password). Desktop signs in through the browser.
   Plan `free` / `pro` set by the owner. Early access (02/01/2027): Ads open to every plan
   (`gateway/gateway/entitlements.py` `FREE_FEATURES`); tighten later by removing a feature there.
2. Connect Google Ads (browser consent) → pick account (incl. manager/MCC child) → Disconnect (revokes).
3. Campaign list with last-30-day cost, clicks, impressions, avg CPC; sync on open and on click.
4. Keyword CPC lookup (Keyword Planner: volume, low/high bid) for a country.
5. Create a Search campaign from a project: daily budget, keywords, 1 responsive search ad, country — PAUSED.
6. Enable / pause campaign, change daily budget.
7. Safety brake: campaign end date = today + N days, extended on every sync (so a forgotten app stops spend).
8. Projects (affiliate programs) stored locally, linked to campaigns.
9. Commissions: manual entry or CSV import.
10. Profit/loss per campaign (commission − cost), `-` when commission is missing.
11. Export all local data; delete account.

Not in v1: spy ads, campaign doctor, commission scraping plugin, AI, shared project catalog (phase B), teams, automatic billing (phase C), Meta.

## Working rules

- Never commit secrets. `.env` files are git-ignored; ship a `.env.example` with names only.
- Never print or log tokens, passwords, client secrets, or `.env` values.
- One branch per task, commit with `Co-Authored-By` trailer as instructed by your harness. Do NOT push, merge or deploy:
  the tech lead does that.
- Each folder has its own README with how to run and test. Keep it current in the same commit.
- Report (Vietnamese, short): branch + commit, files changed, commands run + results, what is NOT verified.
