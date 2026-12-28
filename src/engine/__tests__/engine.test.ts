import { describe, expect, it } from 'vitest';
import { parseConfig, parseNetlify, parseNextJs, parseNginx, parseVercel } from '../parsers';
import { traceUrl } from '../matcher';
import { analyzeConfig } from '../analyzer';
import { translateConfig } from '../translator';
import { SAMPLE_CONFIGS } from '../../data/samples';

describe('Netlify _redirects parser', () => {
  it('parses redirects, rewrites, comments, and force flags with exact line numbers', () => {
    const cfg = [
      '# Comment line',
      '',
      '/old /new 301',
      '/api/* https://api.backend.io/:splat 200!',
      '/blog/:slug /articles/:slug 302',
      '/deleted /404.html 410',
    ].join('\n');

    const res = parseNetlify(cfg);
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toHaveLength(4);
    expect(res.rules[0]).toMatchObject({ line: 3, source: '/old', destination: '/new', statusCode: 301, kind: 'redirect' });
    expect(res.rules[1]).toMatchObject({ line: 4, statusCode: 200, kind: 'rewrite', force: true });
    expect(res.rules[2]).toMatchObject({ line: 5, source: '/blog/:slug', destination: '/articles/:slug', statusCode: 302 });
    expect(res.rules[3]).toMatchObject({ line: 6, statusCode: 410, kind: 'status' });
  });

  it('defaults omitted status code to 302', () => {
    const res = parseNetlify('/home /');
    expect(res.rules[0].statusCode).toBe(302);
  });

  it('parses query parameter conditions', () => {
    const res = parseNetlify('/store id=:id /items/:id 301');
    expect(res.rules[0].conditions).toEqual([{ type: 'query', key: 'id', value: ':id' }]);
  });

  it('reports syntax errors for incomplete lines', () => {
    const res = parseNetlify('/only-source');
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].line).toBe(1);
  });

  it('warns on unusual status codes', () => {
    const res = parseNetlify('/a /b 299');
    expect(res.warnings).toHaveLength(1);
  });

  it('handles inline comments cleanly', () => {
    const res = parseNetlify('/a /b 301 # move to b');
    expect(res.rules).toHaveLength(1);
    expect(res.rules[0].destination).toBe('/b');
    expect(res.rules[0].statusCode).toBe(301);
  });
});

describe('Vercel vercel.json parser', () => {
  it('parses redirects and rewrites with exact object line numbers', () => {
    const cfg = `{
  "redirects": [
    {
      "source": "/old/:slug",
      "destination": "/new/:slug",
      "permanent": true
    },
    {
      "source": "/temp",
      "destination": "/target",
      "permanent": false
    }
  ],
  "rewrites": [
    {
      "source": "/docs/:path*",
      "destination": "/help/:path*"
    }
  ]
}`;
    const res = parseVercel(cfg);
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toHaveLength(3);
    expect(res.rules[0]).toMatchObject({ line: 3, endLine: 7, statusCode: 308, kind: 'redirect' });
    expect(res.rules[1]).toMatchObject({ line: 8, endLine: 12, statusCode: 307, kind: 'redirect' });
    expect(res.rules[2]).toMatchObject({ line: 15, endLine: 18, statusCode: 200, kind: 'rewrite' });
  });

  it('respects explicit statusCode over permanent flag', () => {
    const cfg = JSON.stringify({ redirects: [{ source: '/a', destination: '/b', statusCode: 301 }] });
    const res = parseVercel(cfg);
    expect(res.rules[0].statusCode).toBe(301);
  });

  it('parses has conditions', () => {
    const cfg = JSON.stringify({
      redirects: [{ source: '/x', destination: '/y', permanent: false, has: [{ type: 'query', key: 'beta', value: '1' }] }],
    });
    const res = parseVercel(cfg);
    expect(res.rules[0].conditions).toEqual([{ type: 'query', key: 'beta', value: '1' }]);
  });

  it('reports invalid JSON syntax cleanly', () => {
    const res = parseVercel('{ "redirects": [ }');
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].message).toContain('JSON syntax error');
  });

  it('warns when combining legacy routes with redirects', () => {
    const cfg = JSON.stringify({
      redirects: [{ source: '/a', destination: '/b', permanent: true }],
      routes: [{ src: '/c', dest: '/d' }],
    });
    const res = parseVercel(cfg);
    expect(res.warnings.length).toBeGreaterThan(0);
  });
});

