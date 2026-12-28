# RouteTrace — `DESIGN.md`

Design system inspired by the calm, crisp, high-trust SaaS aesthetic of [clienter.co.in](https://clienter.co.in/), adapted specifically for **RouteTrace** (multi-platform redirect & rewrite debugger for Netlify/Cloudflare, Vercel, Next.js, and Nginx).

---

## 1. Visual Philosophy & Mood
- **Calm, editorial precision:** Replace heavy glass blur, glowing gradients, and washed-out gray fog with flat, razor-sharp surfaces, hairline 1px borders, generous whitespace, and clear visual hierarchy.
- **High-contrast clarity:** Pure `#FFFFFF` canvas in Light Mode and pure `#000000` canvas in Dark Mode so code, URLs, redirect chains, and diagnostic warnings read effortlessly.
- **Trustworthy developer tool:** No clutter, no auto-filled noise, zero distractions—every badge, tab, and card has one clear job.

---

## 2. Color System

### Light Mode (Default — Pure White)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#FFFFFF` | Full page background (`html`, `body`, `#root`), editor & inspector base |
| `--bg-subtle` | `#F9FAFB` | Toolbars, table/waterfall headers, empty-state boxes, inactive pill tracks |
| `--bg-elevated` | `#FFFFFF` | Cards, popovers, dropdowns, active segmented pills |
| `--border-hairline` | `#E5E7EB` | Primary 1px dividers, pane separators, card outlines |
| `--border-strong` | `#D1D5DB` | Input focus borders, secondary button outlines |
| `--text-primary` | `#09090B` | Headings, active tabs, URLs, primary UI labels |
| `--text-secondary` | `#52525B` | Descriptions, metadata, inactive tabs, rule counters |
| `--text-muted` | `#71717A` | Placeholders, line numbers, timestamps |

### Dark Mode (Pure Black)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#000000` | Full page background (`html`, `body`, `#root`), editor & inspector base |
| `--bg-subtle` | `#0A0A0B` | Toolbars, waterfall cards, empty-state boxes, inactive pill tracks |
| `--bg-elevated` | `#111113` | Modals, dropdowns, active segmented pills |
| `--border-hairline` | `#1F1F23` | Primary 1px dividers, pane separators, card outlines |
| `--border-strong` | `#27272A` | Input borders, secondary button outlines |
| `--text-primary` | `#FAFAFA` | Headings, active tabs, URLs, primary UI labels |
| `--text-secondary` | `#A1A1AA` | Descriptions, metadata, inactive tabs |
| `--text-muted` | `#71717A` | Placeholders, line numbers, timestamps |

### Semantic Status Colors
| State | Text / Accent | Light Tint BG | Dark Tint BG |
| :--- | :--- | :--- | :--- |
| **Brand Primary** | `#18181B` (light) / `#FFFFFF` (dark) | `#F4F4F5` | `#18181B` |
| **Clean / 200 OK** | `#15803D` | `#F0FDF4` | `#052E16` |
| **Warning / Redirect Chain** | `#B45309` | `#FFFBEB` | `#451A03` |
| **Error / Infinite Loop** | `#B91C1C` | `#FEF2F2` | `#450A0A` |
| **Info / Dynamic Param** | `#1D4ED8` | `#EFF6FF` | `#172554` |

---

## 3. Typography
- **UI Sans:** `Inter`, `-apple-system`, `BlinkMacSystemFont`, `"Segoe UI"`, sans-serif
- **Code / URLs / Mono:** `JetBrains Mono`, `ui-monospace`, `SFMono-Regular`, monospace
- **Scale & Weights:**
  - Brand Title: `15px`–`16px`, weight `600`, tight tracking (`-0.02em`)
  - Section / Card Headings: `14px`, weight `600`
  - Body / Descriptions: `13px`, weight `400`–`500`, line-height `1.5`
  - Badges / Pills / Meta: `11px`–`12px`, weight `500`–`600`
  - Code Editor & URLs: `13px`, line-height `1.6`, `white-space: pre` (no soft line-wrap on desktop)

---

## 4. Layout & Responsiveness (Critical Fixes Included)
- **Desktop (`>= 768px`):**
  - Fixed single-row top navbar (`56px` height) with hairline bottom border:
    - Left: `RouteTrace` wordmark + rule count badge
    - Center: Segmented platform switcher (`Netlify` | `Vercel` | `Next.js` | `Nginx`)
    - Right: `Samples` button (opt-in only), Theme toggle (`Light`/`Dark`), `Share` button
  - Strict side-by-side split-pane workspace filling remaining viewport height:
    ```css
    display: grid;
    grid-template-columns: minmax(320px, 40%) minmax(0, 1fr);
    min-width: 0;
    height: calc(100vh - 56px);
    ```
  - **Left Pane (Editor):** Filename badge, diagnostic summary counts, `Reset` button, code editor (`white-space: pre`, clean horizontal scroll, properly padded 2-digit line-number gutter), single-line `whitespace-nowrap` footer legend.
  - **Right Pane (Inspector — ALWAYS VISIBLE):** Never hide or return `null` when empty. Show:
    1. Top Test URL bar (`GET` prefix + clean empty input with placeholder + Run/Reset icon + status/hop badges)
    2. Tab strip (`Trace & Hops` | `Diagnostics` | `Translator`)
    3. Clean empty-state card when no config or URL is entered yet, prompting the user to paste rules or click `Samples`.
- **Mobile (`< 768px`):**
  - Compact scrollable/wrapped top navbar with zero clipping.
  - Prominent full-width `Editor | Inspector` segmented toggle directly below the navbar.
  - Switching to `Inspector` immediately displays the URL bar, tabs, empty state or trace results, Flow Graph (with generous padding so self-loop arrows never clip), Diagnostics, and Translator.
  - Zero horizontal page scroll (`overflow-x: hidden` on outer shell).

---

## 5. Component Styling
- **Buttons:** Rounded `8px` (`rounded-lg`), `32px`–`36px` height, crisp 1px border on secondary actions, subtle hover background tint—no heavy drop shadows or glossy blurs.
- **Cards:** Rounded `12px` (`rounded-xl`), `1px solid var(--border-hairline)`, flat `--bg-elevated` surface, generous internal padding (`16px`–`20px`).
- **Badges / Pills:** Rounded `9999px` (`rounded-full`), `1px` subtle matching border, tinted semantic background with strong WCAG AA text contrast.
- **Segmented Controls (Platform Switcher & Tabs):** Rounded `10px` track (`--bg-subtle`) with elevated active pill (`--bg-elevated` + `1px` border).
- **Flow Graph Nodes:** Clean bordered cards with readable `12px` mono URL labels, crisp directional arrows, and sufficient `fitView` padding so loop arcs never clip at the container edge.

---

## 6. Recent Functional & Engine Requirements (Apply Alongside UI)
1. **Zero Default Pre-Filled Links:** On initial load (without a `#share=` hash), start with an empty config editor and an empty URL input (muted placeholder text only). Keep `Samples` strictly opt-in.
2. **Always-Visible Inspector:** Render the right-side Inspector pane on all screen states (including empty state) and verify it works at `1280x800`, `1440x900`, and `390x844` mobile.
3. **Hop Waterfall Rule Preview:** For multi-line JSON/TS rules (`vercel.json`, `next.config.ts`), display a single-line summary (`<source> → <destination> (<status>)`), never a raw `{`.
4. **Translator Cleanliness & Accuracy:**
   - Hide stray `+` / `~` diff gutter markers unless `Compare Source` mode is active.
   - Sync amber conversion warning badge count with the grouped notes count.
   - Nginx -> Netlify: keep `/:splat` on `proxy_pass` rules and flag unsupported regex groups/backreferences.
   - Next.js -> Netlify: emit `200!` or flag a lossy note for `beforeFiles` rewrites (do not falsely claim `100% Fidelity`).
   - Nginx loop gutter markers: highlight ALL lines participating in a multi-rule redirect cycle (e.g., both `/login` and `/signin`).
5. **Share Links:** Use URL-safe compression (`lz-string` `compressToEncodedURIComponent`, keeping backward compatibility for Base64 `#share=` links).
6. **Remove Heavy Background Effects:** Remove or disable washed-out gray/white-bleeding Three.js overlays so Dark Mode is strictly `#000000` and Light Mode is strictly `#FFFFFF`.