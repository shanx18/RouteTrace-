# RouteTrace — Pre-Deploy Security & QA Audit

**Date:** 2026-12-28
**Repository:** `/home/antigravity/shanx18/RouteTrace-`
**Scope:** Local audit only (no Cloud Run deploy, no `gcloud` deploy, no `git push`).

---

## Recommendation: **GO (Conditional on Controlled Follow-Ups)**

All runtime security checks, fuzz tests, unit tests, static scans, HTTP header hardening, and headless Chromium QA checks **pass with zero blocking defects**.

- **Runtime dependencies (`npm audit --omit=dev`):** **0 vulnerabilities** (critical: 0, high: 0, moderate: 0, low: 0).
- **Unit + Security Fuzz tests (`npm test`):** **8/8 test files, 107/107 tests passing** (including `security-fuzz.test.ts`: **14/14 passing**).
- **Production build (`npm run build`):** **exit 0** (`tsc -b && vite build`).
- **Headless Chromium QA (`e2e/real-user-audit.spec.ts` equivalent):** **126/126 PASS, 0 FAIL** across `360x780`, `390x844`, `768x1024`, `1280x800`, and `1440x900` (Dark + Light modes), 36 evidence screenshots saved in `e2e/screenshots/`.
- **HTTP security headers (`server.mjs`):** Tight CSP + defensive headers verified on `200`, `400`, `403`, `404`, `405` responses via `curl -I`.