describe('Next.js config parser', () => {
  it('parses async redirects() and rewrites() without executing code', () => {
    const cfg = `import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: '/blog/:slug',
        destination: '/news/:slug',
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: 'https://api.example.com/:path*',
      },
    ];
  },
};
export default nextConfig;`;
    const res = parseNextJs(cfg);
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toHaveLength(2);
    expect(res.rules[0]).toMatchObject({ source: '/blog/:slug', destination: '/news/:slug', statusCode: 308, kind: 'redirect' });
    expect(res.rules[1]).toMatchObject({ source: '/api/:path*', statusCode: 200, kind: 'rewrite' });
  });

  it('parses beforeFiles / afterFiles / fallback rewrite phases', () => {
    const cfg = `module.exports = {
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/promo', destination: '/campaigns/2026' }
      ],
      fallback: [
        { source: '/:path*', destination: 'https://legacy.example.com/:path*' }
      ]
    }
  }
}`;
    const res = parseNextJs(cfg);
    expect(res.rules).toHaveLength(2);
    expect(res.rules[0].flags).toContain('beforeFiles');
    expect(res.rules[1].flags).toContain('fallback');
  });

  it('ignores commented-out rules safely', () => {
    const cfg = `module.exports = {
  async redirects() {
    return [
      // { source: '/ignored', destination: '/nope', permanent: true },
      { source: '/active', destination: '/done', permanent: false }
    ];
  }
}`;
    const res = parseNextJs(cfg);
    expect(res.rules).toHaveLength(1);
    expect(res.rules[0].source).toBe('/active');
  });
});

describe('Nginx nginx.conf parser', () => {
  it('parses rewrite flags (permanent, redirect, last, break)', () => {
    const cfg = `server {
  rewrite ^/old/(.*)$ /new/$1 permanent;
  rewrite ^/tmp/(.*)$ /stage/$1 redirect;
  rewrite ^/inner/(.*)$ /core/$1 last;
  rewrite ^/static/(.*)$ /cdn/$1 break;
}`;
    const res = parseNginx(cfg);
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toHaveLength(4);
    expect(res.rules[0]).toMatchObject({ statusCode: 301, kind: 'redirect', isRegex: true });
    expect(res.rules[1]).toMatchObject({ statusCode: 302, kind: 'redirect' });
    expect(res.rules[2]).toMatchObject({ statusCode: 200, kind: 'rewrite', stopProcessing: false });
    expect(res.rules[3]).toMatchObject({ statusCode: 200, kind: 'rewrite', stopProcessing: true });
  });

  it('parses return directives inside location blocks', () => {
    const cfg = `server {
  location /pricing {
    return 301 /plans;
  }
}`;
    const res = parseNginx(cfg);
    expect(res.rules).toHaveLength(1);
    expect(res.rules[0]).toMatchObject({ source: '/pricing*', destination: '/plans', statusCode: 301 });
  });

  it('parses single-line location blocks and try_files fallback', () => {
    const cfg = `server {
  location = /health { return 200; }
  location / {
    try_files $uri $uri/ /index.html;
  }
}`;
    const res = parseNginx(cfg);
    expect(res.rules).toHaveLength(2);
    expect(res.rules[0]).toMatchObject({ source: '/health', statusCode: 200, kind: 'status' });
    expect(res.rules[1]).toMatchObject({ destination: '/index.html', kind: 'rewrite' });
  });
});

