# RouteTrace Roadmap Progress (`preview/steps-1-9`)

Sequential execution log — strictly one step at a time per `AGENTS.md`, `DESIGN.md`, and `unique-feature-plan.md`.
No auto-redeploy to `https://routetrace.cloud.run`; never touch `main`.

## Step Checklist

- [x] **STEP 1 — Phase 0 Trust Fixes + `@DESIGN.md` Intro/Workbench Checkpoint** — `[PASS]`
  - Branch: `preview/steps-1-9`
  - Rules & docs: single clean `AGENTS.md`, `DESIGN.md`, `unique-feature-plan.md`, `PREDEPLOY_AUDIT.md`
  - Verified Phase 0 trust fixes (Nginx `proxy_pass` path joining, scheme-less URL normalization/warning, ignored hash fragment note, unified hop breakdown `<X> redirect(s) + <Y> rewrite(s) = <Z> step(s)`, catch-all-only labeling, top-level portal `Samples` menu, stale `#share=` sync, Diagnostics line-jump flash, share link tab/target preservation, clean Nginx blank lines, accurate Next.js `308`/`307` and Nginx `307`/`308` translation notes with line numbers)
  - Verified `@DESIGN.md` brand assets (`public/`), metadata (`index.html`), pure `#FFFFFF`/`#000000` Intro Page + scrollytelling + empty fresh Workbench (`#share=` skips Intro)
  - Tests: `npm test` — **10 test files passed (10), 150 tests passed (150)** (`2.88s`)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2070` modules transformed, `9.70s`; `dist/index.html` 2.91 kB, `dist/assets/index-CA3qK7kI.css` 79.29 kB, `dist/assets/index-DfgsNqRe.js` 1,324.26 kB; standard Vite >500 kB chunk warning only)
  - Note: STEP 2's partial `resultType` / `matchedRule` / `nearMatches` engine, UI, and `sprint1-why.test.ts` (23 tests) code is already present in the working tree and checkpointed here; STEP 2 will finish **Redirect Replay** + full verification next.

- [x] **STEP 2 — Phase 1.1: "Why did this URL go here?" + Redirect Replay** — `[PASS]`
  - Existing `resultType` / `matchedRule` / `nearMatches` (all 7 reasons) + collapsible `[data-why-section]` verified intact (`sprint1-why.test.ts`: 23 tests)
  - Added standalone [`buildReplaySteps`](src/engine/replay.ts) helper returning `ReplayStep[]` (step-by-step plain-English narration, clickable line ref, badges for `Scheme normalized`, `Hash ignored`, `Loop`, `Max hops`, `Passthrough`, `External`, `Proxy`, `Catch-all`, `Forced !`, `Query preserved`; avoids mislabeling exact Netlify/Vercel/Next.js `/` rules as catch-all while treating Nginx `location /` as catch-all)
  - Integrated collapsible **Redirect Replay** strip (`data-replay-section`) inside `TraceWaterfall.tsx` with `Play/Pause`, `Prev`, `Next`, `Reset`, `Step X / Y`, clickable `Line X` jump, semantic active hop card ring highlight (`data-replay-active="true"`), auto-reset on trace change, auto-pause at final step, and guaranteed timer cleanup on unmount
  - Tests: `npm test` — **11 test files passed (11), 163 tests passed (163)** (`3.72s`, including new `step2-replay.test.ts` with 13 tests)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2071` modules transformed, `8.63s`; `dist/index.html` 2.91 kB, `dist/assets/index-CG_f8J8Z.css` 80.27 kB, `dist/assets/index-C0PvqmfQ.js` 1,334.27 kB)

