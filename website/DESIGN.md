# AffGrowKit design system

Approved direction: a warm, light workspace with deep navy text, emerald actions, and a detailed product preview. The task brief is the implementation specification, approved by the coordinator on December 25, 2026.

## Implementation plan

- [x] Define shared colours, type, spacing, radii and shadows in `assets/tokens.css`.
- [x] Rebuild `index.html` with semantic sections, original inline SVG artwork and an illustrative campaign table. Use native details/summary for FAQ; no JavaScript required.
- [x] Replace `style.css` with responsive components shared by all pages; preserve privacy and terms text exactly.
- [x] Update `README.md`, serve locally, check desktop/mobile layouts and console/network, and compare legal text to main.

## Palette

All design values live in `assets/tokens.css`. Navy ink and slate secondary text sit on white or warm ivory. Emerald is the primary action and profit colour; red denotes loss. Soft green and red backgrounds reinforce status without relying only on colour. Status always includes a word or signed amount.

Core palette: ink `#172c36`, secondary text `#52646b`, ivory `#fafbf7`, white `#ffffff`, emerald/profit `#12644c`, loss `#b33638`, deep green panel `#142f29`. Text combinations were checked against their surfaces; the minimum across 31 tested pairs is 4.93:1.

## Typography and layout

Use the operating system sans-serif stack (Segoe UI on Windows); monospace is reserved for identifiers and the OAuth scope. Headings are compact and slightly tightened. Body copy uses a relaxed line height. The site has a centred 1200px container, generous section spacing, and a readable 760px legal column. At narrow widths, content stacks and the preview table scrolls inside its own labelled region.

## Components

- **Button:** emerald fill, white text, medium radius, 44px minimum height; outline variant for secondary navigation. Underlined text links remain distinct.
- **Card:** white surface, subtle border, 16px radius; small icon tile and concise title. Avoid nesting many elevated surfaces.
- **Badge:** pill shape with explicit labels such as Paused or Example data; restrained green/amber treatment.
- **Table:** aligned numeric columns with tabular figures, clear column headers, generous rows; missing values are `-`. Gains and losses use both signs and semantic colours.
- **Navigation:** wordmark and original ascending-bar SVG mark; text anchors with a visible keyboard focus ring. Mobile navigation wraps without a hidden menu.
- **Legal pages:** same navigation, background, tokens and footer; original content in an uninterrupted reading column.

## Accessibility and assets

No external fonts, images, scripts, trackers or third-party requests. All artwork is authored as inline SVG or HTML/CSS. Decorative SVG is hidden from assistive technology. Native FAQ controls remain keyboard accessible. Focus rings, skip links, reduced motion, contrast and 360px layouts are part of the system. Do not turn the illustrative app preview into misleading interactive controls.