describe('URL matcher and live tracer', () => {
  it('traces a clean single-hop redirect and preserves query params', () => {
    const { rules } = parseNetlify('/blog/:slug /articles/:slug 301');
    const trace = traceUrl('https://myapp.com/blog/hello-world?ref=twitter', rules);
    expect(trace.outcome).toBe('final-match');
    expect(trace.finalUrl).toBe('https://myapp.com/articles/hello-world?ref=twitter');
    expect(trace.hops[0].statusCode).toBe(301);
    expect(trace.hops[0].params).toEqual({ slug: 'hello-world' });
    expect(trace.hops[0].queryPreserved).toBe(true);
  });

  it('traces multi-hop chains accurately', () => {
    const { rules } = parseNetlify('/a /b 301\n/b /c 302\n/c /final.html 200');
    const trace = traceUrl('/a', rules);
    expect(trace.outcome).toBe('final-match');
    expect(trace.finalUrl).toBe('/final.html');
    expect(trace.finalStatus).toBe(200);
    expect(trace.hops).toHaveLength(3);
  });

  it('detects 2-step infinite redirect loops (A -> B -> A)', () => {
    const { rules } = parseNetlify('/a /b 301\n/b /a 301');
    const trace = traceUrl('/a', rules);
    expect(trace.outcome).toBe('loop');
    expect(trace.loopLines).toEqual([1, 2]);
    expect(trace.hops[trace.hops.length - 1].kind).toBe('loop-detected');
  });

  it('detects self-referencing redirect loops', () => {
    const { rules } = parseNetlify('/docs/* /docs/:splat 301');
    const trace = traceUrl('/docs/intro', rules);
    expect(trace.outcome).toBe('loop');
    expect(trace.loopLines).toEqual([1]);
  });

  it('handles 200 rewrite as terminal without changing browser loop state', () => {
    const { rules } = parseNetlify('/* /index.html 200');
    const trace = traceUrl('/dashboard/settings', rules);
    expect(trace.outcome).toBe('final-match');
    expect(trace.finalStatus).toBe(200);
    expect(trace.hops).toHaveLength(1);
    expect(trace.hops[0].kind).toBe('rewrite');
  });

  it('stops on external redirects without looping', () => {
    const { rules } = parseNetlify('/github https://github.com/routetrace 302');
    const trace = traceUrl('https://myapp.com/github', rules);
    expect(trace.outcome).toBe('external-redirect');
    expect(trace.finalUrl).toBe('https://github.com/routetrace');
    expect(trace.hops[0].kind).toBe('external');
  });

  it('captures splat wildcards and nested catch-all params', () => {
    const { rules } = parseVercel(JSON.stringify({
      rewrites: [{ source: '/cdn/:path*', destination: '/assets/:path*' }],
    }));
    const trace = traceUrl('/cdn/img/2026/hero.png', rules);
    expect(trace.finalUrl).toBe('/assets/img/2026/hero.png');
    expect(trace.hops[0].params.path).toBe('img/2026/hero.png');
  });

  it('handles constrained regex parameters in Vercel/Next.js syntax', () => {
    const { rules } = parseNextJs(`module.exports = {
  async redirects() {
    return [{ source: '/orders/:id(\\\\d+)', destination: '/invoices/:id', permanent: true }];
  }
}`);
    expect(traceUrl('/orders/9021', rules).finalUrl).toBe('/invoices/9021');
    expect(traceUrl('/orders/abc', rules).outcome).toBe('passthrough');
  });

  it('returns passthrough when no rule matches', () => {
    const { rules } = parseNetlify('/old /new 301');
    const trace = traceUrl('/contact', rules);
    expect(trace.outcome).toBe('passthrough');
    expect(trace.finalStatus).toBe(200);
    expect(trace.hops[0].kind).toBe('passthrough');
  });

  it('matches query conditions during live tracing', () => {
    const { rules } = parseNetlify('/go target=:t /landing/:t 302');
    expect(traceUrl('/go?target=summer', rules).finalUrl).toBe('/landing/summer?target=summer');
    expect(traceUrl('/go?other=1', rules).outcome).toBe('passthrough');
  });

  it('handles nginx rewrite capture groups ($1, $2)', () => {
    const { rules } = parseNginx('rewrite ^/v1/([a-z]+)/([0-9]+)$ /v2/$1/$2 permanent;');
    const trace = traceUrl('/v1/users/42', rules);
    expect(trace.finalUrl).toBe('/v2/users/42');
    expect(trace.hops[0].params).toEqual({ $1: 'users', $2: '42' });
  });

  it('terminates on 410 Gone status rules', () => {
    const { rules } = parseNetlify('/legacy /gone.html 410');
    const trace = traceUrl('/legacy', rules);
    expect(trace.finalStatus).toBe(410);
    expect(trace.hops[0].kind).toBe('status');
  });
});