**Non-blocking conditions / follow-ups before or right after deploy:**
1. **Dev-only `npm audit` findings (3 total in `vitest` tree):** Evaluate a controlled major upgrade (`npm install -D vitest@latest`) in a separate commit with full test verification rather than `npm audit fix --force`. Zero runtime exposure.
2. **Cloud Run `--no-default-url`:** Keep `<link rel="canonical" href="https://routetrace.cloud.run/">` without enabling `--no-default-url` until `https://routetrace.cloud.run/` DNS/TLS, `#share=` deep links, and existing monitors/bookmarks are verified live (see board #9).
3. **Minor visual polish (non-blocking):** On `390x844` mobile (`e2e/screenshots/sample-netlify-iphone15-390x844-light.png`), the toast `Loaded "Broken SaaS _redirects"` wraps to 2 lines inside its `rounded-full` pill.
4. **Live smoke test after deployment:** Re-check CSP in DevTools on the deployed origin (specifically verifying Google Fonts loads cleanly without sandbox `ERR_BLOCKED_BY_ORB` blocking, and Three.js `LiquidBackdrop` / CodeMirror / ReactFlow render with zero CSP violations).

---

## 1. Bugs & Hardening Gaps Found Across the Audit

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| SEC-01 | High | `src/engine/matcher.ts` | No regex length guard or static ReDoS check before `new RegExp(src)` / inline `:param(...)` compilation; nested quantifiers (`(a+)+$`, `([a-zA-Z]+)*$`, `(a\|a?)+$`) caused 510ms–922ms+ freezes on short inputs (`len=22–24`) and multi-second hangs on triple-nested patterns. | **Fixed** (#9) |
| SEC-02 | High | `src/engine/matcher.ts` | **ReDoS bypass #1 (found by fuzz suite #8):** `hasAmbiguousAlternation` compared branch start chars case-sensitively, allowing Nginx `location ~* ^/(a\|A)+$` (`flags: ['location:~*']`) to compile and backtrack for **6,380.6ms** on `/${'a'.repeat(25)}!`. | **Fixed** (#9) |
| SEC-03 | High | `src/engine/matcher.ts` | **ReDoS bypass #2 (found by fuzz suite #8):** Closing `)` without an outer quantifier reset `parent.consecutiveUnbounded = 0`, allowing Netlify `/********x /dest 302` (**970.8ms** on `/${'a'.repeat(35)}!`, **22,317.4ms** with 10 splats) and Nginx `rewrite ^/(.*){8}x$ /dest last;` (**784.0ms** on `/${'a'.repeat(35)}!`) to trigger polynomial ReDoS. | **Fixed** (#9) |
| SEC-04 | Medium | `src/utils/share.ts` | No max payload length guard on `#share=` / `#rt=` encoded or decoded JSON strings (memory/decompression DoS risk); regex token extraction replaced with linear scan; JSON validation hardened with `hasOwn`. | **Fixed** (#9) |
| SEC-05 | Medium | `src/engine/matcher.ts` | `matchRule()` stored captured parameter names directly on `{}` without filtering `__proto__`/`constructor`/`prototype`, and `applyDestination()` used `name in params` (which matches `Object.prototype` keys like `valueOf`/`toString`/`constructor`). | **Fixed** (#9) |
| SEC-06 | Medium | `server.mjs` | Missing `Content-Security-Policy`, `Referrer-Policy`, `X-Frame-Options`, and `Permissions-Policy` headers; `X-Content-Type-Options: nosniff` was only set on `200` responses, not error responses (`400`/`403`/`404`/`405`/`500`). | **Fixed** (this audit) |
| SEC-07 | Low (dev-only) | `package.json` (`vitest`) | 3 `npm audit` vulnerabilities (2 critical, 1 moderate) strictly inside devDependencies (`vitest`, `tinypool`, `@vitest/mocker`). Runtime (`--omit=dev`) is clean (0 vulns). | **Documented** (no `package.json` edit) |
| UI-01 | Critical | `src/components/TopBar.tsx` | `Samples` dropdown overlapped/bled behind the `Netlify \| Vercel \| Next.js \| Nginx` platform bar on mobile. | **Fixed** (#7), QA **PASS** (#10) |
| UI-02 | Medium | `src/components/UrlTesterBar.tsx` | `GET` URL input clipped against `↵ Run` on 360px/390px mobile, and `Try:` chips wrapped unevenly into orphan rows. | **Fixed** (#7), QA **PASS** (#10) |
| UI-03 | Low | Mobile toast | On `390x844` mobile, toast `Loaded "Broken SaaS _redirects"` wraps to 2 lines inside a `rounded-full` pill. | Open (non-blocking polish, #10) |
| UX-01 | Low | Brand / Entry | Missing Intro landing view, upgraded icons/manifest/OG preview assets, and empty-state default before opening Workbench. | **Fixed** (#6, #9), QA **PASS** (#10) |

---

## 2. Summary of Fixes Made (All Agents)

- **Security-Auditor-Agent (this report, local edits):**
  - Hardened `server.mjs` with `SECURITY_HEADERS` applied consistently to every response (`200`, `400`, `403`, `404`, `405`, `500`), preserving `dist/` static serving, `0.0.0.0:$PORT` (default `8080`), hashed-asset immutable caching, SPA fallback, and `#share=` compatibility.
  - Added `src/engine/__tests__/security-fuzz.test.ts` (14 tests covering `#share=` fuzzing, oversized/LZ-bomb payloads, prototype pollution, XSS/null-byte strings, matcher prototype safety, and ReDoS vectors across all 4 platforms).
  - Identified 3 ReDoS bypasses (#8) and verified all fixes pass (`14/14`).
  - Produced this `PREDEPLOY_AUDIT.md`.
- **Brand-Intro-Agent (#6):**
  - Created `public/favicon.svg` (1,136 B, light/dark `prefers-color-scheme`), `public/icon-192.png` (192×192 RGBA, 6,570 B), `public/icon-512.png` (512×512 RGBA, 19,238 B), `public/apple-touch-icon.png` (180×180 opaque RGB, 2,820 B), `public/og-image.png` (1200×630 RGB, 56,894 B), `public/manifest.webmanifest` (553 B).
  - Updated `index.html` (Light Mode default, icons, manifest, canonical, Open Graph, Twitter `summary_large_image`, light/dark `theme-color`).
  - Built `src/components/IntroPage.tsx` (pure `#FFFFFF`/`#000000` flat Clienter-inspired layout, 44px CTAs, theme toggle, 3 value cards, zero horizontal overflow).
- **Design-UI-Agent (#7):**
  - Portaled `Samples` menu in `src/components/TopBar.tsx` into `document.body` (`fixed inset-0 z-[100]`), dimmed backdrop, Escape + click-outside close, focus restore, mobile bottom sheet, desktop anchored menu (`z-[101]`), clickable logo (`onLogoClick`).
  - Fixed mobile `GET` bar clipping and single-line horizontally scrollable `Try:` pills in `src/components/UrlTesterBar.tsx`.
  - Portaled `src/components/CommandPalette.tsx` at `z-[110]`.
  - Unified tactile rounded controls, pure `#FFFFFF`/`#000000` surfaces, hairline borders, and `active:scale-[0.98]` feedback across `src/index.css`, `ConfigEditor.tsx`, `DiagnosticsPanel.tsx`, `TranslatorView.tsx`, `TraceWaterfall.tsx`, and `HopGraph.tsx`.
- **Engine-State-Agent (#9):**
  - Wired `<IntroPage />` into `src/App.tsx` (`view: 'intro' | 'workbench'`), `#share=`/`#rt=` skip-to-workbench routing (load + `hashchange`), safe malformed-share handling with toast, `onLogoClick`, clean empty initial state, and hardened `routetrace-workspace-v2` persistence.
  - Hardened `src/utils/share.ts` with 256 KB encoded/decoded caps, linear `extractShareToken()`, `hasShareHash()`, `hasOwn` checks, and explicit `{ platform, config, url }` copying.
  - Hardened `src/engine/matcher.ts` with O(n) static `isUnsafeRegex()` (`MAX_PATTERN_LENGTH = 512`, `MAX_REGEX_DEPTH = 6`, `MAX_QUANTIFIER_BOUND = 100`, nested quantifiers, backrefs, ambiguous alternations including case-insensitive `location:~*`, 3+ consecutive unbounded quantifiers including unquantified `(.*)` groups), `MAX_MATCH_PATH_LENGTH = 2048`, `RESERVED_PARAM_KEYS` guard, and `hasOwnProperty` lookups in `applyDestination()`.
  - Updated `src/engine/analyzer.ts` (`Pattern Too Long` / `Unsafe Regex Blocked (ReDoS Risk)` diagnostics) and `src/engine/parsers/vercel.ts` (`hasOwn` and string type guards).
- **Human-QA-Agent (#10):**
  - Authored `e2e/real-user-audit.spec.ts` (`@playwright/test` syntax) and ran the full equivalent audit in headless Chromium (`158.0.8127.36`) via Python Playwright — **126/126 PASS, 0 FAIL**, 36 screenshots captured in `e2e/screenshots/`.

---

## 3. `npm audit` Findings & Runtime vs Dev Exposure

| Scope | Critical | High | Moderate | Low | Info | Total |
|---|---:|---:|---:|---:|---:|---:|
| **Runtime (`npm audit --omit=dev`)** | **0** | **0** | **0** | **0** | **0** | **0** |
| **All (`npm audit`, dev included)** | **2** | **0** | **1** | **0** | **0** | **3** |

**Exact dev-only packages flagged (`package.json` NOT modified):**

1. **`vitest`** (direct `devDependency`, `^3.0.7`, affected `0.0.95 - 4.1.10`) — **critical** (via `tinypool`, `@vitest/mocker`, and `GHSA-82fw-gwwq-j7x9`).
2. **`tinypool`** (transitive `devDependency`, affected `<=2.1.1`) — **critical**:
   - `GHSA-5gmw-xhrv-c9v3` (CWE-1321): Prototype Pollution gadget in worker options → RCE.
   - `GHSA-85c8-ppgw-ccpr` (CWE-94 / CWE-1321): Prototype Pollution gadget to RCE in `run()` options.
3. **`@vitest/mocker`** (transitive `devDependency`, affected `<=4.1.11`) — **moderate**:
   - `GHSA-82fw-gwwq-j7x9` (CWE-22, CVSS 5.9): Path Traversal / Arbitrary File Read via redirect mock.
   - `GHSA-qxg6-89mg-rqv8` (CWE-94 / CWE-116 / CWE-306, CVSS 4.7): Code injection via unauthenticated manual mock registration.

**Safe remediation recommendation:**
- Do **not** run `npm audit fix --force` blindly.
- `fixAvailable` reports `vitest@5.1.2` (`isSemVerMajor: true`). In a dedicated follow-up commit, check Vite 6 / Vitest compatibility and run:
  ```bash
  npm install -D vitest@latest
  npm test && npm run build
  ```
- Runtime deployment (`server.mjs` serving static `dist/`) does **not** bundle or import `vitest`, `tinypool`, or `@vitest/mocker`.

---

## 4. Security Fuzz Test Results (`src/engine/__tests__/security-fuzz.test.ts`)

Verified independently after `@engine-state-agent`'s ReDoS fixes (#9):

```text
RUN  v3.2.7 /home/antigravity/shanx18/RouteTrace-
✓ src/engine/__tests__/security-fuzz.test.ts (14 tests) 820ms
Test Files  1 passed (1)
     Tests  14 passed (14)
```

*(Note: 765ms of the 820ms is spent inside the test fixture's `encodeShareState()` compressing a 600 KB string to construct the LZ-bomb test vector; `decodeShareState()` itself rejects 2 MB LZ bombs in ~6ms and 550 KB raw garbage/Base64 in <5ms.)*

Coverage verified:
- **Malformed `#share=` / `#rt=` inputs:** invalid Base64, odd lengths, truncated LZ-String, bad percent-encoding (`%E0%A4%A`, `%ZZ`), high Unicode surrogates, null bytes, BOM, multi-hash strings → **0 exceptions, all return `null`**.
- **Oversized payloads (500 KB+):** 550 KB raw garbage, 550 KB valid Base64URL JSON, and 600 KB LZ-String compression bomb → all rejected cleanly with `null` within budget.
- **Prototype pollution:** `__proto__`, `constructor.prototype`, `prototype`, and reserved `platform` values → `({}).polluted === undefined`, own keys strictly `['config', 'platform', 'url']`.
- **Non-string field types & non-object roots:** `null`, `true`, `42`, `"hello"`, `[]`, numeric/object/array `config`/`url` → all return `null`.
- **XSS / dangerous URI schemes / null bytes:** `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `javascript:alert(1)`, `data:text/html,...`, `\u0000` → treated strictly as inert plain strings, parsed/analyzed/traced with zero exceptions.
- **Matcher & `applyDestination` prototype safety:** `:toString`, `:constructor`, `:__proto__`, uncaptured `:valueOf` → no `Object.prototype` pollution and no `[native code]` leak.
- **ReDoS resistance across all 4 platforms (<250ms budget):**
  - Nginx `rewrite ^/(a+)+$`, `^/([a-zA-Z]+)*$`, `^/(a|a?)+$`, `^/(a|aa)+$`, `^/api/([a-z0-9]+)+$` → **5ms total** (blocked immediately).
  - Vercel legacy `routes` same suite → **2ms total**.
  - Next.js inline `:id((a+)+)`, `:id(([a-zA-Z]+)*)`, `:id((a|a?)+)` → **2ms total**.
  - Netlify inline `:id((a+)+)` and 6 KB oversized regex → **1ms total**.
  - Case-insensitive alternation `location ~* ^/(a|A)+$` (previously **6,380.6ms** direct) → **blocked, returns `null`**.
  - Consecutive unquantified `(.*)` splats: Netlify `/********x` (previously **970.8ms**) and Nginx `rewrite ^/(.*){8}x$` (previously **784.0ms**) → **blocked**.

---

## 5. Static Security Scan Results (`src/` and rebuilt `dist/`)

Scanned both initial and freshly rebuilt `dist/` (`index-DHXA4n3d.js`, `index-9KBudTh0.css`, `index.html`):

| Check | `src/` (excluding `__tests__`) | `dist/` | Result |
|---|---|---|---|
| Hardcoded secrets / API keys / tokens (`AIza`, `AKIA`, `ghp_`, `sk-`, `xox*`, `-----BEGIN`) | **0 hits** | **0 hits** | **PASS** |
| Unsafe DOM sinks (`dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval(`, `new Function`) | **0 hits** | Bundled React 19 runtime internals only (`case "dangerouslySetInnerHTML":`, `<script>` feature test) | **PASS** |
| Inline `<script>` tags in `dist/index.html` | N/A | **0 inline scripts** (only external `<script type="module" crossorigin src="/assets/index-DHXA4n3d.js">`) | **PASS** |
| External `<a href` / `window.open` / `target=` missing `rel="noopener noreferrer"` | **0 external links** | N/A | **PASS** |
| Expected external hosts in `dist/index.html` | Google Fonts stylesheet (`fonts.googleapis.com`) & font host (`fonts.gstatic.com`), canonical/OG URLs (`routetrace.cloud.run`) | Matches CSP allowlist | **PASS** |

---

## 6. HTTP Security Headers Added to `server.mjs`

All responses (`200`, `400`, `403`, `404`, `405`, `500`) now emit:

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
X-Frame-Options: DENY
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

*(Note: `'unsafe-inline'` is scoped to `style-src` only — required for CodeMirror, ReactFlow, and Framer Motion inline styles. `script-src` stays strictly `'self'` with zero `'unsafe-inline'` or `'unsafe-eval'`.)*

**Local `curl -I` smoke-test results (`node server.mjs` on `:18080` / `:18081`):**
- `GET /` → `200 OK`, `Cache-Control: no-cache`, all 5 security headers present.
- `GET /some/spa/route` → `200 OK` (SPA fallback, `#share=` compatible), all 5 headers present.
- `GET /assets/<hashed>.js` → `200 OK`, `Cache-Control: public, max-age=31536000, immutable`, all 5 headers present.
- `GET /assets/missing.js` → `404 Not Found`, all 5 headers present.
- `GET /%2e%2e%2fpackage.json` → `403 Forbidden` (path traversal blocked), all 5 headers present.
- `GET /%E0%A4%A` → `400 Bad Request`, all 5 headers present.
- `POST /` → `405 Method Not Allowed`, `Allow: GET, HEAD`, all 5 headers present.

---

## 7. Headless Chromium QA Results (from #10)

> **Execution note:** `@playwright/test` is not installed in `node_modules` (`package.json` kept untouched). `e2e/real-user-audit.spec.ts` is authored in `@playwright/test` syntax, and the equivalent full suite was executed in real headless Chromium (`158.0.8127.36`, `/usr/bin/google-chrome`) via Python Playwright against `npm run build && npm run preview -- --port 4173 --host 127.0.0.1` (preview server stopped cleanly afterwards). Security headers above were verified separately against `node server.mjs`.

| Area | Result | Exact Evidence |
|---|---|---|
| Icons, manifest, metadata & HTTP 200 | **PASS (7/7)** | All 6 public assets return HTTP 200; Light default, canonical, OG 1200×630, Twitter `summary_large_image`, light/dark `theme-color` |
| Intro page & theme parity (8 runs) | **PASS (24/24)** | Exact `rgb(255, 255, 255)` Light / `rgb(0, 0, 0)` Dark on `html`, `body`, root; `0px` horizontal overflow; balanced `44px` CTAs |
| Empty Workbench state (8 runs) | **PASS (24/24)** | URL `''`, `0` rules, `0` diagnostics, no badges, no `Try:` chips, Inspector visible, `0px` overflow |
| `Samples` portal overlap + close (8 runs) | **PASS (24/24)** | 27–29 `elementFromPoint()` checks per viewport on `[data-samples-dialog]` — **0 overlaps**; Escape & backdrop-click close cleanly on all 8 runs |
| Mobile `GET` bar w/ long URL (`360px`, `390px`) | **PASS (3/3)** | Zero clipping/overlap (`360px`: `inpR=234 btnL=278`; `390px`: `inpR=264 btnL=308`) |
| 4 platform samples + `Try:` single-line | **PASS (20/20)** | All 4 platforms + mobile `390x844` have `delta=0px`, `flexWrap: nowrap`, `overflowX: auto`; loops/chains/params/open-redirect/proxy traces verified |
| Diagnostics jump-to-line & Translator | **PASS (4/4)** | Jump highlights CodeMirror line; Nginx→Netlify emits `/:splat` without stray diff markers; Next.js→Netlify emits `200!` & `beforeFiles` warning |
| `Share` E2E → fresh `390x844` mobile | **PASS (2/2)** | 645-char `#share=` link skips Intro in fresh empty-`localStorage` context and restores Nginx, config, loop trace & URL |
| Logo returns to Intro (8 runs) | **PASS (8/8)** | Works cleanly on every viewport/mode |
| Runtime errors / network | **PASS (10/10)** | `0` app JS console errors, `0` uncaught page errors, `0` local 4xx/5xx. Sandbox block (non-app): `fonts.googleapis.com` (`net::ERR_BLOCKED_BY_ORB`) |
| **Total** | **126/126 PASS, 0 FAIL** | **36 PNG screenshots** saved in `e2e/screenshots/` |

---

## 8. Canonical URL & Cloud Run `--no-default-url` Note

- Vite SPA routing and `#share=` / `#rt=` fragment parsing work safely on arbitrary paths without rewriting hashes or looping.
- Keep `<link rel="canonical" href="https://routetrace.cloud.run/">` without enabling `--no-default-url` until custom-domain DNS/TLS, `#share=` deep links, and any existing `*.run.app` bookmarks/monitors are verified live.
