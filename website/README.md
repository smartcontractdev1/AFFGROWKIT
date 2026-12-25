# website

Static site for affgrowkit.com: `index.html`, `privacy.html`, `terms.html`, `style.css`. No build step.

Vercel: import this repo, Root Directory = `website`, Framework Preset = Other. `vercel.json` turns on clean URLs (`/privacy`, `/terms`).

Google reads these pages for brand and scope verification. Keep them in sync with the app:
- the app name shown on the consent screen = "AffGrowKit";
- the features and the Google data described here = exactly what the app does and what the demo video shows;
- the Limited Use sentence in `privacy.html` must stay word for word.
