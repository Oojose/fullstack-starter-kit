# Design system and brand

## Tokens (`tailwind.config.ts`)
| Token | Value | Use |
|---|---|---|
| `primary` | #C8102E (hover #A30D25, subtle #FDECEF) | The single accent: primary actions, links, selected states. White on primary is 5.9:1 |
| `ink` | #0A0A0A | Headings, strong text |
| `body` | #3F3F46 | Body text |
| `canvas` / `surface` | #FAFAFA / #FFFFFF | Page and card backgrounds |
| `border` | #E4E4E7 | Lines |
| `success` / `warning` / `danger` | #15803D / #B45309 / #8F1D1D | Status only, always with text or an icon (never colour alone). `danger` is a dark red kept distinct from the brand red |
Money and counts use tabular numerals so columns line up. Focus rings are red and 2 px; touch targets are at least 40 px.

The design was adapted from the supplied logo's black-and-white identity, with red as the one accent. Layout and component structure from the earlier build were kept.

## Logo set (`public/brand`, `public/icons`)
An original hexagon mark with a T cut-out and a red tab, created for this build (it is not a copy of the supplied logo's lettering). `symbol.svg` (light backgrounds), `symbol-dark.svg` (dark backgrounds), `wordmark.svg` / `wordmark-light.svg`, `app-icon.svg` (user app), `app-icon-admin.svg` (back office, red field), `favicon.svg`, PNG icons at 192 and 512 including a maskable version. If you want your supplied mark used instead, replace these files; nothing else depends on the artwork.

## PWA
`manifest.webmanifest` and `manifest-admin.webmanifest`; `sw.js` caches only `/assets`, `/icons`, `/brand`, the favicon and `offline.html`. It never touches API calls, Supabase, uploads or any cross-origin or non-GET request, so no confidential data is stored. Navigation falls back to `offline.html` when offline. Caches are cleared on sign-out. Push notifications are not implemented.
