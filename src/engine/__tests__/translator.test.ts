import { describe, expect, it } from 'vitest';
import { parseConfig } from '../parsers';
import { translateConfig } from '../translator';
import { traceUrl } from '../matcher';

describe('Cross-platform translator (Step 2B)', () => {
  it('translates Netlify splats to Vercel :splat* with force-flag note', () => {
    const parsed = parseConfig('netlify', '/docs/* /help/:splat 301!');
    const res = translateConfig(parsed.rules, 'netlify', 'vercel');
    expect(res.output).toContain('"/docs/:splat*"');
    expect(res.lossyCount).toBeGreaterThan(0);
    expect(res.notes.some((n) => n.includes('Vercel'))).toBe(true);
  });

  it('translates Vercel rules to Nginx rewrite syntax', () => {
    const parsed = parseConfig(
      'vercel',
      JSON.stringify({ redirects: [{ source: '/blog/:slug', destination: '/news/:slug', permanent: true }] }),
    );
    const res = translateConfig(parsed.rules, 'vercel', 'nginx');
    expect(res.output).toContain('rewrite ^/blog/([^/]+)$ /news/$1 permanent;');
  });

  it('Fix 1a: emits trailing-slash prefix proxy_pass without $1 for /api/* splat', () => {
    const parsed = parseConfig('netlify', '/api/* https://api.routetrace.dev/:splat 200!');
    const res = translateConfig(parsed.rules, 'netlify', 'nginx');
    expect(res.output).toContain('location /api/ {');
    expect(res.output).toContain('proxy_pass https://api.routetrace.dev/;');
    expect(res.output).not.toContain('proxy_pass https://api.routetrace.dev/$1');
  });

  it('Fix 1b: emits regex location with $1$is_args$args when destination has custom subpath', () => {
    const parsed = parseConfig('netlify', '/api/* https://api.routetrace.dev/v2/:splat 200!');
    const res = translateConfig(parsed.rules, 'netlify', 'nginx');
    expect(res.output).toContain('location ~ ^/api/(.*)$ {');
    expect(res.output).toContain('proxy_pass https://api.routetrace.dev/v2/$1$is_args$args;');
  });

  it('Fix 2: translates SPA catch-all /* /index.html 200 to try_files inside location /', () => {
    const parsed = parseConfig(
      'netlify',
      '/api/* https://api.routetrace.dev/:splat 200!\n/* /index.html 200',
    );
    const res = translateConfig(parsed.rules, 'netlify', 'nginx');
    expect(res.output).not.toContain('rewrite ^/(.*)$ /index.html break;');
    expect(res.output).toContain('location / {\n    try_files $uri $uri/ /index.html;\n  }');
    // Ensure location / comes AFTER location /api/
    expect(res.output.indexOf('location /api/')).toBeLessThan(res.output.indexOf('location / {'));
  });

  it('Fix 3a: warns on Vercel & Next.js when redirects appear below rewrites in Netlify', () => {
    const cfg = [
      '/* /index.html 200',
      '/pricing /plans 301',
      '/about /company 302',
    ].join('\n');
    const parsed = parseConfig('netlify', cfg);

    const vercelRes = translateConfig(parsed.rules, 'netlify', 'vercel');
    expect(vercelRes.lossyCount).toBeGreaterThan(0);
    expect(vercelRes.notes.some((n) => n.toLowerCase().includes('precedence'))).toBe(true);
    expect(vercelRes.notes.some((n) => n.includes('Vercel'))).toBe(true);

    const nextRes = translateConfig(parsed.rules, 'netlify', 'nextjs');
    expect(nextRes.lossyCount).toBeGreaterThan(0);
    expect(nextRes.notes.some((n) => n.toLowerCase().includes('precedence'))).toBe(true);
    expect(nextRes.notes.some((n) => n.includes('Next.js'))).toBe(true);
  });

  it('Fix 3b: warns that Next.js permanent: true/false emits 308/307 instead of 301/302', () => {
    const parsed = parseConfig('netlify', '/old /new 301\n/tmp /stage 302');
    const res = translateConfig(parsed.rules, 'netlify', 'nextjs');
    expect(res.lossyCount).toBeGreaterThan(0);
    expect(res.notes.some((n) => n.includes('308/307') && n.includes('301/302'))).toBe(true);
  });

  it('Fix 3c: emits "/(.*)" for bare Vercel catch-all /* so root "/" matches', () => {
    const parsed = parseConfig('netlify', '/* /index.html 200');
    const res = translateConfig(parsed.rules, 'netlify', 'vercel');
    const json = JSON.parse(res.output) as { rewrites: Array<{ source: string; destination: string }> };
    expect(json.rewrites[0]).toEqual({ source: '/(.*)', destination: '/index.html' });
  });

  it('UI support: multi-hop redirect chain reports totalRedirects > 1 for amber badge', () => {
    const parsed = parseConfig(
      'netlify',
      [
        '/blog/old-post /news/old-post 301',
        '/news/old-post /archive/old-post 301',
        '/archive/old-post /articles/2026/old-post 301',
        '/* /index.html 200',
      ].join('\n'),
    );
    const trace = traceUrl('https://myapp.com/blog/old-post?ref=twitter', parsed.rules);
    expect(trace.outcome).toBe('final-match');
    expect(trace.finalStatus).toBe(200);
    expect(trace.totalRedirects).toBe(3);
  });

  it('Nginx -> Netlify: converts simple regex capture groups to :param1 / :param2 with lossy warning', () => {
    const parsed = parseConfig(
      'nginx',
      'rewrite ^/v1/([a-z]+)/([0-9]+)$ /v2/$1/$2 last;',
    );
    const res = translateConfig(parsed.rules, 'nginx', 'netlify');
    expect(res.output).toContain('/v1/:param1/:param2  /v2/:param1/:param2  200');
    expect(res.output).not.toContain('([a-z]+)');
    expect(res.output).not.toContain('([0-9]+)');
    expect(res.output).not.toContain('$1');
    expect(res.output).not.toContain('$2');
    expect(res.lossyCount).toBeGreaterThan(0);
    expect(res.notes.some((n) => n.toLowerCase().includes('relaxed') || n.toLowerCase().includes('regex'))).toBe(true);
  });

  it('Nginx -> Netlify: comments out unsupported regexes (alternation, lookahead, nested groups)', () => {
    const cases = [
      {
        name: 'alternation |',
        config: 'rewrite ^/(foo|bar)/(.*)$ /baz/$2 permanent;',
      },
      {
        name: 'lookahead (?',
        config: 'rewrite ^/docs/(?!api/)(.*)$ /guide/$1 permanent;',
      },
      {
        name: 'nested capture groups',
        config: 'rewrite ^/a/(([a-z]+)/([0-9]+))$ /b/$1 permanent;',
      },
    ];

    for (const tc of cases) {
      const parsed = parseConfig('nginx', tc.config);
      const res = translateConfig(parsed.rules, 'nginx', 'netlify');
      expect(res.output, tc.name).toContain('# [UNSUPPORTED REGEX]');
      expect(res.lossyCount, tc.name).toBeGreaterThan(0);
      expect(
        res.notes.some((n) => n.toLowerCase().includes('unsupported')),
        tc.name,
      ).toBe(true);
    }
  });

  it('Nginx -> Netlify: preserves location prefix on bare proxy_pass and strips on trailing-slash proxy_pass', () => {
    const bareParsed = parseConfig(
      'nginx',
      [
        'server {',
        '  location /api/ {',
        '    proxy_pass https://api.routetrace.dev;',
        '  }',
        '}',
      ].join('\n'),
    );
    const bareRes = translateConfig(bareParsed.rules, 'nginx', 'netlify');
    expect(bareRes.output).toContain('/api/*  https://api.routetrace.dev/api/:splat  200');

    const slashParsed = parseConfig(
      'nginx',
      [
        'server {',
        '  location /api/ {',
        '    proxy_pass https://api.routetrace.dev/;',
        '  }',
        '}',
      ].join('\n'),
    );
    const slashRes = translateConfig(slashParsed.rules, 'nginx', 'netlify');
    expect(slashRes.output).toContain('/api/*  https://api.routetrace.dev/:splat  200');
  });

  it('Nginx -> Netlify: translates simple splat regex to /* and :splat', () => {
    const parsed = parseConfig('nginx', 'rewrite ^/old/(.*)$ /new/$1 permanent;');
    const res = translateConfig(parsed.rules, 'nginx', 'netlify');
    expect(res.output).toContain('/old/*  /new/:splat  301');
  });

  it('Next.js -> Netlify: emits 200! and lossy warning for beforeFiles rewrite', () => {
    const cfg = `
const nextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/healthz", destination: "/api/health" },
      ],
    };
  },
};
export default nextConfig;
`;
    const parsed = parseConfig('nextjs', cfg);
    const res = translateConfig(parsed.rules, 'nextjs', 'netlify');
    expect(res.output).toContain('/healthz  /api/health  200!');
    expect(res.lossyCount).toBeGreaterThan(0);
    expect(
      res.notes.some((n) => n.includes('beforeFiles') && n.includes('fallback')),
    ).toBe(true);
  });

  it('Next.js -> Netlify: reports lossyCount > 0 and phase warning for fallback rewrite', () => {
    const cfg = `
const nextConfig = {
  async rewrites() {
    return {
      fallback: [
        { source: "/:path*", destination: "https://legacy.example.com/:path*" },
      ],
    };
  },
};
export default nextConfig;
`;
    const parsed = parseConfig('nextjs', cfg);
    const res = translateConfig(parsed.rules, 'nextjs', 'netlify');
    expect(res.output).toContain('/*  https://legacy.example.com/:splat  200');
    expect(res.lossyCount).toBeGreaterThan(0);
    expect(
      res.notes.some((n) => n.includes('fallback') && n.includes('beforeFiles')),
    ).toBe(true);
  });
});
