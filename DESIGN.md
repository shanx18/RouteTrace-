# RouteTrace — `DESIGN.md`

Complete design, interaction, and product specification modeled after the editorial SaaS layout, typography, and interactive storytelling of [clienter.co.in](https://clienter.co.in/), adapted for **RouteTrace** (multi-platform redirect & rewrite debugger for Netlify/Cloudflare, Vercel, Next.js, and Nginx).

**Core Positioning:**
> *"Paste your broken redirect config. See exactly why a URL goes wrong. Click the line. Fix it. Share the debug link."*

## 1. Exact Typography & Font Pairing

Clienter's signature look comes from pairing a **tight, geometric Sans-Serif** for structure and UI with an **expressive Italic Serif** for single emphasis words in headlines (e.g., *"The redirect debugger that catches every **loop**"*).

### Font Stack (Load via Google Fonts in `index.html`)

* **UI & Display Sans:** `'Plus Jakarta Sans'`, `'Inter'`, `-apple-system`, `BlinkMacSystemFont`, sans-serif
* **Editorial Accent Serif (Italic):** `'Instrument Serif'` (fallback: `'Newsreader'` or `'Playfair Display'`), `Georgia`, serif — **italic (`font-style: italic; font-weight: 400`)** used strictly on 1–2 emphasis words per major heading.
* **Code / URLs / Rules Mono:** `'JetBrains Mono'`, `ui-monospace`, `SFMono-Regular`, monospace

### Type Scale

| Role | Font | Size (Desktop / Mobile) | Weight | Tracking / Line Height |
| :--- | :--- | :--- | :--- | :--- |
| **Hero Headline** | Sans + Italic Serif accent | `56px–68px` / `36px–42px` | `700` (Sans), `400 italic` (Serif) | `-0.03em` / `1.05` |
| **Section Headline** | Sans + Italic Serif accent | `40px–48px` / `28px–32px` | `700` (Sans), `400 italic` (Serif) | `-0.025em` / `1.1` |
| **Subheadline** | Sans | `16px–18px` / `15px` | `400` | `0` / `1.6` |
| **Navbar & Buttons** | Sans | `13px–14px` | `500–600` | `-0.01em` / `1` |
| **Micro Badges / Pills** | Sans | `11px–12px` | `500–600` | `0.01em` / `1.2` |
| **Code Editor & URLs** | Mono | `13px` | `400–500` | `0` / `1.6` |

## 2. Color System

### Landing / Intro Page Palette (Warm Editorial + High Contrast)

* **Page Canvas:** Pure `#FFFFFF` (Light Mode) / Pure `#000000` (Dark Mode)
* **Hero & Bottom CTA Card Surface:** Rounded container (`rounded-[28px]`, inset `12px–16px` from viewport edges) with a crisp, rich gradient:
  * *Option A (Clienter Signature Warm Orange):* `linear-gradient(135deg, #F97316 0%, #EA580C 55%, #C2410C 100%)` with pure `#FFFFFF` text and `#FFFFFF` solid primary pill button.
  * *Option B (Monochrome Developer High-Contrast):* Pure `#09090B` card in Light Mode / `#111113` card with `1px solid #27272A` in Dark Mode, with `#FFFFFF` text.
  * *(Default to Option A on the Hero/CTA cards for exact Clienter energy, while keeping the Workbench strictly pure `#FFFFFF` / `#000000`.)*

### Workbench Palette (Strict Pure Black / Pure White)

* **Light Mode:** Canvas `#FFFFFF`, Subtle `#F9FAFB`, Elevated `#FFFFFF`, Hairline Border `#E5E7EB`, Primary Text `#09090B`, Secondary `#52525B`, Muted `#71717A`.
* **Dark Mode:** Canvas `#000000`, Subtle `#0A0A0B`, Elevated `#111113`, Hairline Border `#1F1F23`, Primary Text `#FAFAFA`, Secondary `#A1A1AA`, Muted `#71717A`.
* **Semantic Status:**
  * Clean / `200 OK`: `#15803D` (Light BG `#F0FDF4`, Dark BG `#052E16`)
  * Warning / Redirect Chain: `#B45309` (Light BG `#FFFBEB`, Dark BG `#451A03`)
  * Error / Infinite Loop: `#B91C1C` (Light BG `#FEF2F2`, Dark BG `#450A0A`)
  * Info / Dynamic Param: `#1D4ED8` (Light BG `#EFF6FF`, Dark BG `#172554`)

## 3. Complete App Architecture & Page Flow (Like the Video)

The website has **two seamless views** with zero page-reload lag:

1. **Intro / Landing View (`/`)** — Shown first to new visitors.
2. **Workbench View (`/#workbench` or clicking `Open Workbench`)** — The full split-pane RouteTrace debugger.

**CRITICAL Routing Rule:**
* If the URL contains a `#share=` hash, **skip the Intro page immediately** and open the Workbench directly with the shared state restored.
* Clicking the **RouteTrace logo** inside the Workbench returns to the Intro page anytime.

## 4. Section-by-Section Intro Page Blueprint (Exact Video Flow)

### Section 1: Floating Navbar + Rounded Hero Card

* **Sticky Top Navbar:** Logo + `RouteTrace` on left; centered links (`How it works`, `Platforms`, `Features`, `FAQ`); right side `Theme Toggle` + solid pill CTA `Open Workbench →`.
* **Hero Content (Centered inside the rounded hero card):**
  1. Top pill badge: `New · Multi-platform redirect debugger →`
  2. Giant headline: `The redirect debugger that catches every` *`loop.`* (Italic Serif on *`loop.`*)
  3. Subheadline: *"Paste your broken Netlify, Vercel, Next.js, or Nginx rules. Trace every hop, spot shadowed rules, and translate configs—100% locally in your browser."*
  4. Two Apple/Clienter pill buttons (`rounded-full`, `h-11 px-6`, tactile press feedback):
     * Primary solid pill: `Open Workbench →`
     * Secondary translucent glass pill: `▶ See how it works` (smooth-scrolls to Section 4)
  5. Bottom trust row (4 inline micro-items with crisp icons): `100% local in browser` · `Zero data sent` · `4 hosting platforms` · `No sign-up required`

### Section 2: Overlapping Live Workbench Preview

* A crisp rounded browser-window mockup (`routetrace.cloud.run`) overlapping the bottom edge of the hero card, displaying a clean static/interactive preview of RouteTrace's Editor + Trace Graph + Diagnostics.

### Section 3: Problem Marquee + Convergence Diagram

* **Marquee:** Heading `Everything you are debugging` *`today.`* followed by a smooth horizontal scrolling strip of rounded problem pills (`Infinite loops`, `Shadowed rules`, `Proxy path drops`, `Broken regex`, `301 vs 308`, `Catch-all masking`, `Stale share links`).
* **Convergence Diagram:** Badge `One debugger instead of four docs` + Heading `Four platforms in.` *`One`* `RouteTrace out.`
  * Left column: 4 platform cards (`Netlify`, `Vercel`, `Next.js`, `Nginx`).
  * Curved SVG connector lines flowing into a central `RouteTrace` brand emblem.
  * Right column: curved lines flowing out to 4 output pills (`Trace Graph`, `Diagnostics`, `Translator`, `Share Link`).

### Section 4: Interactive "How It Works" Scrollytelling (Acts I–IV)

Modeled directly on Clienter's sticky Act I–V walkthrough:
* **Layout:** Two-column sticky section (`35%` narrative left, `65%` live browser mockup right) with a floating `Skip demo →` pill button at bottom-right that jumps straight to `Open Workbench`.
* **Left Column:** Vertical progress rail (`I`, `II`, `III`, `IV`), small chapter pill (`Act I`), bold title, 2-line explanation, and step counter (`1 / 4`).
* **Right Column (Updates smoothly as user scrolls or clicks Acts):**
  * **Act I — Paste your config:** Shows a broken `_redirects` or `nginx.conf` pasted in, with red/amber gutter dots lighting up instantly.
  * **Act II — Trace any URL:** Shows a URL entered in the `GET` bar, animating hop-by-hop through the Waterfall and Flow Graph to expose a 2-hop loop.
  * **Act III — Click to fix:** Shows clicking a Diagnostic card, jumping and flashing the exact broken line in the Editor.
  * **Act IV — Translate & share:** Shows converting the fixed config to Vercel/Next.js with fidelity notes and generating a `#share=` link.

### Section 5: 4-Column Feature Grid, FAQ Accordion & Final CTA

* **4-Column Feature Cards:** Flat cards (`rounded-xl`, `1px solid var(--border-hairline)`) highlighting: `Zero-latency local engine`, `Loop & shadow detection`, `4-way config translator`, `Instant #share= links`.
* **FAQ Accordion:** 2-column layout (`Frequently asked questions` on left, expandable questions on right covering local privacy, supported platforms, live URL vs config simulation, and `#share=` links).
* **Bottom Rounded CTA Card:** `Debug your redirects the` *`calm`* `way` + `Open Workbench →` pill button.
* **Clean Footer:** RouteTrace brand mark, quick links, and GitHub link.

## 5. Workbench UI, Branding & Phase 0 Trust Fixes (Build First)

1. **Premium Icon & Preview Set:**
   * Generate crisp `public/favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (180x180), `manifest.webmanifest`, and `og-image.png` (1200x630).
   * Wire all `<link>` and Open Graph/Twitter meta tags + `<link rel="canonical" href="https://routetrace.cloud.run/">` in `index.html`.
2. **Fix `Samples` Dropdown Overlap:**
   * Render `Samples` via a React Portal at `document.body` (`z-[100]`) with a dimmed backdrop so `Netlify | Vercel | Next.js | Nginx` tabs NEVER overlap `SAMPLE CONFIGS`.
3. **Apple / Clienter Button & Mobile Polish:**
   * Unified `rounded-full` / `rounded-xl` buttons with hairline borders, min `40px` mobile touch height, and `active:scale-[0.98]` feedback.
   * Fix `GET` URL input right padding (`min-w-0 flex-1 pr-2`) so text never clips against `↵ Run`.
   * Keep `Try:` chips on one clean horizontally scrollable row (`flex-nowrap overflow-x-auto`) and hide them when no config is loaded.
4. **Clean Empty Initial State & Always-Visible Inspector:**
   * Clicking `Open Workbench` (without `#share=`) starts with `0` rules, `0` error badges, and empty URL input—while keeping the Inspector pane visible at all times (`grid-template-columns: minmax(320px, 40%) minmax(0, 1fr)` on desktop `>= 768px`, and `Editor | Inspector` toggle on mobile `< 768px`).
5. **Phase 0 Engine & Trust Fixes:**
   * Nginx `proxy_pass` path joining (`/api/health` -> `/health`).
   * Warn/normalize scheme-less URL input (`myapp.com/blog`) and note ignored `#hash` fragments.
   * Align hop wording (`X redirects + Y rewrite(s) = Z steps`) and label wildcard-only matches `Catch-all only`.
   * Show formatted `source -> destination (status)` in Hop Waterfall instead of raw `{`.
   * Clear/update stale `#share=` hash on edits; preserve active Inspector tab & Translator target in share links; add flash highlight on Diagnostics line jumps.
   * Clean excessive blank lines in generated Nginx output; flag Next.js `permanent` (`308/307`) and `beforeFiles` (`200!`) fidelity accurately.

## 6. Product Roadmap & Debugger Feature Plan (Muse Ideas — Build After Phase 0)

Build these features strictly in order **after** Section 4 (Intro Page) and Section 5 (Phase 0 fixes) pass all tests:

### Phase 1 — True Redirect Debugger (v1.1 – v1.2)
1. **"Why Did This URL Go Here?" Inspector Section:**
   * Show the matched rule + line number, **rules that almost matched**, and the exact reason they didn't match (`case mismatch`, `trailing slash`, `double slash`, `query string`, `hash ignored`, `shadowed by earlier rule`, `catch-all only`).
   * Display clear final result type: `Redirect`, `Rewrite`, `Proxy`, `Passthrough`, `Loop`, or `Catch-all fallback`.
2. **Batch Test Table + Expected vs Actual (Migration QA Mode):**
   * Paste multiple URLs (or upload CSV) and run all of them against the current config.
   * Table columns: `Input`, `Final URL`, `Status`, `Hops`, `Matched Line`, `Result Type`, `Warning`.
   * Optional `Expected Final URL` / `Expected Status` columns with automatic **Pass / Fail** badges.
   * Filter pills (`Loops`, `Chains`, `Catch-all only`, `Passthrough`, `Failed`) + **Export CSV / JSON**.
3. **Suggested Fixes With Diff Preview (Safe Read-Only First):**
   * Suggest minimal fixes: flatten chain (`A -> B -> C` to `A -> C`), break loop by commenting one rule, move shadowed specific rule above broad rule, or add a trailing-slash twin.
   * Always show a **before/after diff preview** before applying or copying any fix.

### Phase 2 — Migration Safety Report (v1.3)
* Transparent `0–100` Config Health Score counting loops, chains, shadowed rules, open redirects, catch-all masking, and status-code risks (`301` vs `308`).
* Plain-English summary for teammates/clients + exportable Markdown/PDF report.

### Phase 3 — Server-Side Live URL Check on Cloud Run (v2.0)
* Trace a deployed public URL server-side via a Cloud Run API endpoint (`/api/probe`) and compare the **live redirect chain** side-by-side against the **local simulated chain** (highlighting CDN rules, `http -> https`, `www` redirects, or config drift).
* **Security requirement:** Validate `http`/`https` only, cap max hops, and block private/loopback/cloud-metadata IPs (e.g., `127.0.0.1`, `169.254.169.254`) on **every single redirect hop** to prevent SSRF.