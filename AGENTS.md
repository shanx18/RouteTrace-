# RouteTrace Project Rules

- Design spec & Intro Page source of truth: @DESIGN.md
- Full feature roadmap (build strictly one step at a time): @unique-feature-plan.md
- Conflict rule: `@DESIGN.md` overrides older visual/theme notes, and Next.js status-code accuracy (`permanent: true` -> HTTP 308, `permanent: false` -> HTTP 307) overrides any raw `301 -> permanent: false` note in `@unique-feature-plan.md`.
- Always keep strict pure `#000000` Dark Mode and pure `#FFFFFF` Light Mode (zero gray fog or white bleed).
- Fresh loads of `/` without a `#share=` hash must start empty (`0` rules, `0` error badges, empty URL input; `Samples` strictly opt-in). Opening `#share=` links skips the Intro Page directly to the Workbench.
- Render dropdowns/sheets like `Samples` through a top-level portal/overlay above the platform tab bar so nothing overlaps on mobile (`360px`–`430px`).
- Never auto-redeploy to `https://routetrace.cloud.run` or create a second Cloud Run service without explicit approval.
- Run `npm test` and `npm run build` after every approved code step before reporting completion.

Read @unique-feature-plan.md in the root folder (and @DESIGN.md if present in the repo) and use it as the roadmap to upgrade RouteTrace into a complete redirect debugger:
"Paste your broken redirect config. See exactly why a URL goes wrong. Click the line. Fix it. Share the debug link."

STRICT WORKFLOW RULES:
- Work step by step in the EXACT build order below. Do NOT try to implement all phases in one giant edit.
- First inspect the repository and show me your plan for STEP 1 (Phase 0) only, listing every file you will edit or create. Wait for my approval before modifying code.
- After I approve a step, implement ONLY that step, add Vitest unit tests, run `npm test` and `npm run build`, fix any errors, report the exact results and modified files, and STOP to ask for approval before starting the next step.
- Do NOT deploy or redeploy to Google Cloud Run (`https://routetrace.cloud.run`), do NOT force-push Git, and do NOT invent mock/fake backend secrets or fake authentication walls.
- Design invariants across every step:
  - Keep strict pure `#000000` Dark Mode and pure `#FFFFFF` Light Mode (zero gray fog or white bleed).
  - Never auto-load default demo links or sample rules on a fresh load without a `#share=` hash (`0` rules, `0` badges, empty URL input). Keep `Samples` strictly opt-in.
  - Render popovers/menus like `Samples` via a top-level portal/overlay above the platform tab bar with zero mobile overlap.
  - Keep the Inspector visible on desktop and reachable via the `Editor | Inspector` toggle on mobile (`360px`–`430px`) with zero horizontal overflow or input clipping.
  - If `@DESIGN.md` exists, preserve its exact typography, Intro Page, and Apple/Clienter pill button styles (and auto-skip the Intro Page when opening a `#share=` link).

COMPLETE FEATURE ROADMAP TO BUILD (IN ORDER):

STEP 1 — Phase 0: Fix Trust, Logic & UI Bugs First (+ Vitest tests)
1. Fix Nginx `proxy_pass` path joining so `/api/health` proxies to `/health` properly (never drop segments or emit broken `$1` in prefix locations).
2. Normalize or warn on scheme-less host input (e.g., `myapp.com/blog/old-post`).
3. Show a clear note when a URL hash fragment (`#...`) is ignored because browsers do not send hashes to the server.
4. Align hop wording everywhere as `<X> redirects + <Y> rewrite(s) = <Z> steps`.
5. Label wildcard/catch-all-only matches as `Catch-all only` instead of `Clean Match`.
6. Fix `Samples` menu overlap/z-index at narrow widths using a portal/fixed overlay.
7. Clear or update stale `#share=` URL hash after user edits state.
8. Add a distinct temporary flash highlight for Diagnostics jump-to-line actions.
9. Preserve active Inspector tab and Translator target inside `#share=` links.
10. Remove excessive blank lines from generated Nginx output.
11. Preserve HTTP status codes faithfully in translation:
    - Do NOT silently turn `301` into `permanent: false`.
    - Note accurately that in Next.js `permanent: true` emits `308` and `permanent: false` emits `307`; preserve explicit `statusCode` where supported or emit a clear lossy-conversion note.
