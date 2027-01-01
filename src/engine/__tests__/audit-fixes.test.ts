import { describe, expect, it } from 'vitest';
import { isBlockedIp, probeUrlChain, validateProbeTarget } from '../../../probe.mjs';
import { analyzeConfig } from '../analyzer';
import { MAX_BATCH_ROWS, parseBatchInput } from '../batch';
import { parseExtendedFormat, translateWithCanonicalAst } from '../canonicalAst';
import { suggestFixes } from '../fixes';
import { diffLiveVsLocal } from '../liveDiff';
import { traceUrl } from '../matcher';
import { parseConfig } from '../parsers';
import { buildReplaySteps } from '../replay';
import { buildSafetyReport, exportReportMarkdown } from '../report';
import { translateConfig } from '../translator';
import type { Diagnostic, RouteRule } from '../types';

describe('Audit fixes regression suite', () => {
  describe('1. SSRF & Live Probe', () => {
    it('rejects trailing CR/LF control characters before trimming in validateProbeTarget and probeUrlChain', async () => {
      const fakeDns = async () => [{ address: '93.184.216.34', family: 4 }];
      const vRes = await validateProbeTarget('http://example.com/\r\n', fakeDns);
      expect(vRes.ok).toBe(false);
      if (!vRes.ok) {
        expect(vRes.error).toMatch(/control characters/i);
      }

      const pRes = await probeUrlChain('http://example.com/\r\n', {
        dnsLookup: fakeDns,
        requestFn: async () => ({ status: 200 }),
      });
      expect(pRes.error).toMatch(/control characters/i);
      expect(pRes.hops).toHaveLength(0);
    });

    it('blocks additional IPv6 special-purpose ranges', () => {
      expect(isBlockedIp('64:ff9b:1::1')).toBe(true); // local-use NAT64
      expect(isBlockedIp('100::1')).toBe(true); // discard-only
      expect(isBlockedIp('2001::1')).toBe(true); // Teredo
      expect(isBlockedIp('::ffff:0:127.0.0.1')).toBe(true); // IPv4-translated
      expect(isBlockedIp('::ffff:0:1:2')).toBe(true); // IPv4-translated
      expect(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false); // public IPv6
    });

    it('does not falsely flag cdn-extra-hop on external redirects and detects combined http-to-https + trailing-slash', () => {
      const rules = parseConfig('netlify', '/out https://external.example/start 302').rules;
      const localTrace = traceUrl('/out', rules);
      expect(localTrace.outcome).toBe('external-redirect');

      const extDiff = diffLiveVsLocal(localTrace, {
        targetUrl: 'https://app.example.com/out',
        hops: [
          { url: 'https://app.example.com/out', status: 302, location: 'https://external.example/start' },
          { url: 'https://external.example/start', status: 200 },
        ],
        finalUrl: 'https://external.example/start',
        finalStatus: 200,
      });
      expect(extDiff.flags).not.toContain('cdn-extra-hop');

      const simpleRules = parseConfig('netlify', '').rules;
      const simpleLocal = traceUrl('http://example.com/blog', simpleRules);
      const comboDiff = diffLiveVsLocal(simpleLocal, {
        targetUrl: 'http://example.com/blog',
        hops: [
          { url: 'http://example.com/blog', status: 301, location: 'https://example.com/blog/' },
          { url: 'https://example.com/blog/', status: 200 },
        ],
        finalUrl: 'https://example.com/blog/',
        finalStatus: 200,
      });
      expect(comboDiff.flags).toContain('http-to-https');
      expect(comboDiff.flags).toContain('trailing-slash');
    });
  });

  describe('2. Matcher, Translator & Replay', () => {
    it('rejects dangerous non-http(s) URI schemes inertly with a clear warning', () => {
      const rules = parseConfig('netlify', '/* /index.html 200').rules;
      for (const dangerous of [
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
      ]) {
        const res = traceUrl(dangerous, rules);
        expect(res.hops).toHaveLength(0);
        expect(res.warnings.some((w) => w.includes('Rejected unsafe URI scheme'))).toBe(true);
      }
    });

    it('preserves Nginx prefix on bare proxy_pass and warns on Next.js afterFiles -> Netlify', () => {
      const nginx = parseConfig(
        'nginx',
        'location /api/ {\n  proxy_pass https://api.example.com;\n}',
      ).rules;
      const translated = translateConfig(nginx, 'nginx', 'netlify');
      expect(translated.output).toContain('/api/*  https://api.example.com/api/:splat  200');

      const nextAfterFiles: RouteRule[] = [
        {
          id: 'nx-1',
          line: 1,
          raw: '{ source: "/docs", destination: "/help" }',
          platform: 'nextjs',
          source: '/docs',
          destination: '/help',
          statusCode: 200,
          kind: 'rewrite',
          flags: ['afterFiles'],
        },
      ];
      const nextRes = translateConfig(nextAfterFiles, 'nextjs', 'netlify');
      expect(nextRes.lossyCount).toBeGreaterThan(0);
      expect(nextRes.notes.some((n) => n.includes('afterFiles'))).toBe(true);
    });

    it('does not label exact Nginx location = / as catch-all, uses initial URL for loops, and omits Query preserved on passthrough', () => {
      const exactRules = parseConfig(
        'nginx',
        'location = / {\n  return 301 /home;\n}',
      ).rules;
      const exactSteps = buildReplaySteps(traceUrl('/', exactRules));
      expect(exactSteps[0].badges).not.toContain('Catch-all');
      expect(exactSteps[0].title).not.toMatch(/catch-all/i);

      const loopRules = parseConfig('netlify', '/a /b 301\n/b /a 301').rules;
      const loopSteps = buildReplaySteps(traceUrl('/a', loopRules));
      expect(loopSteps[1].explanation).toContain('initial URL');
      expect(loopSteps[1].explanation).not.toContain('Step 0');

      const passSteps = buildReplaySteps(traceUrl('/unmatched?utm=1', exactRules));
      expect(passSteps[0].kind).toBe('passthrough');
      expect(passSteps[0].badges).not.toContain('Query preserved');
    });
  });

  describe('3. Batch QA', () => {
    it('does not let leading comments or blank lines consume MAX_BATCH_ROWS', () => {
      const comments = Array.from({ length: 10 }, (_, i) => `# comment ${i + 1}`);
      const urls = Array.from({ length: MAX_BATCH_ROWS }, (_, i) => `/p-${i + 1}`);
      const rows = parseBatchInput([...comments, '', ...urls].join('\n'));
      expect(rows).toHaveLength(MAX_BATCH_ROWS);
      expect(rows[MAX_BATCH_ROWS - 1].inputUrl).toBe(`/p-${MAX_BATCH_ROWS}`);
    });

    it('parses mixed headerless CSV rows and plain query-comma URLs per line', () => {
      const input = [
        '/old,/new,301',
        '/search?tags=a,b',
        '/legacy /modern',
      ].join('\n');
      const rows = parseBatchInput(input);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({ inputUrl: '/old', expectedUrl: '/new', expectedStatus: 301 });
      expect(rows[1]).toEqual({ inputUrl: '/search?tags=a,b' });
    });
  });

  describe('4. Safe Fixes', () => {
    it('keeps wildcard flatten-chain non-auto-apply and preserves Netlify trailing comments on static flatten', () => {
      const wildcardCfg =
        '/blog/* /articles/:splat 301\n/articles/* /news/:splat 301\n/news/* /final/:splat 301';
      const wildcardParsed = parseConfig('netlify', wildcardCfg);
      const wildcardDiags = analyzeConfig(wildcardParsed);
      const wildcardFixes = suggestFixes('netlify', wildcardCfg, wildcardParsed, wildcardDiags);
      const wildcardFlatten = wildcardFixes.find((f) => f.kind === 'flatten-chain');
      expect(wildcardFlatten).toBeDefined();
      expect(wildcardFlatten!.canApply).toBe(false);

      const staticCfg = '/a /b 301 # move me\n/b /c 301\n/c /d 302';
      const staticParsed = parseConfig('netlify', staticCfg);
      const staticDiags = analyzeConfig(staticParsed);
      const staticFixes = suggestFixes('netlify', staticCfg, staticParsed, staticDiags);
      const staticFlatten = staticFixes.find((f) => f.kind === 'flatten-chain');
      expect(staticFlatten?.canApply).toBe(true);
      expect(staticFlatten?.snippet).toBe('/a /d 301 # move me');
    });

    it('keeps Vercel/Next.js flatten-chain snippet-only (canApply: false)', () => {
      const vercelCfg = JSON.stringify(
        {
          redirects: [
            { source: '/a', destination: '/b', permanent: true },
            { source: '/b', destination: '/c', permanent: true },
            { source: '/c', destination: '/d', permanent: true },
          ],
        },
        null,
        2,
      );
      const parsed = parseConfig('vercel', vercelCfg);
      const diags = analyzeConfig(parsed);
      const fixes = suggestFixes('vercel', vercelCfg, parsed, diags);
      const flatten = fixes.find((f) => f.kind === 'flatten-chain');
      expect(flatten).toBeDefined();
      expect(flatten!.canApply).toBe(false);
    });

    it('emits permanent for Nginx 308 trailing-slash twin, escapes regex dots, and deduplicates twins', () => {
      const cfg = [
        'location /v1.0/docs {',
        '  return 308 /v2/docs;',
        '}',
        '/v1.0/docs /v2/docs 308',
      ].join('\n');
      const synthetic: RouteRule = {
        id: 'ng-1',
        line: 1,
        raw: 'location /v1.0/docs { return 308 /v2/docs; }',
        platform: 'nginx',
        source: '/v1.0/docs',
        destination: '/v2/docs',
        statusCode: 308,
        kind: 'redirect',
      };
      const fixes = suggestFixes('nginx', cfg, { platform: 'nginx', rules: [synthetic], errors: [], warnings: [] }, []);
      const twin = fixes.find((f) => f.kind === 'trailing-slash-twin');
      expect(twin).toBeDefined();
      expect(twin!.snippet).toContain('^/v1\\.0/docs/$');
      expect(twin!.snippet).toContain('permanent;');
    });

    it('guards Nginx hoist-shadowed across location block boundaries', () => {
      const cfg = [
        'location / {',
        '  rewrite ^/(.*)$ /fallback permanent;',
        '}',
        'location /blog {',
        '  rewrite ^/blog$ /news permanent;',
        '}',
      ].join('\n');
      const parsed = parseConfig('nginx', cfg);
      const diag: Diagnostic = {
        id: 'sh-1',
        category: 'shadowed-rule',
        severity: 'warning',
        title: 'Shadowed rule',
        message: 'Rule is shadowed',
        line: 5,
        relatedLines: [2],
        ruleId: parsed.rules[1]?.id,
      };
      const fixes = suggestFixes('nginx', cfg, parsed, [diag]);
      const hoist = fixes.find((f) => f.kind === 'hoist-shadowed');
      expect(hoist).toBeDefined();
      expect(hoist!.canApply).toBe(false);
    });

    it('toggles single-quoted permanent field in Next.js config', () => {
      const cfg = `module.exports = {\n  async redirects() {\n    return [\n      { source: '/old', destination: '/new', 'permanent': true },\n    ];\n  },\n};`;
      const parsed = parseConfig('nextjs', cfg);
      const fixes = suggestFixes('nextjs', cfg, parsed, []);
      const toggle = fixes.find((f) => f.kind === 'toggle-status');
      expect(toggle).toBeDefined();
      expect(toggle!.canApply).toBe(true);
      expect(toggle!.nextConfig).toContain("'permanent': false");
    });
  });

  describe('5. Safety Report', () => {
    it('does not flag Next.js /room-301 path as a status-code risk, deduplicates deduction count, and escapes markdown chars', () => {
      const cfg = `module.exports = {\n  async redirects() {\n    return [\n      { source: '/room-301', destination: '/suites', permanent: true },\n    ];\n  },\n};`;
      const parsed = parseConfig('nextjs', cfg);
      const report = buildSafetyReport('nextjs', parsed, []);
      expect(report.counts.statusCodeRisks).toBe(0);

      const dupDiag: Diagnostic[] = [
        { id: 'd1', category: 'shadowed-rule', severity: 'warning', title: 'S1', message: 'Check [link]\\path', line: 3 },
        { id: 'd2', category: 'shadowed-rule', severity: 'warning', title: 'S2', message: 'Dup line', line: 3 },
      ];
      const reportWithDup = buildSafetyReport('nextjs', parsed, dupDiag);
      const shadowDed = reportWithDup.deductions.find((d) => d.category === 'shadowed-rule');
      expect(shadowDed?.count).toBe(1);
      expect(shadowDed?.lines).toEqual([3]);

      const md = exportReportMarkdown(reportWithDup);
      expect(md).toContain('\\[link\\]\\\\path');
    });
  });

  describe('6. Canonical AST', () => {
    it('parses RedirectMatch 410, handles non-410 status-only .htaccess serialization, and fixes Cloudflare/WP CSV edge cases', () => {
      const ht = parseExtendedFormat('htaccess', 'RedirectMatch 410 ^/gone/.*$');
      expect(ht.errors).toHaveLength(0);
      expect(ht.ast).toHaveLength(1);
      expect(ht.ast[0].statusCode).toBe(410);
      expect(ht.ast[0].kind).toBe('status');

      const status404: RouteRule[] = [
        {
          id: 'st-404',
          line: 1,
          raw: '/secret / 404',
          platform: 'netlify',
          source: '/secret',
          destination: '',
          statusCode: 404,
          kind: 'status',
        },
      ];
      const htOut = translateWithCanonicalAst('netlify', status404, 'htaccess');
      expect(htOut.output).toContain('RewriteRule ^secret$ - [R=404,L]');
      expect(htOut.output).not.toContain('Redirect 404');
      expect(htOut.lossyCount).toBeGreaterThan(0);

      const cfCol0 = parseExtendedFormat(
        'cloudflare-csv',
        'target_url,source_url,status_code\nhttps://new.example/a,https://old.example/a,301',
      );
      expect(cfCol0.errors).toHaveLength(0);
      expect(cfCol0.ast[0].source).toBe('https://old.example/a');
      expect(cfCol0.ast[0].destination).toBe('https://new.example/a');

      const cfMissingTarget = parseExtendedFormat(
        'cloudflare-csv',
        'target_url,status_code\nhttps://new.example/a,301',
      );
      expect(cfMissingTarget.errors).toHaveLength(1);

      const wp410 = parseExtendedFormat(
        'wordpress-csv',
        'source,target,code,type,regex\n/removed,,410,url,0',
      );
      expect(wp410.errors).toHaveLength(0);
      expect(wp410.ast[0].statusCode).toBe(410);
      expect(wp410.ast[0].kind).toBe('status');

      const cfCondRules: RouteRule[] = [
        {
          id: 'c-1',
          line: 1,
          raw: '/a /b 301',
          platform: 'netlify',
          source: '/a',
          destination: '/b',
          statusCode: 301,
          kind: 'redirect',
          conditions: [{ type: 'query', key: 'ref', value: 'ads' }],
        },
      ];
      const cfCondOut = translateWithCanonicalAst('netlify', cfCondRules, 'cloudflare-csv');
      expect(cfCondOut.lossyCount).toBeGreaterThan(0);
      expect(cfCondOut.notes.some((n) => n.includes('Line 1:') && n.includes('conditions'))).toBe(true);

      const wpBareCr = parseExtendedFormat(
        'wordpress-csv',
        'source,target,code\n"/line1\rstill1",/ok,301\n/missing,,301',
      );
      expect(wpBareCr.errors).toHaveLength(1);
      expect(wpBareCr.errors[0].line).toBe(4);
    });
  });
});
