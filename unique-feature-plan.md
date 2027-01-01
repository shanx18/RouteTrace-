# RouteTrace — Unique Feature Plan

## Positioning
RouteTrace is not another redirect generator.
RouteTrace is a redirect debugger:
"Paste your broken redirect config. See exactly why a URL goes wrong. Click the line. Fix it. Share the debug link."

## Phase 0 — Fix trust bugs first
1. Fix Nginx proxy_pass path joining: /api/health must proxy to /health, not drop the segment.
2. Normalise or warn on scheme-less host input like myapp.com/blog/old-post.
3. Show a note when a hash fragment is ignored: hashes are not sent to the server.
4. Align hop wording: "3 redirects + 1 rewrite = 4 steps" everywhere.
5. Label catch-all-only results as "Catch-all only" instead of "Clean Match".
6. Fix Samples menu layering at narrow widths.
7. Clear or update stale #share= hash after state changes.
8. Add a distinct flash highlight for Diagnostics line jumps.
9. Preserve active Inspector tab and Translator target in share links.
10. Remove excessive blank lines from generated Nginx output.
11. Preserve status codes correctly in translation, e.g. 301 should not silently become permanent:false without a note.

## Phase 1 — Make it a debugger, not a tester
### 1. Why did this URL go here?
For every trace, show:
- matched rule and line
- rules that almost matched
- why they did not match: case, trailing slash, double slash, query, hash, shadowed by earlier rule, catch-all only
- final result type: redirect, rewrite, proxy, passthrough, loop, catch-all fallback

### 2. One-click fixes
- Flatten chain A -> B -> C into A -> C
- Break loop by disabling/commenting one rule, with preview
- Move shadowed specific rule above broad rule
- Add trailing-slash twin rule
- Convert temporary/permanent status with explanation
- Show diff before applying any fix

### 3. Batch test table
- Paste many URLs or upload CSV
- Columns: input, final, status, hops, matched line, result type, warning
- Filter: loops, chains, catch-all only, passthrough, errors
- Export CSV/JSON report

### 4. Expected vs actual
User can add expected final URL/status per test.
RouteTrace marks pass/fail.
This turns it into a migration QA tool.

## Phase 2 — Migration safety report
- Score config health 0-100
- Count loops, chains, shadowed rules, open redirects, catch-all masking, soft-404 risk, status-code risks
- Plain-English summary for clients/managers
- Shareable report link
- Download PDF/Markdown report

## Phase 3 — Live check
- Trace a deployed URL server-side safely
- Compare live chain vs local simulated chain
- Highlight mismatch: deployed config differs, CDN rule, trailing-slash redirect, http->https, www/non-www
- Block private/internal addresses and limit hops

## Phase 4 — More formats
Add Apache .htaccess, Cloudflare Pages/Bulk Redirects, Shopify CSV, WordPress Redirection CSV.
Keep one canonical rule model internally.
Every translation must show lossy-conversion notes with line numbers.

## Phase 5 — Team / monetisation
Free:
- single trace, samples, diagnostics, translator, share link
Pro:
- batch tests, CSV import/export, saved projects, migration reports, live checks, GitHub import, PR diff check
Agency:
- client reports, white-label PDF, multiple projects, API/CLI

## Killer feature idea
"Redirect Replay"
Paste a config and a failing URL. RouteTrace replays the request step by step like a debugger:
Step 1 matched line 5 because...
Step 2 query preserved...
Step 3 catch-all masked the missing page...
Then it suggests the smallest fix and shows the before/after trace.

## Build order for Antigravity/OpenCode
1. Phase 0 bug fixes + tests
2. Why-matched / why-not-matched explanations
3. Batch test table
4. Expected vs actual
5. One-click flatten chain with diff preview
6. Migration safety score/report
7. Live check
8. Extra formats

## First prompt to paste
Fix RouteTrace trust bugs first. Do not add new features yet.
1. Fix Nginx proxy_pass path joining so /api/health proxies to /health.
2. Normalise or warn on scheme-less host-like URL input.
3. Show a note when hash fragments are ignored.
4. Align hop wording as redirects + rewrites = steps.
5. Label catch-all-only results clearly instead of Clean Match.
6. Fix Samples menu overlap at narrow widths.
7. Clear/update stale #share= hash after state changes.
8. Add a distinct flash highlight for Diagnostics line jumps.
9. Preserve active Inspector tab and Translator target in share links.
10. Remove excessive blank lines from generated Nginx output.
Add tests for each fix. First show me your plan and files you will change. Build only after I approve.
