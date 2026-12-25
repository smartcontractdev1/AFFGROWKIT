# AffGrowKit

Desktop workspace for affiliate marketers: connect Google Ads, manage projects and campaigns, see real profit per campaign.

| Folder | What | Runs on |
|---|---|---|
| `website/` | Public site: home, privacy policy, terms (affgrowkit.com) | Vercel |
| `gateway/` | Google OAuth callback + whitelisted Google Ads commands (api.affgrowkit.com). Holds the OAuth client secret, never stores user tokens or Ads data | VPS |
| `desktop/` | Windows app, local SQLite with the user's private data | User's machine |

MVP v1 plan: `AFFILIATE GLOBAL/docs/superpowers/plans/2026-12-24-saas-mvp-v1-google-connect.md` (to be moved here).

Rules:
- Never commit secrets (`.env`, client secrets, tokens). See `.gitignore`.
- Code reused from the personal system is copied in, never imported across repos.
