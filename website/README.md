# website

Static site for affgrowkit.com. Plain HTML/CSS, no JavaScript, dependencies or build step.

## Files and design

- `index.html`: product story, illustrative desktop preview, features, Google Ads connection, privacy and native FAQ controls.
- `privacy.html`, `terms.html`: legal content. Privacy was updated on December 26, 2026 for Phase A web account/plan management, Google identity scopes separate from Ads, necessary cookies, sessions and web account deletion. Terms remain unchanged.
- `assets/tokens.css`: shared palette, profit/loss colours, system font stacks, type and spacing scales, radii and shadows.
- `style.css`: responsive components used by all three pages.
- `assets/favicon.svg`: original brand mark. All other visuals are inline SVG or HTML/CSS; no external assets or fonts.
- `DESIGN.md`: visual system for reuse in the desktop app.

## Run locally

From the repository root, with Python 3:

```powershell
python -m http.server 4173 --bind 127.0.0.1 --directory website
```

Open `http://127.0.0.1:4173/`, `/privacy.html` and `/terms.html`. Python's basic server does not implement Vercel's clean URL routing; use the `.html` paths locally. Stop with Ctrl+C.

## Check changes

1. Inspect all three pages at 1440px, 390px and 360px widths. The page must not overflow horizontally; the example table has its own keyboard-focusable scrolling region.
2. Tab through links and FAQ summaries, check visible focus, and use Enter/Space to expand an answer. Check that CTA links use `mailto:support@affgrowkit.com`.
3. Start a browser network/console capture and reload all three pages. Every subresource must be same-origin, with no console errors. External policy/permissions links are ordinary links, never prefetched or embedded.
4. Check text contrast against the tokens (all text combinations must be at least 4.5:1), and emulate `prefers-reduced-motion: reduce` to confirm smooth scrolling is disabled.
5. Before changing legal files, compare to the approved baseline: `git diff main -- website/privacy.html website/terms.html`. For this redesign, only a favicon link and a navigation accessibility label were added; the entire main HTML is identical.
6. Keep screenshots outside the repository. The app preview is illustrative example data, not a working app or a promise of results.

Verified on December 25, 2026 in Orca's Chromium browser: all page/assets returned HTTP 200; 360px pages had no horizontal overflow; the table alone scrolls; FAQ worked with Enter; console was empty and captured requests were all local. A standard-library audit compared legal text and main HTML with `main` (identical), checked external subresources, and checked 31 text colour pairs (minimum 4.93:1). Desktop/mobile screenshots were inspected. Production routing and other browser engines remain release checks.

## Hosting

Vercel: import this repo, Root Directory = `website`, Framework Preset = Other. `vercel.json` turns on clean URLs (`/privacy`, `/terms`).

Google reads these pages for brand and scope verification. Keep them in sync with the app:
- the app name shown on the consent screen = "AffGrowKit";
- the features and the Google data described here = exactly what the app does and what the demo video shows;
- the Limited Use sentence in `privacy.html` must stay word for word.
