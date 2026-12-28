import { describe, expect, it } from 'vitest';
import { SAMPLE_CONFIGS } from '../../data/samples';
import { parseConfig } from '../parsers';
import { traceUrl } from '../matcher';
import { analyzeConfig } from '../analyzer';

function getSample(id: string) {
  const sample = SAMPLE_CONFIGS.find((s) => s.id === id);
  if (!sample) throw new Error(`Sample not found: ${id}`);
  const parsed = parseConfig(sample.platform, sample.content);
  const diagnostics = analyzeConfig(parsed);
  return { sample, parsed, diagnostics };
}

describe('Real-world sample configs & URL edge cases', () => {
  describe('Netlify sample (netlify-chaos)', () => {
    const { parsed, diagnostics } = getSample('netlify-chaos');

    it('traces 3-hop redirect chain and preserves full query string', () => {
      const res = traceUrl(
        'https://shop.example.com/blog/old-post?utm_source=github&ref=twitter',
        parsed.rules,
      );
      expect(res.totalRedirects).toBe(3);
      expect(res.outcome).toBe('final-match');
      expect(res.finalStatus).toBe(200);
      expect(res.hops.slice(0, 3).every((h) => h.queryPreserved)).toBe(true);
      expect(res.finalUrl).toContain('utm_source=github&ref=twitter');
    });

    it('detects 2-hop loop on lines 10 and 11', () => {
      const res = traceUrl('https://shop.example.com/docs/getting-started', parsed.rules);
      expect(res.outcome).toBe('loop');
      expect(res.loopLines).toEqual([10, 11]);
    });

    it('captures :slug param and preserves query string', () => {
      const res = traceUrl(
        'https://shop.example.com/blog/hello-world-2026?preview=true',
        parsed.rules,
      );
      expect(res.hops[0].params.slug).toBe('hello-world-2026');
      expect(res.hops[0].queryPreserved).toBe(true);
      expect(res.finalUrl).toContain('preview=true');
    });

    it('proxies /api/* as 200 rewrite with splat capture', () => {
      const res = traceUrl(
        'https://shop.example.com/api/v2/users/42?active=1',
        parsed.rules,
      );
      expect(res.outcome).toBe('final-match');
      expect(res.finalStatus).toBe(200);
      expect(res.hops[0].kind).toBe('rewrite');
      expect(res.hops[0].params.splat).toBe('v2/users/42');
      expect(res.finalUrl).toBe('https://api.routetrace.dev/v2/users/42?active=1');
    });

    it('reports shadowed diagnostic on line 26 and intercepts /pricing with line 23 catch-all', () => {
      const shadowed = diagnostics.find(
        (d) => d.category === 'shadowed-rule' && d.line === 26,
      );
      expect(shadowed).toBeDefined();
      expect(shadowed?.relatedLines).toContain(23);

      const res = traceUrl('https://shop.example.com/pricing', parsed.rules);
      expect(res.hops[0].matchedRule?.line).toBe(23);
      expect(res.finalStatus).toBe(200);
    });
  });

  describe('Vercel sample (vercel-conflicts)', () => {
    const { parsed, diagnostics } = getSample('vercel-conflicts');

    it('detects 308/307 loop on lines 3 and 8', () => {
      const res = traceUrl('https://app.example.com/v1/dashboard?tab=billing', parsed.rules);
      expect(res.outcome).toBe('loop');
      expect(res.loopLines).toEqual([3, 8]);
      expect(res.hops[0].statusCode).toBe(308);
      expect(res.hops[1].statusCode).toBe(307);
    });

    it('flags /legacy/intro as shadowed', () => {
      const shadowed = diagnostics.find(
        (d) => d.category === 'shadowed-rule' && d.message.includes('/legacy/intro'),
      );
      expect(shadowed).toBeDefined();
      expect(shadowed?.severity).toBe('warning');
    });
  });

  describe('Next.js sample (nextjs-phases)', () => {
    const { parsed, diagnostics } = getSample('nextjs-phases');

    it('detects 3-rule cycle across all 3 lines in both traceUrl and analyzer', () => {
      const res = traceUrl('https://docs.example.com/en/docs/cli?utm=hn', parsed.rules);
      expect(res.outcome).toBe('loop');
      expect(res.loopLines).toEqual([7, 12, 17]);

      const loopDiag = diagnostics.find((d) => d.category === 'infinite-loop');
      expect(loopDiag).toBeDefined();
      const diagLines = [loopDiag!.line, ...(loopDiag!.relatedLines ?? [])].sort((a, b) => a - b);
      expect(diagLines).toEqual([7, 12, 17]);
    });
  });

  describe('Nginx sample (nginx-regex)', () => {
    const { parsed, diagnostics } = getSample('nginx-regex');

    it('detects self-loop on line 6', () => {
      const res = traceUrl('https://myapp.com/docs/v2/install', parsed.rules);
      expect(res.outcome).toBe('loop');
      expect(res.loopLines).toEqual([6]);
    });

    it('detects 2-rule /login <-> /signin loop with lines 13 & 17 in both trace and analyzer', () => {
      const res = traceUrl('https://myapp.com/login', parsed.rules);
      expect(res.outcome).toBe('loop');
      expect(res.loopLines).toEqual([13, 17]);

      const loopDiag = diagnostics.find(
        (d) =>
          d.category === 'infinite-loop' &&
          [d.line, ...(d.relatedLines ?? [])].includes(13),
      );
      expect(loopDiag).toBeDefined();
      const diagLines = [loopDiag!.line, ...(loopDiag!.relatedLines ?? [])].sort((a, b) => a - b);
      expect(diagLines).toEqual([13, 17]);
    });

    it('captures regex groups $1=orders and $2=98765 for /v1/orders/98765', () => {
      const res = traceUrl('https://myapp.com/v1/orders/98765', parsed.rules);
      expect(res.hops[0].params.$1).toBe('orders');
      expect(res.hops[0].params.$2).toBe('98765');
    });
  });

  describe('Additional URL edge cases', () => {
    it('matches exact rule with trailing slash', () => {
      const { rules } = parseConfig('netlify', '/about /company 301');
      const res = traceUrl('https://example.com/about/', rules);
      expect(res.outcome).toBe('final-match');
      expect(res.finalUrl).toBe('https://example.com/company');
      expect(res.hops[0].statusCode).toBe(301);
      expect(res.totalRedirects).toBe(1);
      expect(res.finalStatus).toBe(200);
    });

    it('preserves URL-encoded slugs (hello%20world)', () => {
      const { rules } = parseConfig('netlify', '/blog/:slug /articles/:slug 302');
      const res = traceUrl('https://example.com/blog/hello%20world', rules);
      expect(res.hops[0].params.slug).toBe('hello%20world');
      expect(res.finalUrl).toBe('https://example.com/articles/hello%20world');
    });

    it('captures deep nested splats (/a/b/c/d/e)', () => {
      const { rules } = parseConfig('netlify', '/files/* /cdn/:splat 200');
      const res = traceUrl('https://example.com/files/a/b/c/d/e', rules);
      expect(res.hops[0].params.splat).toBe('a/b/c/d/e');
      expect(res.finalUrl).toBe('https://example.com/cdn/a/b/c/d/e');
      expect(res.finalStatus).toBe(200);
    });

    it('handles bare trailing ? empty query string cleanly', () => {
      const { rules } = parseConfig('netlify', '/old /new 301');
      const res = traceUrl('https://example.com/old?', rules);
      expect(res.outcome).toBe('final-match');
      expect(res.finalUrl).toBe('https://example.com/new');
      expect(res.hops[0].queryPreserved).toBe(false);
    });

    it('returns passthrough when no rule matches', () => {
      const { rules } = parseConfig('netlify', '/only-this /target 301');
      const res = traceUrl('https://example.com/unmatched/page?ok=1', rules);
      expect(res.outcome).toBe('passthrough');
      expect(res.finalStatus).toBe(200);
      expect(res.finalUrl).toBe('https://example.com/unmatched/page?ok=1');
      expect(res.totalRedirects).toBe(0);
    });
  });
});
