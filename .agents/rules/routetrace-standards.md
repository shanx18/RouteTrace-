---
description: Permanent design, layout, and testing standards for RouteTrace
---

# RouteTrace Project Standards

1. **Theme Backgrounds (Strict)**
   - **Dark Mode** background (`html`, `body`, `#root`, main layout wrappers, panels, and Three.js WebGL canvas) MUST always be pure `#000000`. Avoid washed-out slate fog or bright white bleed behind graphs/banners.
   - **Light Mode** background (`html`, `body`, `#root`, main layout wrappers, panels, and Three.js WebGL canvas) MUST always be pure `#ffffff`. Keep strong WCAG contrast on labels, badges, timestamps (`0.01ms`), and semantic banners.
   - Keep Liquid Glass specular highlights subtle and confined to toolbars, pills, and floating chrome.

2. **Mobile & Responsive Layout**
   - Every layout and view (`Trace & Hops`, `Diagnostics`, `Translator`, `HopGraph`, `Editor / Inspector`) MUST pass `390px` (`390×844`) mobile viewport checks with zero horizontal overflow and zero clipping of self-loop arrows, badges, or nav controls.
   - On desktop (`>= 1024px`), keep the left code editor at ~38–40% width with `white-space: pre` horizontal scrolling and a single-line footer legend (`whitespace-nowrap`).

3. **Testing Requirement**
   - Every routing engine change (parser, matcher, analyzer, translator, or `#share=` serialization) MUST include Vitest unit tests covering the fix and edge cases.
   - Always verify `npm test` and `npm run build` pass before finishing.