describe('Static conflict analyzer', () => {
  it('detects 2-rule and 3-rule infinite redirect loops', () => {
    const parsed = parseNetlify('/a /b 301\n/b /c 301\n/c /a 301');
    const diags = analyzeConfig(parsed);
    const loop = diags.find((d) => d.category === 'infinite-loop');
    expect(loop).toBeDefined();
    expect(loop?.severity).toBe('error');
    expect(loop?.title).toContain('3 rules');
  });

  it('detects catch-all rule shadowing subsequent rules', () => {
    const parsed = parseNetlify('/* /index.html 200\n/about /company 301');
    const diags = analyzeConfig(parsed);
    const shadow = diags.find((d) => d.category === 'shadowed-rule');
    expect(shadow).toBeDefined();
    expect(shadow?.line).toBe(2);
    expect(shadow?.relatedLines).toEqual([1]);
  });

  it('detects prefix wildcard shadowing specific route', () => {
    const parsed = parseNetlify('/blog/* /articles/:splat 301\n/blog/featured /spotlight 301');
    const diags = analyzeConfig(parsed);
    expect(diags.some((d) => d.category === 'shadowed-rule' && d.line === 2)).toBe(true);
  });

  it('detects duplicate exact rules', () => {
    const parsed = parseNetlify('/pricing /plans 301\n/pricing /billing 302');
    const diags = analyzeConfig(parsed);
    expect(diags.some((d) => d.category === 'duplicate-rule' && d.line === 2)).toBe(true);
  });

  it('detects open redirect risks in dynamic destinations', () => {
    const parsed = parseNetlify('/out/* https://:splat 302\n/redir/* //$1 302\n/next target=:url :url 302');
    const diags = analyzeConfig(parsed);
    const openRedirects = diags.filter((d) => d.category === 'open-redirect');
    expect(openRedirects.length).toBe(3);
  });

  it('detects long redirect chains (3+ hops)', () => {
    const parsed = parseNetlify('/step1 /step2 301\n/step2 /step3 301\n/step3 /final 301');
    const diags = analyzeConfig(parsed);
    expect(diags.some((d) => d.category === 'redirect-chain' && d.line === 1)).toBe(true);
  });

  it('reports zero errors/warnings on a clean well-ordered config', () => {
    const parsed = parseNetlify('/blog/featured /spotlight 301\n/blog/:slug /articles/:slug 301\n/* /index.html 200');
    const diags = analyzeConfig(parsed);
    expect(diags).toHaveLength(0);
  });

  it('does not falsely flag conditional rules as shadowing later rules', () => {
    const parsed = parseNetlify('/store country=US /us-store 302\n/store /global-store 302');
    const diags = analyzeConfig(parsed);
    expect(diags.some((d) => d.category === 'shadowed-rule' || d.category === 'duplicate-rule')).toBe(false);
  });
});

