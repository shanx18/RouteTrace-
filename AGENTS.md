# RouteTrace Project Rules

- Design spec & Intro Page source of truth: @DESIGN.md
- Full feature roadmap (build strictly one step at a time): @unique-feature-plan.md
- Conflict rule: `@DESIGN.md` overrides older visual/theme notes, and Next.js status-code accuracy (`permanent: true` -> HTTP 308, `permanent: false` -> HTTP 307) overrides any raw `301 -> permanent: false` note in `@unique-feature-plan.md`.
- Always keep strict pure `#000000` Dark Mode and pure `#FFFFFF` Light Mode (zero gray fog or white bleed).
- Fresh loads of `/` without a `#share=` hash must start empty (`0` rules, `0` error badges, empty URL input; `Samples` strictly opt-in). Opening `#share=` links skips the Intro Page directly to the Workbench.
- Render dropdowns/sheets like `Samples` through a top-level portal/overlay above the platform tab bar so nothing overlaps on mobile (`360px`–`430px`).
- Never auto-redeploy to `https://routetrace.cloud.run` or create a second Cloud Run service without explicit approval.
- Run `npm test` and `npm run build` after every approved code step before reporting completion.
