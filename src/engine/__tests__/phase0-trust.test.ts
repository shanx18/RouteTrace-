import { describe, expect, it } from 'vitest';
import { parseConfig } from '../parsers';
import { parseInputUrl, traceUrl } from '../matcher';
import { translateConfig } from '../translator';
import { decodeShareState, encodeShareState, hasShareHash } from '../../utils/share';

describe('Phase 0 trust & engine fixes', () => {
  describe('Nginx proxy_pass path joining', () => {
    it('strips location prefix when proxy_pass ends with a trailing slash', () => {
      const parsed = parseConfig(
        'nginx',
        `server {
  location /api/ {
    proxy_pass https://api.example.com/;
  }
}`,
      );
      const res = traceUrl('https://myapp.com/api/health?v=1', parsed.rules);
      expect(res.outcome).toBe('final-match');
      expect(res.finalStatus).toBe(200);
      expect(res.finalUrl).toBe('https://api.example.com/health?v=1');
      expect(res.totalRewrites).toBe(1);
      expect(res.totalRedirects).toBe(0);
      expect(res.totalSteps).toBe(1);
    });

    it('preserves full request URI when proxy_pass has no trailing slash or path', () => {
      const parsed = parseConfig(
        'nginx',
        `server {
  location /api/ {
    proxy_pass https://api.example.com;
  }
}`,
      );
      const res = traceUrl('https://myapp.com/api/health', parsed.rules);
      expect(res.finalUrl).toBe('https://api.example.com/api/health');
    });

    it('replaces location prefix with custom proxy_pass subpath', () => {
      const parsed = parseConfig(
        'nginx',
        `server {
  location /api/ {
    proxy_pass https://api.example.com/v2/;
  }
}`,
      );
      const res = traceUrl('https://myapp.com/api/health', parsed.rules);
      expect(res.finalUrl).toBe('https://api.example.com/v2/health');
    });
  });

  describe('Scheme-less URL normalization & ignored #hash reporting', () => {
    it('normalizes scheme-less hostname URLs to https:// and records warning', () => {
      const parts = parseInputUrl('myapp.com/blog?ref=1');
      expect(parts.isAbsolute).toBe(true);
      expect(parts.normalizedScheme).toBe(true);
      expect(parts.origin).toBe('https://myapp.com');
      expect(parts.pathname).toBe('/blog');
      expect(parts.search).toBe('?ref=1');

      const parsed = parseConfig('netlify', '/blog /articles 301');
      const res = traceUrl('myapp.com/blog', parsed.rules);
      expect(res.normalizedScheme).toBe(true);
      expect(res.warnings.some((w) => w.includes('https://myapp.com/blog'))).toBe(true);
      expect(res.finalUrl).toBe('https://myapp.com/articles');
    });

    it('keeps relative paths and static filenames relative without normalizing scheme', () => {
      const rel = parseInputUrl('/about');
      expect(rel.isAbsolute).toBe(false);
      expect(rel.normalizedScheme).toBeUndefined();

      const file = parseInputUrl('index.html');
      expect(file.isAbsolute).toBe(false);
      expect(file.normalizedScheme).toBeUndefined();
      expect(file.pathname).toBe('/index.html');
    });

    it('extracts and warns about ignored #hash fragments before routing', () => {
      const parsed = parseConfig('netlify', '/blog /articles 301');
      const res = traceUrl('https://myapp.com/blog#pricing', parsed.rules);
      expect(res.ignoredHash).toBe('#pricing');
      expect(res.warnings.some((w) => w.includes('#pricing'))).toBe(true);
      expect(res.finalUrl).toBe('https://myapp.com/articles');
    });
  });

  describe('Hop breakdown wording metadata & Catch-all only classification', () => {
    it('computes totalRedirects, totalRewrites, and totalSteps accurately for mixed chains', () => {
      const parsed = parseConfig(
        'netlify',
        ['/old /mid 301', '/mid /new 302', '/* /index.html 200'].join('\n'),
      );
      const res = traceUrl('https://myapp.com/old', parsed.rules);
      expect(res.totalRedirects).toBe(2);
      expect(res.totalRewrites).toBe(1);
      expect(res.totalSteps).toBe(3);
      expect(res.isCatchAllMatch).toBe(false);
    });

    it('marks wildcard-only catch-all matches with isCatchAllMatch = true', () => {
      const parsed = parseConfig(
        'netlify',
        ['/pricing /plans 301', '/* /index.html 200'].join('\n'),
      );
      const catchAll = traceUrl('https://myapp.com/unknown/page', parsed.rules);
      expect(catchAll.isCatchAllMatch).toBe(true);

      const specific = traceUrl('https://myapp.com/pricing', parsed.rules);
      expect(specific.isCatchAllMatch).toBe(false);
    });
  });

  describe('Extended #share= state (tab & translatorTarget)', () => {
    it('round-trips tab and translatorTarget while staying backward compatible', () => {
      const encoded = encodeShareState({
        platform: 'nginx',
        config: 'rewrite ^/a$ /b permanent;',
        url: 'https://myapp.com/a',
        tab: 'translator',
        translatorTarget: 'vercel',
      });
      const decoded = decodeShareState(`#share=${encoded}`);
      expect(decoded).toEqual({
        platform: 'nginx',
        config: 'rewrite ^/a$ /b permanent;',
        url: 'https://myapp.com/a',
        tab: 'translator',
        translatorTarget: 'vercel',
      });
      expect(hasShareHash(`#share=${encoded}`)).toBe(true);
    });

    it('drops invalid tab and translatorTarget fields instead of failing', () => {
      const json = JSON.stringify({
        platform: 'netlify',
        config: '/a /b 301',
        url: '/a',
        tab: '__proto__',
        translatorTarget: 'apache',
      });
      const b64 = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      expect(decodeShareState(`#share=${b64}`)).toEqual({
        platform: 'netlify',
        config: '/a /b 301',
        url: '/a',
      });
    });
  });

  describe('Translator Nginx whitespace hygiene & Next.js fidelity', () => {
    it('groups single-line Nginx rewrite directives without excessive blank lines', () => {
      const parsed = parseConfig(
        'netlify',
        [
          '/a /b 301',
          '/c /d 302',
          '/api/* https://api.example.com/:splat 200!',
          '/* /index.html 200',
        ].join('\n'),
      );
      const res = translateConfig(parsed.rules, 'netlify', 'nginx');
      expect(res.output).not.toContain('\n\n\n');
      expect(res.output).toContain('  rewrite ^/a$ /b permanent;\n  rewrite ^/c$ /d redirect;');
    });

    it('flags Next.js permanent 308/307 and beforeFiles 200! accurately as lossy', () => {
      const parsed = parseConfig('netlify', '/old /new 301');
      const toNext = translateConfig(parsed.rules, 'netlify', 'nextjs');
      expect(toNext.output).toContain('permanent: true');
      expect(toNext.lossyCount).toBe(1);
      expect(
        toNext.notes.some((n) => n.includes('Line 1') && n.includes('308') && n.includes('301') && n.includes('308/307')),
      ).toBe(true);

      const nextCfg = parseConfig(
        'nextjs',
        `const nextConfig = {
  async rewrites() {
    return {
      beforeFiles: [{ source: "/health", destination: "/api/health" }],
    };
  },
};
export default nextConfig;`,
      );
      const toNetlify = translateConfig(nextCfg.rules, 'nextjs', 'netlify');
      expect(toNetlify.output).toContain('/health  /api/health  200!');
      expect(toNetlify.lossyCount).toBeGreaterThan(0);

      const fallbackCfg = parseConfig(
        'nextjs',
        `const nextConfig = {
  async rewrites() {
    return {
      fallback: [{ source: "/:path*", destination: "https://legacy.example.com/:path*" }],
    };
  },
};
export default nextConfig;`,
      );
      const fallbackToNetlify = translateConfig(fallbackCfg.rules, 'nextjs', 'netlify');
      expect(fallbackToNetlify.output).toContain('/*  https://legacy.example.com/:splat  200');
      expect(fallbackToNetlify.lossyCount).toBeGreaterThan(0);
      expect(fallbackToNetlify.notes.some((n) => n.includes('fallback'))).toBe(true);

      const tempToNext = translateConfig(parseConfig('netlify', '/tmp /new 302').rules, 'netlify', 'nextjs');
      expect(tempToNext.output).toContain('permanent: false');
      expect(tempToNext.lossyCount).toBe(1);
      expect(
        tempToNext.notes.some((n) => n.includes('Line 1') && n.includes('307') && n.includes('302') && n.includes('308/307')),
      ).toBe(true);

      const exactToNext = translateConfig(
        parseConfig('netlify', '/perm /p 308\n/temp /t 307').rules,
        'netlify',
        'nextjs',
      );
      expect(exactToNext.lossyCount).toBe(0);
      expect(exactToNext.output).toContain('permanent: true');
      expect(exactToNext.output).toContain('permanent: false');
    });

    it('increments lossyCount and records line numbers when Nginx downgrades 307/308 redirects', () => {
      const parsed = parseConfig('netlify', '/temp /next 307\n/perm /final 308');
      const res = translateConfig(parsed.rules, 'netlify', 'nginx');
      expect(res.lossyCount).toBe(2);
      expect(res.output).toContain('rewrite ^/temp$ /next redirect;');
      expect(res.output).toContain('rewrite ^/perm$ /final permanent;');
      expect(res.notes.some((n) => n.includes('HTTP 307') && n.includes('line 1') && n.includes('`redirect`'))).toBe(true);
      expect(res.notes.some((n) => n.includes('HTTP 308') && n.includes('line 2') && n.includes('`permanent`'))).toBe(true);
    });

    it('includes rule line number when converting Nginx (.*) regex to Netlify wildcard', () => {
      const parsed = parseConfig('nginx', '\nrewrite ^/old/(.*)$ /new/$1 permanent;');
      const res = translateConfig(parsed.rules, 'nginx', 'netlify');
      expect(res.output).toContain('/old/*  /new/:splat  301');
      expect(res.lossyCount).toBe(1);
      expect(res.notes.some((n) => n.includes('(.*)') && n.includes('on line 2'))).toBe(true);
    });

    it('translates proxy_pass cleanly both ways without stray $1 leaks', () => {
      const declToNginx = translateConfig(
        parseConfig('netlify', '/api/* https://api.example.com/:splat 200!').rules,
        'netlify',
        'nginx',
      );
      expect(declToNginx.output).toContain('location /api/ {\n    proxy_pass https://api.example.com/;\n  }');
      expect(declToNginx.output).not.toContain('$1');

      const nginxToNetlify = translateConfig(
        parseConfig('nginx', 'location /api/ { proxy_pass https://api.example.com/; }').rules,
        'nginx',
        'netlify',
      );
      expect(nginxToNetlify.output).toContain('/api/*  https://api.example.com/:splat  200');
      expect(nginxToNetlify.output).not.toContain('$1');
      expect(nginxToNetlify.lossyCount).toBe(0);
      expect(nginxToNetlify.notes.some((n) => n.includes('/:splat') && n.includes('Line 1'))).toBe(true);
    });

    it('keeps :path* param names aligned when translating Nginx (.*) regex to Vercel or Next.js', () => {
      const parsed = parseConfig('nginx', 'rewrite ^/old/(.*)$ /new/$1 permanent;');

      const toVercel = translateConfig(parsed.rules, 'nginx', 'vercel');
      const vercelJson = JSON.parse(toVercel.output) as {
        redirects: Array<{ source: string; destination: string }>;
      };
      expect(vercelJson.redirects[0].source).toBe('/old/:path*');
      expect(vercelJson.redirects[0].destination).toBe('/new/:path*');

      const toNext = translateConfig(parsed.rules, 'nginx', 'nextjs');
      expect(toNext.output).toContain('source: "/old/:path*"');
      expect(toNext.output).toContain('destination: "/new/:path*"');
      expect(toNext.output).not.toContain(':splat*');
    });

    it('emits clean empty Nginx server block and converts Vercel /(.*) catch-all to try_files', () => {
      const emptyNginx = translateConfig([], 'netlify', 'nginx');
      expect(emptyNginx.output).toBe('server {\n  listen 80;\n  server_name example.com;\n}');

      const vercelSpa = parseConfig(
        'vercel',
        JSON.stringify({ rewrites: [{ source: '/(.*)', destination: '/index.html' }] }),
      );
      const toNginx = translateConfig(vercelSpa.rules, 'vercel', 'nginx');
      expect(toNginx.output).toContain('location / {\n    try_files $uri $uri/ /index.html;\n  }');
      expect(toNginx.output).not.toContain('rewrite /(.*)');
      expect(toNginx.output).not.toContain('\n\n\n');
    });
  });

  describe('Additional Phase 0 deep-trace regressions', () => {
    it('handles Nginx proxy_pass with no trailing slash on location and/or subpath verbatim', () => {
      const locNoSlashDestSlash = parseConfig(
        'nginx',
        `server {\n  location /api {\n    proxy_pass https://api.example.com/;\n  }\n}`,
      );
      expect(traceUrl('https://myapp.com/api/health', locNoSlashDestSlash.rules).finalUrl).toBe(
        'https://api.example.com/health',
      );

      const locNoSlashDestBare = parseConfig(
        'nginx',
        `server {\n  location /api {\n    proxy_pass https://api.example.com;\n  }\n}`,
      );
      expect(traceUrl('https://myapp.com/api/health', locNoSlashDestBare.rules).finalUrl).toBe(
        'https://api.example.com/api/health',
      );

      const locNoSlashDestSub = parseConfig(
        'nginx',
        `server {\n  location /api {\n    proxy_pass https://api.example.com/v2;\n  }\n}`,
      );
      expect(traceUrl('https://myapp.com/api/health', locNoSlashDestSub.rules).finalUrl).toBe(
        'https://api.example.com/v2/health',
      );
      expect(traceUrl('https://myapp.com/api-docs', locNoSlashDestSub.rules).finalUrl).toBe(
        'https://api.example.com/v2-docs',
      );
      expect(traceUrl('https://myapp.com/api', locNoSlashDestSub.rules).finalUrl).toBe(
        'https://api.example.com/v2',
      );

      const locNoSlashDestSubSlash = parseConfig(
        'nginx',
        `server {\n  location /api {\n    proxy_pass https://api.example.com/v2/;\n  }\n}`,
      );
      expect(traceUrl('https://myapp.com/api/health', locNoSlashDestSubSlash.rules).finalUrl).toBe(
        'https://api.example.com/v2/health',
      );

      const locSlashDestSubNoSlash = parseConfig(
        'nginx',
        `server {\n  location /api/ {\n    proxy_pass https://api.example.com/v2;\n  }\n}`,
      );
      expect(traceUrl('https://myapp.com/api/health', locSlashDestSubNoSlash.rules).finalUrl).toBe(
        'https://api.example.com/v2health',
      );

      const locSlashDestRoot = parseConfig(
        'nginx',
        `server {\n  location /api/ {\n    proxy_pass https://api.example.com/;\n  }\n}`,
      );
      expect(traceUrl('https://myapp.com/api/', locSlashDestRoot.rules).finalUrl).toBe(
        'https://api.example.com/',
      );
    });

    it('normalizes localhost:3000/foo, myapp.com:8080/blog, bare domains, and combined ?query#frag cleanly', () => {
      const local = parseInputUrl('localhost:3000/foo');
      expect(local.isAbsolute).toBe(true);
      expect(local.normalizedScheme).toBe(true);
      expect(local.origin).toBe('https://localhost:3000');
      expect(local.host).toBe('localhost:3000');
      expect(local.pathname).toBe('/foo');

      const withPort = parseInputUrl('myapp.com:8080/blog?a=1#frag');
      expect(withPort.isAbsolute).toBe(true);
      expect(withPort.normalizedScheme).toBe(true);
      expect(withPort.origin).toBe('https://myapp.com:8080');
      expect(withPort.pathname).toBe('/blog');
      expect(withPort.search).toBe('?a=1');
      expect(withPort.ignoredHash).toBe('#frag');

      const bare = parseInputUrl('myapp.com');
      expect(bare.isAbsolute).toBe(true);
      expect(bare.normalizedScheme).toBe(true);
      expect(bare.origin).toBe('https://myapp.com');
      expect(bare.pathname).toBe('/');

      const parsed = parseConfig('netlify', '/blog /articles 301');
      const res = traceUrl('myapp.com/blog?a=1#frag', parsed.rules);
      expect(res.normalizedScheme).toBe(true);
      expect(res.ignoredHash).toBe('#frag');
      expect(res.warnings).toHaveLength(2);
      expect(res.finalUrl).toBe('https://myapp.com/articles?a=1');

      const js = parseInputUrl('javascript:alert(1)');
      expect(js.isAbsolute).toBe(false);
      expect(js.normalizedScheme).toBeUndefined();
      const data = parseInputUrl('data:text/html,hi');
      expect(data.isAbsolute).toBe(false);
      expect(data.normalizedScheme).toBeUndefined();
    });

    it('classifies catch-all rules consistently across Netlify, Vercel, Next.js, and Nginx', () => {
      const cases: Array<{ platform: 'netlify' | 'vercel' | 'nextjs' | 'nginx'; config: string; testUrl: string }> = [
        { platform: 'netlify', config: '/* /index.html 200', testUrl: '/anything' },
        { platform: 'netlify', config: '* /index.html 200', testUrl: '/anything' },
        {
          platform: 'vercel',
          config: JSON.stringify({ rewrites: [{ source: '/(.*)', destination: '/index.html' }] }),
          testUrl: '/anything',
        },
        {
          platform: 'vercel',
          config: JSON.stringify({ rewrites: [{ source: '/(.*)', destination: '/index.html' }] }),
          testUrl: '/',
        },
        {
          platform: 'vercel',
          config: JSON.stringify({ rewrites: [{ source: '/:path*', destination: '/index.html' }] }),
          testUrl: '/anything',
        },
        {
          platform: 'nextjs',
          config: `const nextConfig = { async rewrites() { return [{ source: "/:path*", destination: "/index.html" }]; } }; export default nextConfig;`,
          testUrl: '/anything',
        },
        {
          platform: 'nginx',
          config: `server {\n  location / {\n    try_files $uri $uri/ /index.html;\n  }\n}`,
          testUrl: '/anything',
        },
        {
          platform: 'nginx',
          config: `server {\n  rewrite ^/(.*)$ /index.html break;\n}`,
          testUrl: '/anything',
        },
      ];

      for (const c of cases) {
        const parsed = parseConfig(c.platform, c.config);
        expect(parsed.rules.length, `${c.platform}: ${c.config}`).toBe(1);
        const trace = traceUrl(c.testUrl, parsed.rules);
        expect(trace.outcome, `${c.platform} ${c.testUrl}`).toBe('final-match');
        expect(trace.isCatchAllMatch, `${c.platform} ${c.config}`).toBe(true);
      }
    });
  });
});