describe('Cross-platform translator', () => {
  it('translates Netlify _redirects to Vercel vercel.json', () => {
    const parsed = parseConfig('netlify', '/old/* /new/:splat 308\n/api/* https://api.dev/:splat 200!');
    const res = translateConfig(parsed.rules, 'netlify', 'vercel');
    const json = JSON.parse(res.output);
    expect(json.redirects[0]).toMatchObject({ source: '/old/:splat*', destination: '/new/:splat*', permanent: true });
    expect(json.rewrites[0]).toMatchObject({ source: '/api/:splat*', destination: 'https://api.dev/:splat*' });
    expect(res.lossyCount).toBeGreaterThan(0); // Force flag note
  });

  it('translates Vercel vercel.json to Next.js config', () => {
    const parsed = parseConfig('vercel', JSON.stringify({
      redirects: [{ source: '/a/:id', destination: '/b/:id', permanent: true }],
      rewrites: [{ source: '/proxy/:path*', destination: 'https://edge.dev/:path*' }],
    }));
    const res = translateConfig(parsed.rules, 'vercel', 'nextjs');
    expect(res.output).toContain('async redirects()');
    expect(res.output).toContain('async rewrites()');
    expect(res.output).toContain('permanent: true');
  });

  it('translates Netlify _redirects to Nginx nginx.conf', () => {
    const parsed = parseConfig('netlify', '/blog/:slug /posts/:slug 301\n/docs/* /help/:splat 302');
    const res = translateConfig(parsed.rules, 'netlify', 'nginx');
    expect(res.output).toContain('rewrite ^/blog/([^/]+)$ /posts/$1 permanent;');
    expect(res.output).toContain('rewrite ^/docs/(.*)$ /help/$1 redirect;');
  });

  it('translates Nginx nginx.conf back to Netlify _redirects', () => {
    const parsed = parseConfig('nginx', 'rewrite ^/old/(.*)$ /new/$1 permanent;');
    const res = translateConfig(parsed.rules, 'nginx', 'netlify');
    expect(res.output).toContain('/old/*  /new/:splat  301');
  });
});

describe('Sample configs verification', () => {
  it('parses every sample with zero syntax errors', () => {
    for (const sample of SAMPLE_CONFIGS) {
      const parsed = parseConfig(sample.platform, sample.content);
      expect(parsed.errors, `parse errors in ${sample.id}`).toHaveLength(0);
      expect(parsed.rules.length, `rules in ${sample.id}`).toBeGreaterThan(0);
    }
  });

  it('produces advertised diagnostics for each sample', () => {
    const byId = new Map(SAMPLE_CONFIGS.map((s) => [s.id, analyzeConfig(parseConfig(s.platform, s.content))]));
    const cats = (id: string) => new Set((byId.get(id) ?? []).map((d) => d.category));

    // netlify-chaos: Loop + Shadow + Open Redirect + Chain
    expect(cats('netlify-chaos').has('infinite-loop')).toBe(true);
    expect(cats('netlify-chaos').has('shadowed-rule')).toBe(true);
    expect(cats('netlify-chaos').has('open-redirect')).toBe(true);
    expect(cats('netlify-chaos').has('redirect-chain')).toBe(true);

    // vercel-conflicts: Cycle + Duplicate + Shadow + Open Redirect
    expect(cats('vercel-conflicts').has('infinite-loop')).toBe(true);
    expect(cats('vercel-conflicts').has('duplicate-rule')).toBe(true);
    expect(cats('vercel-conflicts').has('shadowed-rule')).toBe(true);
    expect(cats('vercel-conflicts').has('open-redirect')).toBe(true);

    // nextjs-phases: 3-rule loop + shadowed rule
    expect(cats('nextjs-phases').has('infinite-loop')).toBe(true);
    expect(cats('nextjs-phases').has('shadowed-rule')).toBe(true);

    // nginx-regex: self-loop + 2-step loop
    const nginxLoops = (byId.get('nginx-regex') ?? []).filter((d) => d.category === 'infinite-loop');
    expect(nginxLoops.length).toBeGreaterThanOrEqual(2);

    // clean-reference: 0 diagnostics
    expect(byId.get('clean-reference')).toHaveLength(0);
  });
});
