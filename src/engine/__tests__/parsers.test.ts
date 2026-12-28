import { describe, expect, it } from 'vitest';
import { parseNetlify, parseNextJs, parseNginx, parseVercel } from '../parsers';

describe('Multi-platform parsers (Step 1B)', () => {
  it('parses Netlify comments, splats, :params, and forced 301! rules', () => {
    const res = parseNetlify('# comment\n/old/* /new/:splat 301!\n/blog/:slug /posts/:slug 200');
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toHaveLength(2);
    expect(res.rules[0]).toMatchObject({ statusCode: 301, force: true, kind: 'redirect' });
    expect(res.rules[1]).toMatchObject({ statusCode: 200, kind: 'rewrite' });
  });

  it('parses Vercel redirects & rewrites with :path* and permanent flags', () => {
    const res = parseVercel(
      JSON.stringify({
        redirects: [{ source: '/a/:path*', destination: '/b/:path*', permanent: true }],
        rewrites: [{ source: '/api/:path*', destination: 'https://api.example.com/:path*' }],
      }),
    );
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toHaveLength(2);
    expect(res.rules[0].statusCode).toBe(308);
    expect(res.rules[1].statusCode).toBe(200);
  });

  it('parses Next.js config statically without eval()', () => {
    const res = parseNextJs(`
      module.exports = {
        async redirects() {
          return [{ source: '/docs/:id(\\\\d+)', destination: '/v2/:id', permanent: false }];
        }
      };
    `);
    expect(res.errors).toHaveLength(0);
    expect(res.rules[0]).toMatchObject({ source: '/docs/:id(\\d+)', statusCode: 307 });
  });

  it('parses Nginx rewrite and location return directives', () => {
    const res = parseNginx(`
      server {
        rewrite ^/old/(.*)$ /new/$1 permanent;
        location /legacy { return 301 /modern; }
      }
    `);
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toHaveLength(2);
    expect(res.rules[0]).toMatchObject({ source: '^/old/(.*)$', destination: '/new/$1', statusCode: 301 });
    expect(res.rules[1]).toMatchObject({ source: '/legacy*', destination: '/modern', statusCode: 301 });
  });
});
