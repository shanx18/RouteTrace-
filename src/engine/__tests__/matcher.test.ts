import { describe, expect, it } from 'vitest';
import { parseNetlify } from '../parsers';
import { traceUrl } from '../matcher';

describe('URL matcher & hop tracer (Step 1C)', () => {
  it('preserves query strings and captures named params', () => {
    const { rules } = parseNetlify('/blog/:slug /articles/:slug 301');
    const result = traceUrl('/blog/old-post?ref=twitter', rules);
    expect(result.outcome).toBe('final-match');
    expect(result.finalUrl).toBe('/articles/old-post?ref=twitter');
    expect(result.hops[0].params.slug).toBe('old-post');
    expect(result.hops[0].queryPreserved).toBe(true);
  });

  it('matches splats and stops on terminal 200 rewrites', () => {
    const { rules } = parseNetlify('/assets/* /cdn/:splat 200');
    const result = traceUrl('/assets/img/logo.svg', rules);
    expect(result.finalUrl).toBe('/cdn/img/logo.svg');
    expect(result.finalStatus).toBe(200);
    expect(result.hops).toHaveLength(1);
  });

  it('terminates on maxHops when chain exceeds limit', () => {
    const cfg = Array.from({ length: 12 }, (_, i) => `/s${i} /s${i + 1} 302`).join('\n');
    const { rules } = parseNetlify(cfg);
    const result = traceUrl('/s0', rules, { maxHops: 5 });
    expect(result.outcome).toBe('max-hops');
  });

  it('detects loops and reports participating lines', () => {
    const { rules } = parseNetlify('/a /b 301\n/b /a 302');
    const result = traceUrl('/a', rules);
    expect(result.outcome).toBe('loop');
    expect(result.loopLines).toEqual([1, 2]);
  });
});
