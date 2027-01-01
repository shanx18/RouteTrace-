import { describe, expect, it } from 'vitest';
import { analyzeConfig } from '../analyzer';
import { suggestFixes } from '../fixes';
import { parseConfig } from '../parsers';

function runPipeline(platform: 'netlify' | 'vercel' | 'nextjs' | 'nginx', config: string, sampleUrl?: string) {
  const parseResult = parseConfig(platform, config);
  const diagnostics = analyzeConfig(parseResult);
  const fixes = suggestFixes(platform, config, parseResult, diagnostics, sampleUrl);
  return { parseResult, diagnostics, fixes };
}

describe('STEP 5: Safe One-Click Fixes with Diff & Trace Preview', () => {
  it('flattens a 3-hop Netlify redirect chain and reduces trace steps', () => {
    const config = [
      '/a /b 301',
      '/b /c 301',
      '/c /d 302',
    ].join('\n');

    const { parseResult, fixes } = runPipeline('netlify', config);
    const flatten = fixes.find((f) => f.kind === 'flatten-chain' && f.title.includes('line 1'));

    expect(flatten).toBeDefined();
    expect(flatten!.canApply).toBe(true);
    expect(flatten!.nextConfig).toContain('/a /d 301');
    expect(flatten!.beforeTrace.totalSteps).toBeGreaterThan(flatten!.afterTrace.totalSteps);
    expect(flatten!.afterTrace.finalUrl).toBe('/d');

    const reparsed = parseConfig('netlify', flatten!.nextConfig!);
    expect(reparsed.errors.length).toBeLessThanOrEqual(parseResult.errors.length);
  });

  it('breaks a Netlify 2-rule infinite loop by commenting out the offending line', () => {
    const config = [
      '/loop-a /loop-b 301',
      '/loop-b /loop-a 301',
    ].join('\n');

    const { parseResult, fixes } = runPipeline('netlify', config);
    const breakLoop = fixes.find((f) => f.kind === 'break-loop');

    expect(breakLoop).toBeDefined();
    expect(breakLoop!.canApply).toBe(true);
    expect(breakLoop!.after).toContain('# [RouteTrace fix]');
    expect(breakLoop!.beforeTrace.outcome).toBe('loop');
    expect(breakLoop!.afterTrace.outcome).not.toBe('loop');

    const reparsed = parseConfig('netlify', breakLoop!.nextConfig!);
    expect(reparsed.errors.length).toBeLessThanOrEqual(parseResult.errors.length);
  });

  it('breaks an Nginx self-loop cleanly and keeps syntax valid', () => {
    const config = 'rewrite ^/self$ /self permanent;';
    const { parseResult, fixes } = runPipeline('nginx', config, '/self');
    const breakLoop = fixes.find((f) => f.kind === 'break-loop');

    expect(breakLoop).toBeDefined();
    expect(breakLoop!.canApply).toBe(true);
    expect(breakLoop!.after).toContain('# [RouteTrace fix]');
    expect(breakLoop!.beforeTrace.outcome).toBe('loop');
    expect(breakLoop!.afterTrace.outcome).not.toBe('loop');

    const reparsed = parseConfig('nginx', breakLoop!.nextConfig!);
    expect(reparsed.errors.length).toBeLessThanOrEqual(parseResult.errors.length);
  });

  it('does not inject invalid # comments into Vercel JSON when breaking a loop', () => {
    const config = JSON.stringify(
      {
        redirects: [
          { source: '/a', destination: '/b', permanent: true },
          { source: '/b', destination: '/a', permanent: true },
        ],
      },
      null,
      2,
    );

    const { fixes } = runPipeline('vercel', config);
    const breakLoop = fixes.find((f) => f.kind === 'break-loop');

    expect(breakLoop).toBeDefined();
    expect(breakLoop!.canApply).toBe(false);
    expect(breakLoop!.nextConfig).toBeNull();
    expect(breakLoop!.snippet.length).toBeGreaterThan(0);
  });

  it('hoists a shadowed specific Netlify rule above a /* catch-all rule', () => {
    const config = [
      '/* /index.html 200',
      '/pricing /plans 301',
    ].join('\n');

    const { parseResult, fixes } = runPipeline('netlify', config);
    const hoist = fixes.find((f) => f.kind === 'hoist-shadowed');

    expect(hoist).toBeDefined();
    expect(hoist!.canApply).toBe(true);
    expect(hoist!.beforeTrace.isCatchAllMatch).toBe(true);
    expect(hoist!.afterTrace.isCatchAllMatch).toBe(false);
    expect(hoist!.afterTrace.hops[0].outputUrl).toBe('/plans');

    const reparsed = parseConfig('netlify', hoist!.nextConfig!);
    expect(reparsed.errors.length).toBeLessThanOrEqual(parseResult.errors.length);
  });

  it('adds a trailing-slash twin rule and simulates matching the twin URL', () => {
    const config = '/about /team 301';
    const { parseResult, fixes } = runPipeline('netlify', config);
    const twin = fixes.find((f) => f.kind === 'trailing-slash-twin');

    expect(twin).toBeDefined();
    expect(twin!.canApply).toBe(true);
    expect(twin!.previewUrl).toBe('/about/');
    expect(twin!.afterTrace.finalUrl).toBe('/team');
    expect(twin!.nextConfig).toContain('/about/ /team 301');

    const reparsed = parseConfig('netlify', twin!.nextConfig!);
    expect(reparsed.errors.length).toBeLessThanOrEqual(parseResult.errors.length);
    expect(reparsed.rules.map((r) => r.source)).toEqual(['/about', '/about/']);
  });

  it('toggles status codes across Netlify (301↔302), Nginx (permanent↔redirect), and Next.js (308/307 note)', () => {
    const netlify = runPipeline('netlify', '/old /new 301');
    const netlifyToggle = netlify.fixes.find((f) => f.kind === 'toggle-status');
    expect(netlifyToggle).toBeDefined();
    expect(netlifyToggle!.canApply).toBe(true);
    expect(netlifyToggle!.nextConfig).toContain('/old /new 302');

    const nginx = runPipeline('nginx', 'rewrite ^/old$ /new permanent;');
    const nginxToggle = nginx.fixes.find((f) => f.kind === 'toggle-status');
    expect(nginxToggle).toBeDefined();
    expect(nginxToggle!.canApply).toBe(true);
    expect(nginxToggle!.nextConfig).toContain('redirect;');

    const nextConfig = [
      'module.exports = {',
      '  async redirects() {',
      '    return [',
      '      {',
      "        source: '/old',",
      "        destination: '/new',",
      '        permanent: true,',
      '      },',
      '    ];',
      '  },',
      '};',
    ].join('\n');
    const nextjs = runPipeline('nextjs', nextConfig);
    const nextToggle = nextjs.fixes.find((f) => f.kind === 'toggle-status');
    expect(nextToggle).toBeDefined();
    expect(nextToggle!.canApply).toBe(true);
    expect(nextToggle!.nextConfig).toContain('permanent: false');
    expect(nextToggle!.explanation).toContain('308');
    expect(nextToggle!.explanation).toContain('307');

    // Every canApply fix must re-parse cleanly with zero new errors
    for (const [platform, result] of [
      ['netlify', netlify],
      ['nginx', nginx],
      ['nextjs', nextjs],
    ] as const) {
      for (const fix of result.fixes) {
        if (fix.canApply) {
          expect(fix.nextConfig).not.toBeNull();
          const verified = parseConfig(platform, fix.nextConfig!);
          expect(verified.errors.length).toBeLessThanOrEqual(result.parseResult.errors.length);
        }
      }
    }
  });
});