- [x] **STEP 3 — Phase 1.3: Batch Test Table (`Batch QA` tab)** — `[PASS]`
  - Added [`src/engine/batch.ts`](src/engine/batch.ts): `parseBatchInput` (plain URLs skipping `#`/blank lines, RFC-4180 CSV with quoted commas/escaped quotes/newlines/header detection, `MAX_BATCH_ROWS = 5000`, `MAX_BATCH_FILE_BYTES = 5 MB`, reserved optional `expectedUrl?`/`expectedStatus?` for STEP 4), `traceBatchRow`, `runBatchTraceChunked` (chunked `setTimeout(0)` runner with `AbortSignal` cancellation & progress callback), `filterBatchRows` + `getBatchFilterCounts` (`all`, `loops`, `chains`, `catch-all`, `passthrough`, `errors`), formula-safe `escapeCsvCell` + `exportBatchCsv` + `exportBatchJson`
  - Added [`src/components/BatchQAPanel.tsx`](src/components/BatchQAPanel.tsx): pure `#FFFFFF`/`#000000` flat hairline design, local CSV upload (5 MB guard, never uploaded), `Run Batch QA` / `Cancel` + live progress bar, filter pills with counts, horizontally scrollable table with clickable `Line X` jump pills, `Export CSV`/`Export JSON` (`Blob` + `revokeObjectURL`), calm empty state (never auto-loads demos)
  - Wired `'batch'` tab into `src/App.tsx`, `src/utils/share.ts` (`ShareableTab` + `isValidTab`), and `src/components/CommandPalette.tsx`
  - Tests: `npm test` — **12 test files passed (12), 173 tests passed (173)** (`3.13s`, including new `step3-batch.test.ts` with 10 tests)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2073` modules transformed, `9.45s`; `dist/index.html` 2.91 kB, `dist/assets/index-B1AYoAkk.css` 82.96 kB, `dist/assets/index-CHaguqY7.js` 1,354.31 kB)

- [x] **STEP 4 — Phase 1.4: Expected vs Actual** — `[PASS]`
  - Upgraded [`src/engine/batch.ts`](src/engine/batch.ts): header aliases (`expected_url`/`expectedUrl`/`expected_final_url`/`expected` & `expected_status`/`expectedStatus`/`status_expected`), positional 2–3 column CSV without header, fixed plain-URL query-comma detection (`/search?tags=a,b` no longer split), shared `evaluateExpectation` + `applyRowExpectation` (strips `#hash`, compares exact `pathname+search` for relative and `origin+pathname+search` for absolute), `'failed'` filter + `getBatchQaSummary`, and formula-safe `expected_url`/`expected_status`/`qa_result`/`diff` in CSV & JSON exports
  - Upgraded [`src/components/BatchQAPanel.tsx`](src/components/BatchQAPanel.tsx): inline editable `Expected URL` & `Code` inputs (smooth draft state, edits target full `rows` index so filtering never loses changes), `PASS`/`FAIL`/`—` badge column, mismatch diff beneath failed expectations, `Failed` filter pill with count, `X passed · Y failed` summary pill, and optional CSV format hint placeholder
  - Tests: `npm test` — **13 test files passed (13), 180 tests passed (180)** (`3.07s`, including new `step4-expected.test.ts` with 7 tests)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2073` modules transformed, `8.28s`; `dist/index.html` 2.91 kB, `dist/assets/index-VSwx6m77.css` 83.06 kB, `dist/assets/index-BqxW4uw5.js` 1,359.84 kB)

- [x] **STEP 5 — Phase 1.2: One-Click Fixes with Diff Preview** — `[PASS]`
  - Added [`src/engine/fixes.ts`](src/engine/fixes.ts): pure, line-aware `suggestFixes(...)` covering `flatten-chain`, `break-loop`, `hoist-shadowed`, `trailing-slash-twin`, and `toggle-status` (explicit Next.js `308`/`307` explanation note per `AGENTS.md`). Every `canApply: true` fix is re-parsed via `parseConfig` to guarantee zero new syntax errors; Vercel JSON/Next.js syntax keeps `canApply: false` with copyable snippets where comments or multi-line reordering would risk corruption. Includes `beforeTrace` / `afterTrace` simulation for every fix.
  - Updated [`src/components/DiagnosticsPanel.tsx`](src/components/DiagnosticsPanel.tsx) & `src/App.tsx`: added `Preview fix` pills on diagnostic cards + `Quick Fixes` section (even on healthy configs) + top-level React Portal `FixPreviewModal` (`document.body`, `z-[110]`, Escape/outside-click close, pure `#FFFFFF`/`#000000` card) displaying before→after diff, simulated trace preview, `Copy Snippet`, and explicit `Apply Fix` (clears stale `#share=` hash on apply).
  - Tests: `npm test` — **14 test files passed (14), 187 tests passed (187)** (`3.80s`, including new `step5-fixes.test.ts` with 7 tests)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2074` modules transformed, `9.50s`; `dist/index.html` 2.91 kB, `dist/assets/index-CBBT31tn.css` 83.93 kB, `dist/assets/index-CZFQqKbk.js` 1,378.81 kB)

- [x] **STEP 6 — Phase 2: Migration Safety Score & Report** — `[PASS]`
  - Added [`src/engine/report.ts`](src/engine/report.ts): transparent `0–100` `buildSafetyReport(...)` with capped deductions (`infinite-loop`, `open-redirect`, `duplicate-rule`, `shadowed-rule`, `parse-error`/regex/invalid-status, `redirect-chain`, `catch-all-risk`/soft-404, `status-code-risk`), exact `A`–`F` grade, counts breakdown, plain-English client summary, line-numbered findings, and sanitized `exportReportMarkdown(...)` (escapes `<`, `>`, backticks, pipes).
  - Added [`src/components/SafetyReportPanel.tsx`](src/components/SafetyReportPanel.tsx): pure `#FFFFFF`/`#000000` flat hairline UI, semantic score ring/grade badge, visible `Point Deductions` table (`100 - sum = score`), clickable `Line X` finding rows, `Copy Share Link` (persists `tab: 'report'`), `Download Markdown`, `Print / Save PDF` (`@media print` in `src/index.css` prints only `[data-safety-report-printable]` on clean white), and honest empty state when `ruleCount === 0`.
  - Wired `'report'` tab into `src/App.tsx`, `src/utils/share.ts` (`ShareableTab` + `isValidTab`), and `src/components/CommandPalette.tsx`.
  - Tests: `npm test` — **15 test files passed (15), 194 tests passed (194)** (`4.97s`, including new `step6-report.test.ts` with 7 tests)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2076` modules transformed, `10.98s`; `dist/index.html` 2.91 kB, `dist/assets/index-Cdv7c0sx.css` 85.59 kB, `dist/assets/index-vTzKC4Nd.js` 1,396.91 kB)

- [x] **STEP 7 — Phase 3: Live Check (Safe Server-Side Trace vs Local)** — `[PASS]`
  - Added zero-dependency [`probe.mjs`](probe.mjs) (`node:http`, `node:https`, `node:dns/promises`, `node:net`): `isBlockedIp` (all IPv4/IPv6 private, loopback, CGNAT, link-local, metadata, reserved, multicast, NAT64, 6to4, dotted & hex IPv4-mapped `::ffff:`), `validateProbeTarget` (per-hop scheme/port/credential/control-char-before-trim/hostname/DNS validation), pinned IP DNS lookup callback (prevents DNS rebinding), header-only `HEAD` (`GET` retry only on `405`, immediate `res.destroy()`), manual redirects (`maxHops = 10`, loop detection, `5s`/`12s` timeouts), and sliding-window `createRateLimiter` (`15` req / `60s`).
  - Wired `POST /api/probe` into [`server.mjs`](server.mjs) (max `4 KB` body → `413`, `429` + `Retry-After`, `SECURITY_HEADERS`, `Cache-Control: no-store`, static/SPA routes untouched).
  - Added [`src/engine/liveDiff.ts`](src/engine/liveDiff.ts) (`diffLiveVsLocal`: `http-to-https`, `www-redirect`, `trailing-slash`, `cdn-extra-hop`, `status-mismatch`, `final-url-mismatch`) + [`src/components/LiveProbePanel.tsx`](src/components/LiveProbePanel.tsx) (pure `#FFFFFF`/`#000000` UI, graceful static/offline fallback notice, side-by-side Local vs Live chains + diff badges). Wired `'live'` tab into `src/App.tsx`, `src/utils/share.ts`, and `src/components/CommandPalette.tsx`.
  - Syntax check: `node --check server.mjs probe.mjs` — **exit 0**
  - Tests: `npm test` — **16 test files passed (16), 203 tests passed (203)** (`4.49s`, including new `step7-probe.test.ts` with 9 tests + `probe.d.ts`)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2078` modules transformed, `11.69s`; `dist/index.html` 2.91 kB, `dist/assets/index-B0TyHoYO.css` 86.12 kB, `dist/assets/index-CWAM2nmt.js` 1,411.05 kB)

- [x] **STEP 8 — Phase 4: Extra Formats (Canonical Rule AST)** — `[PASS]`
  - Added [`src/engine/canonicalAst.ts`](src/engine/canonicalAst.ts): `CanonicalRule` AST, `rulesToCanonicalAst`, `canonicalAstToRules`, `parseExtendedFormat`, `translateWithCanonicalAst`, and pure zero-dependency parsers + serializers for Apache `.htaccess` (`Redirect`, `RedirectMatch`, `RewriteCond`, `RewriteRule`), Cloudflare Bulk Redirects CSV, Shopify CSV, and WordPress Redirection CSV. Reuses formula-safe `escapeCsvCell` on all CSV exports, emits line-numbered lossy-conversion notes (`Line X:`), delegates core↔core to `translateConfig`, and preserves Next.js `308`/`307` accuracy.
  - Updated [`src/components/TranslatorView.tsx`](src/components/TranslatorView.tsx): added opt-in `More Formats` target selector row + collapsible `Import Extra Format` drawer (core 4 platforms, top tab bar, and `#share=` schema untouched).
  - Tests: `npm test` — **17 test files passed (17), 209 tests passed (209)** (`4.71s`, including new `step8-formats.test.ts` with 6 tests)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2079` modules transformed, `9.43s`; `dist/index.html` 2.91 kB, `dist/assets/index-qebzGvZB.css` 86.17 kB, `dist/assets/index-BxnO1PHQ.js` 1,426.70 kB)

- [x] **STEP 9 — Phase 5: Tier Architecture Hooks, `ROADMAP_TIERS.md` & Final Polish** — `[PASS]`
  - Added [`src/engine/entitlements.ts`](src/engine/entitlements.ts): pure zero-UI `PlanTier` (`free | pro | agency`), `FeatureKey`, `TIER_CATALOG`, and `canUseFeature(feature, ctx?)` with default open policy (`enforceTiers: false` — ALL current client features are 100% free and unlocked; zero paywalls, login screens, or hardcoded secrets).
  - Added [`ROADMAP_TIERS.md`](ROADMAP_TIERS.md) documenting the Free / Pro / Agency roadmap, entitlement architecture hooks, and server-side future billing integration path.
  - Folded in 3 verifier polish notes:
    1. [`probe.mjs`](probe.mjs): blocks deprecated IPv4-compatible IPv6 (`::0.0.0.0/96`, e.g. `::127.0.0.1`, `::7f00:1`).
    2. [`src/components/LiveProbePanel.tsx`](src/components/LiveProbePanel.tsx): uses `prevInitialUrlRef` so clearing input never snaps back while `initialUrl` is unchanged.
    3. [`src/components/TranslatorView.tsx`](src/components/TranslatorView.tsx): appends line-numbered `importedResult.errors` messages to `notes` so `lossyCount` and visible notes always agree.
  - Syntax check: `node --check server.mjs probe.mjs` — **exit 0**
  - Tests: `npm test` — **18 test files passed (18), 212 tests passed (212)** (`6.39s`, including new `step9-tiers.test.ts` with 3 tests)
  - Build: `npm run build` — **exit 0** (`tsc -b && vite build`, `2079` modules transformed, `9.30s`; `dist/index.html` 2.91 kB, `dist/assets/index-qebzGvZB.css` 86.17 kB, `dist/assets/index-B7wR6Zdn.js` 1,426.79 kB)

---

**All 9 roadmap steps (`STEP 1` – `STEP 9`) are `[PASS]` on branch `preview/steps-1-9`.**
`main` untouched; zero auto-redeploys to `https://routetrace.cloud.run`.

