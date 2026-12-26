# AffGrowKit account web app — Phase A

Static Vite + React + TypeScript app for `app.affgrowkit.com`. Account identity, plans and sessions come from the gateway; this app does not hold desktop workspace data. The fixed API contract is `../docs/gateway-api.md`, Accounts phase A. The visual tokens and original bar mark are shared with the public website and desktop app. There are no external fonts, scripts, trackers or analytics.

## Run and test

Requires Node 22.20+. From `webapp/` in PowerShell:

```powershell
npm ci
# Live local gateway (default in development): http://127.0.0.1:8787
npm run dev
# Or preview without a gateway:
$env:VITE_API_BASE = 'mock'
npm run dev
```

Vite binds only to `127.0.0.1:5174`. `VITE_API_BASE` is a public build-time API origin, never a secret; use `.env.example` as the variable-name template. Unset it to use the development default. Production defaults to `https://api.affgrowkit.com`.

```powershell
npm test
# Remove any local mock env file / unset the mock variable before release:
$env:VITE_API_BASE = 'https://api.affgrowkit.com'
npm run build
```

Vitest covers credentialed API requests, JSON headers on bodyless mutations, structured/sanitized errors, and route guards preserving the desktop return URL while rejecting external return paths. `dist/` is static output. Do not deploy a mock build.

## Routes and behavior

- `/signin` supports Google browser navigation and email/password. Google failures and password-account conflicts have explicit messages; identities are never linked automatically by this client.
- `/register` requires an email, a password of at least 10 characters and acceptance of Terms/Privacy.
- `/` shows the plan/expiry, the desktop download placeholder, Pro tools and the future project catalog teaser.
- `/account` shows identity, sign-in methods, plan, quota and web/desktop sessions. Revoking the current session signs the browser out. Deletion requires a password or the Google-only account's email; `reauth_required` navigates through Google sign-in with `next=/account`.
- `/desktop?handle=...` first signs the user in, preserving the whole return path, then displays the code for an explicit Approve/Deny choice. Expired requests cannot be approved. Approval instructs the user to return to the app.
- Upgrade opens a native, keyboard-accessible dialog with the beta support email. There is no payment flow.

All requests use `credentials: "include"` and `Content-Type: application/json`, including logout and session DELETE with no body. The browser supplies Origin; the gateway must allow exactly the web app origin with credentials. Live session cookies remain HttpOnly on the gateway; the frontend never reads or stores them. Account mutations are never sent automatically on page load. Errors shown to users use fixed text, without reflecting gateway bodies.

## Mock preview

The permanent **MOCK API** banner identifies all example pages. Continue with Google creates a fake Google-only identity; email forms create a fake password identity. Fake identity data is sessionStorage-only in this mode. No live authentication token is generated or stored. Example sessions reset on reload. The mock plan is Free. Visit `/desktop?handle=example` for the matching-code page or `/desktop?handle=expired` for expiry. Mock approval/denial updates only the page; it does not connect to the Rust mock desktop, which independently auto-approves its hand-off after about two seconds.

## Hosting and release checks

The tech lead deploys on Vercel: Root Directory `webapp`, Vite preset, build `npm run build`, output `dist`, `VITE_API_BASE=https://api.affgrowkit.com`. `vercel.json` rewrites SPA routes to `index.html` and restricts scripts/fonts to this host and API connections to `api.affgrowkit.com`. A different production gateway requires updating that CSP allowlist. The public download URL intentionally remains `https://affgrowkit.com/#download` for the tech lead to replace later.

Before release, run with the real Phase A gateway and verify CORS/cookie/Origin behavior, password register/login, Google callback/errors, desktop code matching and single-use approval, session revocation, Free/Pro expiry, quota and deletion/Google reauthentication. Local mock screenshots do not verify those integrations. Validate Vercel deep-link rewrites and security headers after deployment; this task does not deploy.
