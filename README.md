# RouteTrace

> **Debug redirect loops, shadowed rules, and open redirect risks across Netlify, Cloudflare, Vercel, Next.js, and Nginx — 100% client-side in your browser.**

[![CI](https://github.com/your-username/routetrace/actions/workflows/ci.yml/badge.svg)](https://github.com/your-username/routetrace/actions/workflows/ci.yml)
![100% Client-Side](https://img.shields.io/badge/privacy-100%25%20client--side-10B981)
![Zero Backend](https://img.shields.io/badge/storage-localStorage%20%2B%20URL%20hash-6366F1)

- **Live Demo:** `[https://routetrace.vercel.app](https://routetrace.vercel.app)` *(replace with your deployment URL)*
- **Demo GIF:**

![RouteTrace Demo GIF Placeholder](https://placehold.co/1200x630/09090B/FAFAFA?text=RouteTrace+%E2%80%94+Drop+Demo+GIF+Here)

---

## Why RouteTrace?

Production redirect files fail silently: a single misplaced `/*` catch-all swallows pricing pages, a regex typo triggers `ERR_TOO_MANY_REDIRECTS`, and migrating `_redirects` to `vercel.json` introduces subtle status or splat mismatches.

**RouteTrace runs 100% locally in your browser** — private production `nginx.conf`, `vercel.json`, `next.config.ts`, and `_redirects` files never leave your machine.

## Features

| Capability | Description |
| --- | --- |
| **Multi-Platform Parsers** | Parses **Netlify / Cloudflare** (`_redirects`), **Vercel** (`vercel.json`), **Next.js** (`next.config.js/ts` safely without `eval()`), and **Nginx** (`nginx.conf` `rewrite`, `location`, `return`, `proxy_pass`, `try_files`). |
| **Live URL Tracer & Param Capture** | Evaluates any test URL hop-by-hop on every keystroke, extracts captured parameters (`:slug`, `:splat`, `:path*`, `$1`), tracks query preservation, and flags external redirects or `maxHops` limits. |
| **Cycle Detection (Infinite Loops)** | Builds a directed rule dependency graph and runs DFS cycle detection to catch self-loops (`A → A`), 2-hop cycles (`A → B → A`), and multi-hop loops (`A → B → C → A`). |
| **Shadowed / Dead Rule Detector** | Detects catch-all rules, prefix wildcards, and duplicates placed above more specific routes so dead rules are highlighted directly in the editor gutter. |
| **Security & Footgun Checks** | Flags open redirect risks (unvalidated dynamic hostnames, protocol-relative `//$1`, query-forwarded destinations), missing leading slashes, and invalid status codes. |
| **Cross-Platform Translator** | Side-by-side conversion between any pair of platforms with syntax translation (`*` / `:splat` ↔ `:splat*` ↔ `(.*)` / `$1`), lossy migration notes, 1-click Copy, and Download. |
| **Zero-Backend Persistence & Sharing** | Auto-saves active platform, config, and test URL to `localStorage`. Click **Share** to generate a reproducible `#share=...` URL hash permalink. |
| **Obsidian IDE Workbench** | CodeMirror 6 editor with inline gutter warning/error dots, jump-to-line pulse highlights, interactive `@xyflow/react` hop graph, Framer Motion waterfall timeline, `Cmd/Ctrl+K` Command Palette, and Dark/Light theme toggle. |

## Architecture

RouteTrace strictly separates a **pure TypeScript routing engine** (zero React imports, deterministic, unit-tested in Node) from the **React 19 IDE workbench UI**:

```mermaid
flowchart LR
  Input["Config Text (_redirects / JSON / TS / nginx.conf)"] --> Parsers["src/engine/parsers/*"]
  Parsers --> IR["Unified IR: RouteRule[]"]
  IR --> Matcher["src/engine/matcher.ts (Live Hop Tracer)"]
  IR --> Analyzer["src/engine/analyzer.ts (Shadows, Cycles & Footguns)"]
  IR --> Translator["src/engine/translator.ts (Cross-Platform Generator)"]
  Matcher --> UI["src/components/* (HopGraph, Waterfall, UrlTesterBar)"]
  Analyzer --> UI2["src/components/* (ConfigEditor Gutter Dots, DiagnosticsPanel)"]
  Translator --> UI3["src/components/TranslatorView.tsx"]
```

```text
src/
├── engine/                 # 100% pure TypeScript (zero React imports)
│   ├── types.ts            # Unified IR: RouteRule, TraceResult, Diagnostic
│   ├── parsers/            # netlify.ts, vercel.ts, nextjs.ts, nginx.ts
│   ├── matcher.ts          # Top-to-bottom evaluator, param capture & loop guard
│   ├── analyzer.ts         # DFS cycle detection, shadowing & footgun checks
│   ├── translator.ts       # Cross-platform config converter + lossy notes
│   └── __tests__/          # Vitest suites (parsers, matcher, analyzer, translator)
├── data/
│   └── samples.ts          # 1-click broken & clean presets + quick-test URL chips
└── components/             # React 19 + Tailwind CSS v4 + CodeMirror 6 + React Flow
    ├── TopBar.tsx
    ├── ConfigEditor.tsx
    ├── UrlTesterBar.tsx
    ├── TraceWaterfall.tsx
    ├── HopGraph.tsx
    ├── DiagnosticsPanel.tsx
    ├── TranslatorView.tsx
    └── CommandPalette.tsx
```

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Testing & Production Build

```bash
# Run all Vitest unit tests once
npm run test

# Watch mode
npm run test:watch

# Strict TypeScript check + Vite production build
npm run build
```

## Deployment

RouteTrace is a static SPA with zero server dependencies — deploy `dist/` directly to **Vercel** or **Cloudflare Pages**:

- Build command: `npm run build`
- Output directory: `dist`

## License

MIT