---

## Final End-to-End Audit Table

Verified on branch `preview/steps-1-9` (syntax check, `npm test` **19 files / 227 tests passed**, `npm run build` **exit 0**, `dist/assets/index-Dgghbdmb.js` `1,432.30 kB`).

| Item | Status | Evidence |
| --- | --- | --- |
| **G1 — Pure `#000000` Dark / `#FFFFFF` Light Theme** | `PASS` | CSS variables & surface classes preserved in `src/index.css`; `@media print` forces light-mode tokens so dark-mode PDF prints stay crisp dark-on-white without gray fog or white bleed. |
| **G2 — Empty Fresh `/` Without `#share=` & `#share=` Skips Intro** | `PASS` | Workbench launch/fresh `/` invariants untouched (`0` rules, `0` error badges, empty URL input; `Samples` strictly opt-in; `#share=` bypasses Intro). |
| **G3 — `Samples` Portal Above Tabs & Mobile Responsiveness** | `PASS` | Portal overlay untouched; `UrlTesterBar.tsx` now renders full `<X> redirect(s) + <Y> rewrite(s) = <Z> step(s)` on `sm:+` and compact `${r}R + ${rw}RW = ${s}` on `<640px` with zero overflow. |
| **G4 — Next.js `308`/`307` Status-Code Accuracy & Zero Auto-Redeploy** | `PASS` | `permanent: true` → `308`, `permanent: false` → `307` preserved across translator, fixes, report, and AST; `main` untouched, zero Cloud Run redeploys. |
| **Step 1 — Phase 0 Trust Fixes (Matcher / Translator / UI)** | `FIXED` | `src/engine/matcher.ts`: rejects dangerous URI schemes (`javascript:`, `data:`, `vbscript:`, `file:`) inertly with clear warning. `src/engine/translator.ts`: Nginx→Netlify bare `proxy_pass` (no trailing slash) preserves location prefix (`/api/*  https://api.example.com/api/:splat  200`); added Next.js `afterFiles` phase lossy note. `translator.test.ts` & `audit-fixes.test.ts` pass. |
| **Step 2 — "Why" Explanations & Redirect Replay** | `FIXED` | `src/engine/replay.ts`: excludes exact Nginx `location = /` from `Catch-all`; replaces 0-based `Step 0` loop wording with `initial URL`; omits `Query preserved` badge on `passthrough` hops. `src/components/TraceWaterfall.tsx`: `OutcomeBanner` (`final-match`) shows `Catch-all only` heading when `trace.isCatchAllMatch` is true. `step2-replay.test.ts` & `audit-fixes.test.ts` pass. |
| **Step 3 — Batch QA (`Batch QAPanel`)** | `FIXED` | `src/engine/batch.ts`: `parseCsvRecords` no longer counts blank or `#` comment lines toward `MAX_BATCH_ROWS` so leading comments never truncate tail rows. `audit-fixes.test.ts` verifies full `MAX_BATCH_ROWS` retention. |
| **Step 4 — Expected vs Actual QA** | `FIXED` | `src/engine/batch.ts`: headerless mixed pastes evaluate `lineLooksCsv` per-line so plain query-comma URLs (e.g. `/search?tags=a,b`) are never split at the query comma while CSV rows still parse. `audit-fixes.test.ts` passes. |
| **Step 5 — Safe One-Click Fixes** | `FIXED` | `src/engine/fixes.ts`: `flatten-chain` keeps wildcard/param/regex/query chains and Vercel/Next.js `canApply: false`, preserves Netlify trailing comments/conditions; `trailing-slash-twin` maps Nginx `308` → `permanent`, regex-escapes literal dots/metacharacters, tracks generated twins to avoid duplicates; `hoist-shadowed` guards Nginx `location` block boundaries (`canApply: false`); `toggle-status` matches single-quoted and double-quoted `permanent`. `audit-fixes.test.ts` passes. |
| **Step 6 — Migration Safety Score, Report & PDF Print** | `FIXED` | `src/engine/report.ts`: fixed Next.js `/room-301` false positive (checks `statusCode`/explicit `statusCode:` rather than path text), aligned deduction `count` with unique lines, escaped `\`, `[`, `]` in `sanitizeMdText`. `src/components/SafetyReportPanel.tsx`: displays `(clamped 0–100)` when raw deductions > 100. `src/index.css` & `src/App.tsx`: fixed multi-page `@media print` clipping with `position: static`, `overflow: visible`, `height: auto`, `display: none` chrome hiding, and light-mode print tokens. |
| **Step 7 — SSRF-Hardened `/api/probe` & Live vs Local Diff** | `FIXED` | `probe.mjs`: preserves raw `rawUrl` before `validateProbeTarget` so CRLF (`\r\n`) is rejected pre-trim in both `validateProbeTarget` and `probeUrlChain`; blocks `64:ff9b:1::/48`, `100::/64`, `2001::/32`, `::ffff:0:0:0/96`; strips trailing dot from TLS `servername` (RFC 6066). `server.mjs`: pauses `req` on `413`, destroys on `res` `finish`/`close` with `Connection: close`. `LiveProbePanel.tsx`: surfaces `data.error` on HTTP `200` partial responses while rendering partial hops. `liveDiff.ts`: skips false `cdn-extra-hop` on `external-redirect`, evaluates `http-to-https` independently from `trailing-slash`. |
| **Step 8 — Canonical Rule AST & Extra Formats** | `FIXED` | `src/engine/canonicalAst.ts`: `RedirectMatch` allows 3 tokens for `410`/`gone`; `serializeHtaccess` emits valid `RewriteRule ... [R=<status>,L]` or commented unsupported note instead of invalid `Redirect 404`; `parseCloudflareCsv` checks `idx !== -1` (no `Math.max`); `serializeCloudflareCsv` emits lossy note for dropped conditions; `parseWordPressCsv` allows empty target for `410`; `parseCsvRows` tracks bare `\r` inside quotes. `src/components/TranslatorView.tsx`: plain/htaccess tokenization, counts `importedResult.notes` in `lossyCount`, lists multiple parse errors. |
| **Step 9 — Tier Architecture Hooks & `ROADMAP_TIERS.md`** | `PASS` | All tier features remain unlocked (`enforceTiers: false`); zero paywalls, login screens, or hardcoded secrets; `step9-tiers.test.ts` (3/3) passes. |
| **`npm audit` (Dependency Security)** | `PARTIAL` | **0 runtime vulnerabilities; 3 dev-only vulnerabilities** (`vitest` critical direct, `tinypool` critical transitive, `@vitest/mocker` moderate transitive). Available fix requires semver-major upgrade `vitest@5.1.2` (`isSemVerMajor: true`); intentionally NOT applied via blind `npm audit fix --force` and `package.json`/`package-lock.json` left untouched. |

