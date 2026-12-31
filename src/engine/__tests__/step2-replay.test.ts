import { describe, expect, it } from 'vitest';
import { buildReplaySteps } from '../replay';
import { traceUrl } from '../matcher';
import { parseNetlify as parseNetlifyConfig } from '../parsers/netlify';
import { parseNginx } from '../parsers/nginx';
import type { TraceResult } from '../types';

function parseNetlify(config: string) {
  return parseNetlifyConfig(config).rules;
}

describe('STEP 2: buildReplaySteps (Redirect Replay debugger narration)', () => {
  it('returns an empty array for traces with 0 hops', () => {
    const emptyTrace: TraceResult = {
      initialUrl: 'https://example.com/',
      finalUrl: 'https://example.com/',
      finalStatus: 200,
      outcome: 'passthrough',
      resultType: 'passthrough',
      matchedRule: null,
      nearMatches: [],
      hops: [],
      loopLines: [],
      totalRedirects: 0,
      totalRewrites: 0,
      totalSteps: 0,
      isCatchAllMatch: false,
      warnings: [],
      durationMs: 0,
    };

    expect(buildReplaySteps(emptyTrace)).toEqual([]);
  });

  it('narrates a single-hop redirect with line number and status code', () => {
    const rules = parseNetlify('/old /new 301');
    const trace = traceUrl('/old', rules);
    const steps = buildReplaySteps(trace);

    expect(steps.length).toBeGreaterThanOrEqual(1);
    expect(steps[0]).toMatchObject({
      stepNumber: 1,
      line: 1,
      statusCode: 301,
      kind: 'redirect',
    });
    expect(steps[0].explanation).toContain('Step 1 matched line 1');
    expect(steps[0].explanation).toContain('/old → /new');
    expect(steps[0].explanation).toContain('301');
  });

  it('narrates a multi-hop chain with preserved query parameters across steps', () => {
    const rules = parseNetlify(
      [
        '/old /mid 301',
        '/mid /final 302',
      ].join('\n'),
    );
    const trace = traceUrl('/old?ref=twitter', rules);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(3);
    expect(steps[0].line).toBe(1);
    expect(steps[0].badges).toContain('Query preserved');
    expect(steps[0].explanation).toContain('Query string preserved (?ref=twitter).');

    expect(steps[1].line).toBe(2);
    expect(steps[1].badges).toContain('Query preserved');
    expect(steps[1].explanation).toContain('Step 2 matched line 2');

    expect(steps[2].kind).toBe('passthrough');
    expect(steps[2].line).toBeNull();
    expect(steps[2].badges).toContain('Passthrough');
  });

  it('narrates 200 internal rewrite with Forced ! badge when applicable', () => {
    const rules = parseNetlify('/docs/* /app/docs/:splat 200!');
    const trace = traceUrl('/docs/start', rules);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(1);
    expect(steps[0].kind).toBe('rewrite');
    expect(steps[0].statusCode).toBe(200);
    expect(steps[0].badges).toContain('Forced !');
    expect(steps[0].explanation).toContain('Browser URL stays unchanged.');
  });

  it('narrates upstream 200 proxy rewrite with host extraction and Proxy badge', () => {
    const rules = parseNetlify('/api/* https://api.backend.example/v1/:splat 200');
    const trace = traceUrl('/api/users', rules);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(1);
    expect(steps[0].title).toBe('Proxied to upstream');
    expect(steps[0].badges).toContain('Proxy');
    expect(steps[0].explanation).toContain('api.backend.example');
  });

  it('narrates catch-all masking without mislabeling exact Netlify root / rules', () => {
    const catchAllRules = parseNetlify('/* /index.html 200');
    const catchAllTrace = traceUrl('/missing-page', catchAllRules);
    const catchAllSteps = buildReplaySteps(catchAllTrace);

    expect(catchAllSteps).toHaveLength(1);
    expect(catchAllSteps[0].badges).toContain('Catch-all');
    expect(catchAllSteps[0].explanation).toContain('Catch-all rule masked the missing page.');

    const exactRootRules = parseNetlify('/ /home 302');
    const exactRootTrace = traceUrl('/', exactRootRules);
    const exactRootSteps = buildReplaySteps(exactRootTrace);

    expect(exactRootSteps[0].badges).not.toContain('Catch-all');
    expect(exactRootSteps[0].explanation).not.toContain('Catch-all rule masked');
  });

  it('treats nginx location / as a catch-all replay step', () => {
    const parsed = parseNginx(
      [
        'location / {',
        '  rewrite ^/(.*)$ /index.html break;',
        '}',
      ].join('\n'),
    );
    const trace = traceUrl('/unknown-route', parsed.rules);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(1);
    expect(steps[0].badges).toContain('Catch-all');
  });

  it('narrates infinite loop detection with cycled Step index and Loop badge', () => {
    const rules = parseNetlify(
      [
        '/a /b 301',
        '/b /a 301',
      ].join('\n'),
    );
    const trace = traceUrl('/a', rules);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(2);
    expect(steps[1].kind).toBe('loop-detected');
    expect(steps[1].badges).toContain('Loop');
    expect(steps[1].explanation).toContain('Infinite loop detected');
    expect(steps[1].explanation).toContain('cycled back to initial URL');
  });

  it('narrates ignored #hash fragment and scheme-less URL normalization on Step 1', () => {
    const rules = parseNetlify('/blog/old /blog/new 301');
    const trace = traceUrl('myapp.com/blog/old#pricing', rules);
    const steps = buildReplaySteps(trace);

    expect(steps[0].badges).toContain('Scheme normalized');
    expect(steps[0].badges).toContain('Hash ignored');
    expect(steps[0].explanation).toContain('Scheme-less URL normalized to https://.');
    expect(steps[0].explanation).toContain('Hash fragment #pricing ignored by server.');
  });

  it('narrates external origin boundary redirects', () => {
    const rules = parseNetlify('/ext https://docs.external.example/guide 302');
    const trace = traceUrl('/ext', rules);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(1);
    expect(steps[0].kind).toBe('external');
    expect(steps[0].badges).toContain('External');
    expect(steps[0].explanation).toContain('External origin boundary reached');
    expect(steps[0].explanation).toContain('docs.external.example');
  });

  it('narrates direct origin passthrough when there are 0 rules', () => {
    const trace = traceUrl('/pricing', []);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      stepNumber: 1,
      line: null,
      statusCode: 200,
      kind: 'passthrough',
    });
    expect(steps[0].badges).toContain('Passthrough');
    expect(steps[0].explanation).toContain('matched no rule');
  });

  it('narrates max-hops truncation cleanly', () => {
    const chain = Array.from({ length: 18 }, (_, i) => `/s${i} /s${i + 1} 302`).join('\n');
    const trace = traceUrl('/s0', parseNetlify(chain), { maxHops: 5 });
    const steps = buildReplaySteps(trace);
    const last = steps[steps.length - 1];

    expect(last.kind).toBe('max-hops');
    expect(last.badges).toContain('Max hops');
    expect(last.explanation).toContain('Max hop limit reached');
  });

  it('narrates status-only terminal rules (404/410)', () => {
    const rules = parseNetlify('/gone /gone 410');
    const trace = traceUrl('/gone', rules);
    const steps = buildReplaySteps(trace);

    expect(steps).toHaveLength(1);
    expect(steps[0].kind).toBe('status');
    expect(steps[0].statusCode).toBe(410);
    expect(steps[0].badges).toContain('HTTP 410');
    expect(steps[0].explanation).toContain('terminated with HTTP 410');
  });
});
