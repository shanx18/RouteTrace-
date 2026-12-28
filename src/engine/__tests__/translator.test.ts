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
});