12. Also fix these related engine trust issues while in Phase 0:
    - Translate SPA catch-alls (`/* /index.html 200`) to `location / { try_files $uri $uri/ /index.html; }` in Nginx instead of server-level `rewrite ... break;` hijacking `/api/`.
    - Flag or convert Nginx -> Netlify regex character classes (`[a-z]+`, `[0-9]+`) and `$1`/`$2` backreferences with a clear note instead of emitting invalid `_redirects` syntax.
    - Mark ALL participating lines in a multi-rule Nginx redirect loop (e.g., both `/login` and `/signin`).
    - Flag or emit `200!` for Next.js `beforeFiles` rewrites translated to Netlify instead of claiming `100% Fidelity`.
    - Show a concise formatted summary (`source -> destination (status)`) in Hop Waterfall instead of raw `{` on multi-line JSON/TS rules.

Open <PREVIEW-URL> in your browser and perform a strict pre-redeploy QA audit of RouteTrace against our full planned build (Steps 1–9). Do NOT log into anything or enter personal/private data. Report PASS, PARTIAL, or FAIL with exact evidence for every single item:

1. Intro Page & Brand Polish (Step 1 / DESIGN.md):
   - Does opening `/` show the Clienter-inspired Intro Page first (headline, overlapping preview, 4-platform convergence diagram, sticky Act I-IV "How It Works" scrollytelling with "Skip demo", FAQ, final CTA)?
   - Are fonts clean (sans + italic serif pairing) and are buttons tactile, rounded, and consistently sized (no boxy mismatched buttons)?
   - Does the favicon/tab icon look sharp and branded?

2. Themes & Mobile Layout (Step 1):
   - Check pure `#000000` Dark Mode and pure `#FFFFFF` Light Mode (flag any gray fog, white bleed, or unreadable text).
   - Check narrow/mobile viewports if possible: click "Samples" and verify the Netlify / Vercel / Next.js / Nginx tab bar NEVER overlaps or bleeds through the menu text.
   - Confirm the GET URL input doesn't clip against the Run button and `Try:` pills stay on one clean row.

3. Clean Empty State & Phase 0 Trust Fixes (Step 1):
   - Click "Open Workbench" from the Intro Page (without clicking Samples). Confirm it starts EMPTY: `0` rules, `0` error badges, empty URL bar.
   - Load samples one by one and verify:
     - Scheme-less host input (e.g., `example.com/blog/old-post`) warns or normalizes cleanly.
     - Hash fragment (`#section`) shows a note that hashes are ignored by servers.
     - Hop wording uses `X redirects + Y rewrite(s) = Z steps`.
     - Wildcard-only match reads `Catch-all only`, not `Clean Match`.
     - Diagnostics line jump flashes the target line clearly.
     - Generated Nginx config has no excessive blank lines, handles `/api/health` proxy_pass properly, and uses `try_files` for SPA catch-all.
     - Next.js translation flags `permanent: true/false` (`308`/`307`) accurately and `beforeFiles` notes when converting to Netlify.
   - Click Share, edit the config, and verify whether the stale `#share=` hash updates/clears.
   - Open a copied `#share=` link in a NEW tab and verify it SKIPS the Intro Page and restores the platform, rules, URL, active Inspector tab, and Translator target.

4. Debugger Features (Steps 2–6):
   - Step 2: Does Trace & Hops explain "Why this URL went here" (`resultType`, matched line, almost-matched rules with exact miss reasons, step-by-step replay)?
   - Step 3 & 4: Open `Batch QA` tab, paste 5 test URLs (some with expected URL/status), verify table columns, filters, Pass/Fail badges, and CSV/JSON export controls.
   - Step 5: In Diagnostics, click a suggested fix and verify a BEFORE/AFTER diff preview (and trace preview) appears BEFORE applying.
   - Step 6: Open the Migration Safety Report and confirm a transparent 0–100 score, point deductions, plain-English summary, share link, and Markdown/PDF export exist.

5. Live Check, Extra Formats & Free Access (Steps 7–9):
   - Step 7: Is Live URL Check present? Test `https://httpbingo.org/redirect/3` (or note cleanly if `/api/probe` is disabled on a static preview) and confirm it does not crash. Check that private/internal URLs like `http://127.0.0.1` or `http://169.254.169.254` are rejected if Live Check is active.
   - Step 8: Verify Apache `.htaccess`, Cloudflare Bulk Redirects CSV, Shopify CSV, and WordPress Redirection CSV exist in the Translator/formats with conversion notes.
   - Step 9: Confirm ALL core features remain usable without any login wall, fake paywall, or broken buttons.

END WITH:
- A compact summary table (Step 1–9 -> PASS / PARTIAL / FAIL)
- Top bugs/mismatches to fix before approving Cloud Run redeploy
- Clear GO or NO-GO verdict for deploying https://route.cloud.run.
