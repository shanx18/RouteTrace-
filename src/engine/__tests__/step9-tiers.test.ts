import { describe, expect, it } from 'vitest';
import {
  ALL_FEATURE_KEYS,
  canUseFeature,
  TIER_CATALOG,
} from '../entitlements';
import { isBlockedIp } from '../../../probe.mjs';

describe('STEP 9: Tier Architecture Hooks & Final Polish', () => {
  it('allows every feature by default (enforceTiers false / omitted — zero paywalls)', () => {
    for (const feature of ALL_FEATURE_KEYS) {
      expect(canUseFeature(feature), `Expected ${feature} unlocked by default`).toBe(true);
      expect(canUseFeature(feature, { tier: 'free', enforceTiers: false })).toBe(true);
    }
  });

  it('separates Free / Pro / Agency accurately when enforceTiers is explicitly true', () => {
    // Free tier includes core debugger only
    expect(canUseFeature('single-trace', { tier: 'free', enforceTiers: true })).toBe(true);
    expect(canUseFeature('replay', { tier: 'free', enforceTiers: true })).toBe(true);
    expect(canUseFeature('batch-qa', { tier: 'free', enforceTiers: true })).toBe(false);
    expect(canUseFeature('white-label-pdf', { tier: 'free', enforceTiers: true })).toBe(false);

    // Pro tier includes migration QA tools + Free features, excludes Agency-only
    expect(canUseFeature('single-trace', { tier: 'pro', enforceTiers: true })).toBe(true);
    expect(canUseFeature('batch-qa', { tier: 'pro', enforceTiers: true })).toBe(true);
    expect(canUseFeature('expected-vs-actual', { tier: 'pro', enforceTiers: true })).toBe(true);
    expect(canUseFeature('safe-fixes', { tier: 'pro', enforceTiers: true })).toBe(true);
    expect(canUseFeature('safety-report', { tier: 'pro', enforceTiers: true })).toBe(true);
    expect(canUseFeature('live-probe', { tier: 'pro', enforceTiers: true })).toBe(true);
    expect(canUseFeature('extra-formats', { tier: 'pro', enforceTiers: true })).toBe(true);
    expect(canUseFeature('white-label-pdf', { tier: 'pro', enforceTiers: true })).toBe(false);
    expect(canUseFeature('api-cli', { tier: 'pro', enforceTiers: true })).toBe(false);

    // Agency tier includes every single feature in catalog
    for (const feature of ALL_FEATURE_KEYS) {
      expect(canUseFeature(feature, { tier: 'agency', enforceTiers: true })).toBe(true);
    }

    expect(TIER_CATALOG.free.features.length).toBeLessThan(TIER_CATALOG.pro.features.length);
    expect(TIER_CATALOG.pro.features.length).toBeLessThan(TIER_CATALOG.agency.features.length);
  });

  it('blocks deprecated IPv4-compatible IPv6 addresses (::0.0.0.0/96)', () => {
    expect(isBlockedIp('::127.0.0.1')).toBe(true);
    expect(isBlockedIp('::169.254.169.254')).toBe(true);
    expect(isBlockedIp('::7f00:1')).toBe(true);
    expect(isBlockedIp('::93.184.216.34')).toBe(true);
  });
});
