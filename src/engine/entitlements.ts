export type PlanTier = 'free' | 'pro' | 'agency';

export type FeatureKey =
  | 'single-trace'
  | 'samples'
  | 'diagnostics'
  | 'translator'
  | 'share-link'
  | 'replay'
  | 'batch-qa'
  | 'csv-export'
  | 'expected-vs-actual'
  | 'safe-fixes'
  | 'safety-report'
  | 'live-probe'
  | 'extra-formats'
  | 'github-import'
  | 'pr-diff-check'
  | 'saved-projects'
  | 'white-label-pdf'
  | 'api-cli';

export interface TierDefinition {
  id: PlanTier;
  label: string;
  description: string;
  features: readonly FeatureKey[];
}

export interface EntitlementContext {
  tier?: PlanTier;
  /**
   * Default `false`: RouteTrace keeps all current client features free and
   * unlocked. Set `true` only when integrating real server-verified billing.
   */
  enforceTiers?: boolean;
}

const FREE_FEATURES: readonly FeatureKey[] = [
  'single-trace',
  'samples',
  'diagnostics',
  'translator',
  'share-link',
  'replay',
];

const PRO_FEATURES: readonly FeatureKey[] = [
  ...FREE_FEATURES,
  'batch-qa',
  'csv-export',
  'expected-vs-actual',
  'safe-fixes',
  'safety-report',
  'live-probe',
  'extra-formats',
  'github-import',
  'pr-diff-check',
  'saved-projects',
];

const AGENCY_FEATURES: readonly FeatureKey[] = [
  ...PRO_FEATURES,
  'white-label-pdf',
  'api-cli',
];

export const TIER_CATALOG: Record<PlanTier, TierDefinition> = {
  free: {
    id: 'free',
    label: 'Free',
    description: 'Core single-URL debugger, Replay, Diagnostics, Translator, and share links.',
    features: FREE_FEATURES,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    description: 'Migration QA workflows: Batch QA, Expected vs Actual, safe fixes, reports, live checks, and extra formats.',
    features: PRO_FEATURES,
  },
  agency: {
    id: 'agency',
    label: 'Agency',
    description: 'Client reporting, white-label PDF exports, multi-project workspaces, and API/CLI access.',
    features: AGENCY_FEATURES,
  },
};

export const ALL_FEATURE_KEYS: readonly FeatureKey[] = AGENCY_FEATURES;

const FEATURE_SETS: Record<PlanTier, ReadonlySet<FeatureKey>> = {
  free: new Set(FREE_FEATURES),
  pro: new Set(PRO_FEATURES),
  agency: new Set(AGENCY_FEATURES),
};

/**
 * Pure architecture hook for checking future plan entitlements.
 *
 * By default (`enforceTiers` omitted or `false`), EVERY feature returns `true`
 * so zero client features are paywalled or locked today.
 */
export function canUseFeature(
  feature: FeatureKey,
  ctx: EntitlementContext = {},
): boolean {
  if (!ctx.enforceTiers) {
    return true;
  }
  const tier: PlanTier = ctx.tier ?? 'free';
  return FEATURE_SETS[tier].has(feature);
}
