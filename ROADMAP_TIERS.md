# RouteTrace — Tier & Packaging Roadmap

> **Current status:** ALL client features currently built in RouteTrace (Steps 1–8) are **100% free and unlocked** with zero paywalls, zero login screens, zero tracking, and zero hardcoded secrets.

## Planned Tiers (Aligned with `unique-feature-plan.md`)

| Tier | Intended Audience | Planned Features |
| --- | --- | --- |
| **Free** | Individual devs debugging a redirect rule | Single trace, opt-in samples, Redirect Replay, Diagnostics, Translator (core 4 platforms), shareable `#share=` links |
| **Pro** | Teams shipping site migrations | Batch QA, CSV/JSON formula-safe exports, Expected vs Actual QA, safe one-click fixes with diff preview, Migration Safety Report, server-side Live Check (`/api/probe`), extra formats (`.htaccess`, Cloudflare/Shopify/WordPress CSV), saved projects, GitHub import, PR diff check |
| **Agency** | Agencies & consultants auditing client sites | Everything in Pro + white-label PDF client reports, multi-project management, API / CLI automation |

## Architecture Hooks (`src/engine/entitlements.ts`)

[`src/engine/entitlements.ts`](src/engine/entitlements.ts) provides a pure, zero-UI entitlement contract so future auth/billing can plug in cleanly without touching core parser, matcher, analyzer, translator, replay, batch, report, or fix modules:

- **`PlanTier`**: `'free' | 'pro' | 'agency'`
- **`FeatureKey`**: strongly typed keys for every current and planned capability
- **`TIER_CATALOG`**: declarative mapping of each tier to its feature set
- **`canUseFeature(feature, ctx?)`**:
  - **Default open policy (`enforceTiers: false`)**: always returns `true`.
  - **Opt-in enforcement (`enforceTiers: true`)**: evaluates `TIER_CATALOG[ctx.tier ?? 'free']`.

## Integration Path for Future Billing / Auth

1. Verify user identity and active subscription **server-side** (never trust client-supplied tier claims or embed API keys in frontend bundles).
2. Return a signed session entitlement (`{ tier }`) from a dedicated backend endpoint.
3. Pass `{ tier, enforceTiers: true }` into `canUseFeature` only for gated **server-hosted** capabilities (e.g., saved cloud projects, GitHub PR automation, white-label exports, API/CLI quotas).
4. Keep local client-side debugging fast, private, and free.
