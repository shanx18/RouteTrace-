import { describe, expect, it } from 'vitest';
import { parseConfig } from '../parsers';
import { formatRuleSummary, MAX_MATCH_PATH_LENGTH, traceUrl } from '../matcher';
import type { RouteRule } from '../types';

function measureMs(fn: () => void): number {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

describe('Sprint 1: "Why Did This URL Go Here?" engine contract', () => {
  describe('formatRuleSummary', () => {
    it('returns clean single-line summaries without raw braces or newlines', () => {
      const vercelParsed = parseConfig(
        'vercel',
        `{
  "redirects": [
    {
      "source": "/old",
      "destination": "/new",
      "permanent": true
    }
  ]
}`,
      );
      const summary = formatRuleSummary(vercelParsed.rules[0]);
      expect(summary).toBe('/old → /new (308)');
      expect(summary).not.toContain('\n');
      expect(summary).not.toContain('{');

      const statusRule: RouteRule = {
        id: 'nginx-410',
        line: 3,
        raw: 'location = /gone { return 410; }',
        platform: 'nginx',
        source: '/gone',
        destination: '',
        statusCode: 410,
        kind: 'status',
      };
      expect(formatRuleSummary(statusRule)).toBe('/gone → (status) (410)');

      const bareBraceRule: RouteRule = {
        id: 'bare',
        line: 1,
        raw: '{\n  "source": "/a"\n}',
        platform: 'vercel',
        source: '{',
        destination: '{',
        statusCode: 307,
        kind: 'redirect',
      };
      expect(formatRuleSummary(bareBraceRule)).toBe('(block) → (status) (307)');
    });
  });

  describe('Empty config', () => {
    it('returns passthrough, null matchedRule, and empty nearMatches', () => {
      const res = traceUrl('https://myapp.com/anything', []);
      expect(res.outcome).toBe('passthrough');
      expect(res.resultType).toBe('passthrough');
      expect(res.matchedRule).toBeNull();
      expect(res.nearMatches).toEqual([]);
    });
  });

  describe('resultType classification across all 4 platforms', () => {
    it('classifies redirect, rewrite, proxy, passthrough, loop, and catch-all on Netlify', () => {
      const redirect = traceUrl('/old', parseConfig('netlify', '/old /new 301').rules);
      expect(redirect.resultType).toBe('redirect');
      expect(redirect.matchedRule).toMatchObject({
        line: 1,
        source: '/old',
        destination: '/new',
        statusCode: 301,
        kind: 'redirect',
        isCatchAll: false,
      });

      const rewrite = traceUrl('/app/home', parseConfig('netlify', '/app/* /index.html 200').rules);
      expect(rewrite.resultType).toBe('rewrite');
      expect(rewrite.matchedRule?.kind).toBe('rewrite');

      const proxy = traceUrl(
        'https://myapp.com/api/users',
        parseConfig('netlify', '/api/* https://api.example.com/:splat 200').rules,
      );
      expect(proxy.resultType).toBe('proxy');

      const passthrough = traceUrl('/missing', parseConfig('netlify', '/old /new 301').rules);
      expect(passthrough.resultType).toBe('passthrough');
      expect(passthrough.matchedRule).toBeNull();

      const loop = traceUrl('/a', parseConfig('netlify', '/a /b 301\n/b /a 301').rules);
      expect(loop.resultType).toBe('loop');
      expect(loop.matchedRule?.line).toBe(1);

      const catchAll = traceUrl('/random/path', parseConfig('netlify', '/* /index.html 200').rules);
      expect(catchAll.resultType).toBe('catch-all');
      expect(catchAll.matchedRule?.isCatchAll).toBe(true);
    });

    it('classifies redirect, rewrite, proxy, passthrough, loop, and catch-all on Vercel', () => {
      const redirect = traceUrl(
        '/old',
        parseConfig(
          'vercel',
          JSON.stringify({ redirects: [{ source: '/old', destination: '/new', permanent: true }] }),
        ).rules,
      );
      expect(redirect.resultType).toBe('redirect');
      expect(redirect.matchedRule?.statusCode).toBe(308);

      const rewrite = traceUrl(
        '/app/settings',
        parseConfig(
          'vercel',
          JSON.stringify({ rewrites: [{ source: '/app/:path*', destination: '/shell' }] }),
        ).rules,
      );
      expect(rewrite.resultType).toBe('rewrite');

      const proxy = traceUrl(
        'https://myapp.com/api/v1/items',
        parseConfig(
          'vercel',
          JSON.stringify({
            rewrites: [{ source: '/api/:path*', destination: 'https://backend.example.com/:path*' }],
          }),
        ).rules,
      );
      expect(proxy.resultType).toBe('proxy');

      const passthrough = traceUrl(
        '/unmatched',
        parseConfig(
          'vercel',
          JSON.stringify({ redirects: [{ source: '/old', destination: '/new', permanent: false }] }),
        ).rules,
      );
      expect(passthrough.resultType).toBe('passthrough');
      expect(passthrough.matchedRule).toBeNull();

      const loop = traceUrl(
        '/a',
        parseConfig(
          'vercel',
          JSON.stringify({
            redirects: [
              { source: '/a', destination: '/b', permanent: true },
              { source: '/b', destination: '/a', permanent: true },
            ],
          }),
        ).rules,
      );
      expect(loop.resultType).toBe('loop');

      const catchAll = traceUrl(
        '/anything',
        parseConfig(
          'vercel',
          JSON.stringify({ rewrites: [{ source: '/:path*', destination: '/index.html' }] }),
        ).rules,
      );
      expect(catchAll.resultType).toBe('catch-all');
      expect(catchAll.matchedRule?.isCatchAll).toBe(true);
    });

    it('classifies redirect, rewrite, proxy, passthrough, loop, and catch-all on Next.js', () => {
      const cfg = `module.exports = {
  async redirects() {
    return [
      { source: '/old', destination: '/new', permanent: true },
      { source: '/loop-a', destination: '/loop-b', permanent: false },
      { source: '/loop-b', destination: '/loop-a', permanent: false },
    ];
  },
  async rewrites() {
    return [
      { source: '/docs/:slug', destination: '/content/:slug' },
      { source: '/api/:path*', destination: 'https://api.example.com/:path*' },
      { source: '/:path*', destination: '/index.html' },
    ];
  },
};`;
      const rules = parseConfig('nextjs', cfg).rules;
      expect(traceUrl('/old', rules).resultType).toBe('rewrite');
      expect(traceUrl('/docs/intro', rules).resultType).toBe('rewrite');
      expect(traceUrl('https://myapp.com/api/ping', rules).resultType).toBe('proxy');
      expect(traceUrl('/loop-a', rules).resultType).toBe('loop');
      expect(traceUrl('/unmatched-spa', rules).resultType).toBe('catch-all');

      const noCatchAll = parseConfig(
        'nextjs',
        `module.exports = { async redirects() { return [{ source: '/old', destination: '/new', permanent: true }]; } };`,
      ).rules;
      expect(traceUrl('/old', noCatchAll).resultType).toBe('redirect');
      expect(traceUrl('/missing', noCatchAll).resultType).toBe('passthrough');
    });

    it('classifies redirect, rewrite, proxy, passthrough, loop, and catch-all on Nginx', () => {
      const redirect = traceUrl(
        '/old',
        parseConfig('nginx', 'server {\n  location = /old { return 301 /new; }\n}').rules,
      );
      expect(redirect.resultType).toBe('redirect');

      const rewrite = traceUrl(
        '/blog/hello',
        parseConfig('nginx', 'server {\n  rewrite ^/blog/(.*)$ /posts/$1 break;\n}').rules,
      );
      expect(rewrite.resultType).toBe('rewrite');

      const proxy = traceUrl(
        'https://myapp.com/api/health',
        parseConfig('nginx', 'server {\n  location /api/ {\n    proxy_pass https://api.example.com/;\n  }\n}').rules,
      );
      expect(proxy.resultType).toBe('proxy');

      const passthrough = traceUrl(
        '/other',
        parseConfig('nginx', 'server {\n  location = /old { return 301 /new; }\n}').rules,
      );
      expect(passthrough.resultType).toBe('passthrough');
      expect(passthrough.matchedRule).toBeNull();

      const loop = traceUrl(
        '/a',
        parseConfig(
          'nginx',
          'server {\n  location = /a { return 301 /b; }\n  location = /b { return 301 /a; }\n}',
        ).rules,
      );
      expect(loop.resultType).toBe('loop');

      const catchAll = traceUrl(
        '/spa/page',
        parseConfig('nginx', 'server {\n  location / {\n    try_files $uri /index.html;\n  }\n}').rules,
      );
      expect(catchAll.resultType).toBe('catch-all');
      expect(catchAll.matchedRule?.isCatchAll).toBe(true);
    });

    it('classifies terminal hop in mixed chains and max-hops as loop', () => {
      const toRewrite = traceUrl(
        '/old',
        parseConfig('netlify', '/old /app/view 301\n/app/* /index.html 200').rules,
      );
      expect(toRewrite.resultType).toBe('rewrite');

      const toProxy = traceUrl(
        'https://myapp.com/old',
        parseConfig('netlify', '/old /api/v2 301\n/api/* https://api.example.com/:splat 200').rules,
      );
      expect(toProxy.resultType).toBe('proxy');

      const sameOriginRewrite = traceUrl(
        'https://app.example.com/internal',
        parseConfig(
          'vercel',
          JSON.stringify({
            rewrites: [{ source: '/internal', destination: 'https://app.example.com/target' }],
          }),
        ).rules,
      );
      expect(sameOriginRewrite.resultType).toBe('rewrite');

      const maxHops = traceUrl(
        '/step/1',
        parseConfig('netlify', '/step/:n /step/:n-next 302').rules,
        { maxHops: 4 },
      );
      expect(maxHops.outcome).toBe('max-hops');
      expect(maxHops.resultType).toBe('loop');
    });
  });

  describe('All 7 near-match reasons across all 4 platforms', () => {
    describe('Netlify', () => {
      it('detects case-mismatch', () => {
        const res = traceUrl('/about', parseConfig('netlify', '/About /team 301').rules);
        expect(res.resultType).toBe('passthrough');
        expect(res.matchedRule).toBeNull();
        expect(res.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'case-mismatch',
              label: 'case mismatch',
              line: 1,
            }),
          ]),
        );
      });

      it('detects trailing-slash on explicit trailing-slash rule', () => {
        const res = traceUrl('/about', parseConfig('netlify', '/about/ /team 301').rules);
        expect(res.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'trailing-slash',
              label: 'trailing slash',
              line: 1,
            }),
          ]),
        );
      });

      it('detects double-slash', () => {
        const res = traceUrl(
          'https://myapp.com/docs//guide',
          parseConfig('netlify', '/docs/guide /help 301').rules,
        );
        expect(res.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'double-slash',
              label: 'double slash',
              line: 1,
            }),
          ]),
        );
      });

      it('detects query-mismatch for missing and wrong query values', () => {
        const rules = parseConfig('netlify', '/search q=old /legacy 301').rules;
        const missing = traceUrl('/search', rules);
        expect(missing.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'query-mismatch',
              label: 'query mismatch',
              line: 1,
            }),
          ]),
        );
        expect(missing.nearMatches[0].detail).toContain('?q=old');

        const wrong = traceUrl('/search?q=new', rules);
        expect(wrong.nearMatches[0]).toMatchObject({
          reason: 'query-mismatch',
          label: 'query mismatch',
          line: 1,
        });
        expect(wrong.nearMatches[0].detail).toContain('?q');
      });

      it('detects hash-ignored when a rule matches after stripping #fragment', () => {
        const res = traceUrl(
          'https://myapp.com/blog#pricing',
          parseConfig('netlify', '/blog /articles 301').rules,
        );
        expect(res.matchedRule?.line).toBe(1);
        expect(res.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'hash-ignored',
              label: 'hash ignored by server',
              line: 1,
            }),
          ]),
        );
      });

      it('detects shadowed-by-earlier-rule with shadowedByLine', () => {
        const res = traceUrl(
          '/blog/post',
          parseConfig('netlify', '/* /index.html 200\n/blog/:slug /articles/:slug 301').rules,
        );
        expect(res.matchedRule?.line).toBe(1);
        expect(res.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'shadowed-by-earlier-rule',
              label: 'shadowed by earlier rule on line 1',
              line: 2,
              shadowedByLine: 1,
            }),
          ]),
        );
      });

      it('detects catch-all-only', () => {
        const res = traceUrl('/unknown', parseConfig('netlify', '/old /new 301\n/* /index.html 200').rules);
        expect(res.resultType).toBe('catch-all');
        expect(res.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'catch-all-only',
              label: 'catch-all only',
              line: 2,
            }),
          ]),
        );
      });
    });

    describe('Vercel', () => {
      it('detects case-mismatch, trailing-slash, double-slash, and query-mismatch', () => {
        const caseRes = traceUrl(
          '/pricing',
          parseConfig(
            'vercel',
            JSON.stringify({ redirects: [{ source: '/Pricing', destination: '/plans', permanent: true }] }),
          ).rules,
        );
        expect(caseRes.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'case-mismatch', label: 'case mismatch' }),
          ]),
        );

        const slashRes = traceUrl(
          '/docs/intro',
          parseConfig(
            'vercel',
            JSON.stringify({ redirects: [{ source: '/docs/:slug/', destination: '/guides/:slug', permanent: true }] }),
          ).rules,
        );
        expect(slashRes.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'trailing-slash', label: 'trailing slash' }),
          ]),
        );

        const doubleSlashRes = traceUrl(
          'https://myapp.com//old',
          parseConfig(
            'vercel',
            JSON.stringify({ redirects: [{ source: '/old', destination: '/new', permanent: true }] }),
          ).rules,
        );
        expect(doubleSlashRes.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'double-slash', label: 'double slash' }),
          ]),
        );

        const queryRes = traceUrl(
          '/old?mode=fast',
          parseConfig(
            'vercel',
            JSON.stringify({
              redirects: [
                {
                  source: '/old',
                  destination: '/new',
                  permanent: false,
                  has: [{ type: 'query', key: 'mode', value: 'legacy' }],
                },
              ],
            }),
          ).rules,
        );
        expect(queryRes.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'query-mismatch', label: 'query mismatch' }),
          ]),
        );
        expect(queryRes.nearMatches[0].detail).toContain('?mode');
      });

      it('detects hash-ignored, shadowed-by-earlier-rule, and catch-all-only', () => {
        const cfg = `{
  "redirects": [
    { "source": "/blog", "destination": "/articles", "permanent": true }
  ],
  "rewrites": [
    { "source": "/:path*", "destination": "/index.html" }
  ]
}`;
        const rules = parseConfig('vercel', cfg).rules;
        const hashShadow = traceUrl('https://myapp.com/blog#top', rules);
        expect(hashShadow.matchedRule?.line).toBe(3);
        expect(hashShadow.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'hash-ignored',
              label: 'hash ignored by server',
              line: 3,
            }),
            expect.objectContaining({
              reason: 'shadowed-by-earlier-rule',
              label: 'shadowed by earlier rule on line 3',
              line: 6,
              shadowedByLine: 3,
            }),
          ]),
        );

        const catchAll = traceUrl('/missing-page', rules);
        expect(catchAll.resultType).toBe('catch-all');
        expect(catchAll.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'catch-all-only',
              label: 'catch-all only',
              line: 6,
            }),
          ]),
        );
      });
    });

    describe('Next.js', () => {
      it('detects case-mismatch, trailing-slash, double-slash, and query-mismatch', () => {
        const cfg = `module.exports = {
  async redirects() {
    return [
      { source: '/Team', destination: '/about', permanent: true },
      { source: '/guides/:slug/', destination: '/docs/:slug', permanent: true },
      { source: '/promo', destination: '/sale', permanent: false, has: [{ type: 'query', key: 'code', value: 'SAVE' }] },
    ];
  },
};`;
        const rules = parseConfig('nextjs', cfg).rules;

        expect(traceUrl('/team', rules).nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'case-mismatch', label: 'case mismatch', line: 4 }),
          ]),
        );

        expect(traceUrl('/guides/start', rules).nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'trailing-slash', label: 'trailing slash', line: 5 }),
          ]),
        );

        expect(traceUrl('https://myapp.com//Team', rules).nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'double-slash', label: 'double slash', line: 4 }),
          ]),
        );

        const queryRes = traceUrl('/promo', rules);
        expect(queryRes.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'query-mismatch', label: 'query mismatch', line: 6 }),
          ]),
        );
        expect(queryRes.nearMatches[0].detail).toContain('?code=SAVE');
      });

      it('detects hash-ignored, shadowed-by-earlier-rule, and catch-all-only', () => {
        const cfg = `module.exports = {
  async redirects() {
    return [
      { source: '/blog', destination: '/news', permanent: true },
    ];
  },
  async rewrites() {
    return [
      { source: '/:path*', destination: '/index.html' },
    ];
  },
};`;
        const rules = parseConfig('nextjs', cfg).rules;

        const hashShadow = traceUrl('https://myapp.com/blog#hero', rules);
        expect(hashShadow.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'hash-ignored',
              label: 'hash ignored by server',
              line: 4,
            }),
            expect.objectContaining({
              reason: 'shadowed-by-earlier-rule',
              label: 'shadowed by earlier rule on line 4',
              line: 9,
              shadowedByLine: 4,
            }),
          ]),
        );

        const catchAll = traceUrl('/anything-else', rules);
        expect(catchAll.resultType).toBe('catch-all');
        expect(catchAll.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'catch-all-only',
              label: 'catch-all only',
              line: 9,
            }),
          ]),
        );
      });
    });

    describe('Nginx', () => {
      it('detects case-mismatch, trailing-slash, double-slash, and ignores case-insensitive ~*', () => {
        const cfg = `server {
  location = /About { return 301 /team; }
  rewrite ^/about$ /company permanent;
  location ~* ^/contact$ { return 301 /support; }
}`;
        const rules = parseConfig('nginx', cfg).rules;

        expect(traceUrl('/about/', rules).nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'trailing-slash', label: 'trailing slash', line: 3 }),
          ]),
        );

        expect(traceUrl('/ABOUT', rules).nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'case-mismatch', label: 'case mismatch', line: 2 }),
          ]),
        );

        expect(traceUrl('https://myapp.com//About', rules).nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ reason: 'double-slash', label: 'double slash', line: 2 }),
          ]),
        );

        // ~* rule already matches case-insensitively and must not emit case-mismatch
        const ciHit = traceUrl('/CONTACT', rules);
        expect(ciHit.matchedRule?.line).toBe(4);
        expect(ciHit.nearMatches.some((m) => m.reason === 'case-mismatch' && m.line === 4)).toBe(false);
      });

      it('detects query-mismatch on Nginx rules with query conditions', () => {
        // parseNginx does not parse `if ($arg_...)` blocks yet; verify engine handles Nginx query conditions.
        const nginxQueryRule: RouteRule = {
          id: 'nginx-query-2',
          line: 2,
          raw: 'if ($arg_ref = "nav") { return 302 /home; }',
          platform: 'nginx',
          source: '/promo',
          destination: '/home',
          statusCode: 302,
          kind: 'redirect',
          conditions: [{ type: 'query', key: 'ref', value: 'nav' }],
        };
        const res = traceUrl('/promo?ref=email', [nginxQueryRule]);
        expect(res.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'query-mismatch',
              label: 'query mismatch',
              line: 2,
            }),
          ]),
        );
        expect(res.nearMatches[0].detail).toContain('?ref');
      });

      it('detects hash-ignored, shadowed-by-earlier-rule, and catch-all-only', () => {
        const cfg = `server {
  location = /blog { return 301 /articles; }
  location / {
    try_files $uri /index.html;
  }
}`;
        const rules = parseConfig('nginx', cfg).rules;
        const hashShadow = traceUrl('https://myapp.com/blog#comments', rules);
        expect(hashShadow.matchedRule?.line).toBe(2);
        expect(hashShadow.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'hash-ignored',
              label: 'hash ignored by server',
              line: 2,
            }),
            expect.objectContaining({
              reason: 'shadowed-by-earlier-rule',
              label: 'shadowed by earlier rule on line 2',
              line: 4,
              shadowedByLine: 2,
            }),
          ]),
        );

        const catchAll = traceUrl('/not-listed', rules);
        expect(catchAll.resultType).toBe('catch-all');
        expect(catchAll.nearMatches).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              reason: 'catch-all-only',
              label: 'catch-all only',
              line: 4,
            }),
          ]),
        );
      });
    });
  });

  describe('Near-match bounds & ReDoS safety', () => {
    it('caps nearMatches at 12 deduplicated entries', () => {
      const lines = Array.from({ length: 20 }, (_, i) => `/item /dest-${i} 301`).join('\n');
      const res = traceUrl('/item', parseConfig('netlify', lines).rules);
      expect(res.nearMatches.length).toBe(12);
      const keys = res.nearMatches.map((m) => `${m.line}:${m.reason}`);
      expect(new Set(keys).size).toBe(keys.length);
    });

    it('does not hang on pathological regexes or oversized paths', () => {
      const evilNginx = `server {
  rewrite ^/(a+)+$ /target1 last;
  rewrite ^/([a-zA-Z]+)*$ /target2 last;
  rewrite ^/(a|aa)+$ /target3 last;
  location ~* ^/(a|A)+$ { return 302 /target4; }
}`;
      const evilInput = `/${'a'.repeat(30)}!`;
      const elapsed = measureMs(() => {
        const res = traceUrl(evilInput, parseConfig('nginx', evilNginx).rules);
        expect(res.nearMatches).toEqual([]);
      });
      expect(elapsed).toBeLessThan(250);

      const longPath = `/${'a'.repeat(MAX_MATCH_PATH_LENGTH + 50)}`;
      const longElapsed = measureMs(() => {
        const res = traceUrl(longPath, parseConfig('netlify', '/a /b 301').rules);
        expect(res.resultType).toBe('passthrough');
        expect(res.nearMatches).toEqual([]);
      });
      expect(longElapsed).toBeLessThan(250);
    });
  });
});
