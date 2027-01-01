import { describe, expect, it } from 'vitest';
import { decodeShareState, encodeShareState } from '../../utils/share';
import { parseConfig } from '../parsers';
import { analyzeConfig } from '../analyzer';
import { applyDestination, compilePattern, matchRule, parseInputUrl, traceUrl } from '../matcher';
import type { Platform, RouteRule } from '../types';

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function measureMs(fn: () => void): number {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

describe('Security Fuzz: #share= / #rt= decoder', () => {
  it('handles malformed Base64, corrupted LZ-String, and percent-encoding garbage without throwing', () => {
    const malformedHashes = [
      '',
      '#',
      '#share=',
      '#rt=',
      '#share=!!!not-base64!!!',
      '#share=a',
      '#share=abc',
      '#share====',
      '#share=%E0%A4%A',
      '#share=%ZZ%YY%XX',
      '#share=%00%01%02%FF',
      '#share=' + encodeURIComponent('%E0%A4%A'),
      '#share=' + toBase64Url('not json at all'),
      '#share=' + toBase64Url('{"platform":"netlify"'),
      '#share=' + toBase64Url(String.fromCharCode(0xff, 0xfe, 0x00, 0x01)),
      '#rt=' + 'A'.repeat(129),
      '#share=NobwRAdghgtgpmAXGKAHVA', // truncated LZ-String
      '#share=\uD800\uDC00\u0000\uFEFF',
      '#share=foo&bar=baz',
      '#other=123#share=INVALID',
    ];

    for (const hash of malformedHashes) {
      let result: ReturnType<typeof decodeShareState> = null;
      expect(() => {
        result = decodeShareState(hash);
      }).not.toThrow();
      expect(result).toBeNull();
    }
  });

  it('rejects oversized payloads (500KB+) cleanly without memory DoS or stalling', () => {
    // 1. 550KB raw garbage payload
    const hugeGarbage = `#share=${'A'.repeat(550_000)}`;
    const garbageMs = measureMs(() => {
      expect(decodeShareState(hugeGarbage)).toBeNull();
    });
    expect(garbageMs, `550KB garbage took ${garbageMs.toFixed(1)}ms`).toBeLessThan(250);

    // 2. 550KB valid Base64URL JSON payload
    const hugeJson = JSON.stringify({
      platform: 'netlify',
      config: `/a /b 301\n`.repeat(50_000),
      url: '/a',
    });
    expect(hugeJson.length).toBeGreaterThan(500_000);
    const hugeB64 = `#share=${toBase64Url(hugeJson)}`;
    const b64Ms = measureMs(() => {
      expect(decodeShareState(hugeB64)).toBeNull();
    });
    expect(b64Ms, `550KB Base64URL JSON took ${b64Ms.toFixed(1)}ms`).toBeLessThan(250);

    // 3. LZ-String compression bomb: ~500KB+ highly compressible config compressed to tiny hash
    const bombConfig = 'A'.repeat(600_000);
    const bombEncoded = encodeShareState({
      platform: 'netlify',
      config: bombConfig,
      url: '/',
    });
    expect(bombEncoded.length).toBeLessThan(10_000); // tiny wire size, huge decoded size
    const bombMs = measureMs(() => {
      expect(decodeShareState(`#share=${bombEncoded}`)).toBeNull();
    });
    expect(bombMs, `600KB LZ bomb took ${bombMs.toFixed(1)}ms`).toBeLessThan(250);
  });

  it('prevents prototype pollution via __proto__, constructor, and prototype payloads', () => {
    const pollutionPayloads = [
      '{"__proto__":{"polluted":true},"platform":"netlify","config":"/a /b 301","url":"/a"}',
      '{"constructor":{"prototype":{"polluted":true}},"platform":"netlify","config":"/a /b 301","url":"/a"}',
      '{"prototype":{"polluted":true},"platform":"netlify","config":"/a /b 301","url":"/a"}',
      '{"platform":"__proto__","config":"/a /b 301","url":"/a"}',
      '{"platform":"constructor","config":"/a /b 301","url":"/a"}',
      '{"platform":"prototype","config":"/a /b 301","url":"/a"}',
      '{"platform":"netlify","config":"/a /b 301","url":"/a","extra":{"__proto__":{"polluted":true}}}',
    ];

    for (const json of pollutionPayloads) {
      const fromB64 = decodeShareState(`#share=${toBase64Url(json)}`);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call({}, 'polluted')).toBe(false);
      if (fromB64) {
        expect(Object.keys(fromB64).sort()).toEqual(['config', 'platform', 'url']);
        expect(Object.prototype.hasOwnProperty.call(fromB64, '__proto__')).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(fromB64, 'constructor')).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(fromB64, 'prototype')).toBe(false);
      }
    }
  });

  it('rejects non-string field types and non-object JSON roots', () => {
    const invalidObjects = [
      'null',
      'true',
      '42',
      '"hello"',
      '[]',
      '[{"platform":"netlify","config":"/a /b 301","url":"/a"}]',
      JSON.stringify({ platform: 'netlify', config: 12345, url: '/a' }),
      JSON.stringify({ platform: 'netlify', config: { nested: true }, url: '/a' }),
      JSON.stringify({ platform: 'netlify', config: ['/a /b 301'], url: '/a' }),
      JSON.stringify({ platform: 'netlify', config: null, url: '/a' }),
      JSON.stringify({ platform: 'netlify', config: '/a /b 301', url: 999 }),
      JSON.stringify({ platform: 'netlify', config: '/a /b 301', url: false }),
      JSON.stringify({ platform: 'netlify', config: '/a /b 301', url: ['https://x.com'] }),
      JSON.stringify({ platform: 'toString', config: '/a /b 301', url: '/a' }),
      JSON.stringify({ platform: 123, config: '/a /b 301', url: '/a' }),
    ];

    for (const json of invalidObjects) {
      expect(decodeShareState(`#share=${toBase64Url(json)}`)).toBeNull();
    }
  });

  it('handles XSS payloads, javascript:/data: URLs, and null bytes safely as inert data', () => {
    const nastyCases = [
      {
        platform: 'netlify' as Platform,
        config: '<script>alert(1)</script>\n/x /y 302',
        url: 'javascript:alert(1)',
      },
      {
        platform: 'vercel' as Platform,
        config: '{"redirects":[{"source":"/a","destination":"data:text/html,<script>alert(1)</script>","permanent":false}]}',
        url: 'data:text/html,<svg onload=alert(1)>',
      },
      {
        platform: 'nextjs' as Platform,
        config: 'module.exports = { async redirects() { return [{ source: "/\\u0000", destination: "/b", permanent: true }]; } };',
        url: '/test\u0000path<img src=x onerror=alert(1)>',
      },
      {
        platform: 'nginx' as Platform,
        config: 'rewrite ^/old/(.*)$ https://evil.example/$1 redirect;\u0000',
        url: 'JaVaScRiPt:alert(document.domain)',
      },
    ];

    for (const payload of nastyCases) {
      const encoded = encodeShareState(payload);
      const decoded = decodeShareState(`#share=${encoded}`);
      expect(decoded).toEqual(payload);

      // Ensure parsers, analyzer, and tracer handle decoded hostile strings without throwing
      expect(() => {
        const parsed = parseConfig(decoded!.platform, decoded!.config);
        analyzeConfig(parsed);
        traceUrl(decoded!.url, parsed.rules);
      }).not.toThrow();
    }
  });
});

describe('Security Fuzz: Matcher & applyDestination prototype safety', () => {
  it('does not pollute Object.prototype or interpolate prototype properties via param names', () => {
    const rule: RouteRule = {
      id: 'proto-1',
      platform: 'netlify',
      line: 1,
      raw: '/:toString/:constructor /out/:valueOf/:toString 302',
      source: '/:toString/:constructor',
      destination: '/out/:valueOf/:toString',
      statusCode: 302,
      kind: 'redirect',
    };

    const hit = matchRule(rule, parseInputUrl('/hello/world'));
    expect(hit.matched).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // `:valueOf` was NOT captured from URL; it must NOT resolve to Object.prototype.valueOf!
    const { url } = applyDestination('/out/:valueOf/:toString', hit.params, '');
    expect(url).not.toContain('function');
    expect(url).not.toContain('[native code]');
  });

  it('does not allow __proto__ capture param to pollute globals', () => {
    const rule: RouteRule = {
      id: 'proto-2',
      platform: 'netlify',
      line: 1,
      raw: '/:__proto__ /out/:__proto__ 302',
      source: '/:__proto__',
      destination: '/out/:__proto__',
      statusCode: 302,
      kind: 'redirect',
    };

    const res = matchRule(rule, parseInputUrl('/polluted'));
    expect(res.matched).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.toString).toBeTypeOf('function');
  });
});

describe('Security Fuzz: ReDoS resistance across Nginx, Vercel, Next.js, and Netlify', () => {
  const MAX_ALLOWED_MS = 250;

  const evilPatterns = [
    { name: 'nested quantifier ^/(a+)+$', pattern: '^/(a+)+$', input: `/${'a'.repeat(23)}!` },
    { name: 'nested alpha ^/([a-zA-Z]+)*$', pattern: '^/([a-zA-Z]+)*$', input: `/${'a'.repeat(23)}!` },
    { name: 'overlapping alt ^/(a|a?)+$', pattern: '^/(a|a?)+$', input: `/${'a'.repeat(21)}!` },
    { name: 'overlapping alt ^/(a|aa)+$', pattern: '^/(a|aa)+$', input: `/${'a'.repeat(30)}!` },
    { name: 'catastrophic nginx path', pattern: '^/api/([a-z0-9]+)+$', input: `/api/${'a'.repeat(23)}!` },
  ];

  it('Nginx regex rewrite rules do not freeze (>250ms) on pathological regexes', () => {
    for (const { name, pattern, input } of evilPatterns) {
      const config = `server {\n  rewrite ${pattern} /target last;\n}`;
      const elapsed = measureMs(() => {
        const parsed = parseConfig('nginx', config);
        analyzeConfig(parsed);
        traceUrl(input, parsed.rules);
      });
      expect(elapsed, `Nginx [${name}] took ${elapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);
    }
  });

  it('Vercel legacy routes regex rules do not freeze (>250ms) on pathological regexes', () => {
    for (const { name, pattern, input } of evilPatterns) {
      const config = JSON.stringify({
        routes: [{ src: pattern, dest: '/target' }],
      });
      const elapsed = measureMs(() => {
        const parsed = parseConfig('vercel', config);
        analyzeConfig(parsed);
        traceUrl(input, parsed.rules);
      });
      expect(elapsed, `Vercel [${name}] took ${elapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);
    }
  });

  it('Next.js inline param regex constraints do not freeze (>250ms)', () => {
    const nextjsConstraints = [
      { name: 'inline (a+)+', constraint: '(a+)+', input: `/${'a'.repeat(23)}!` },
      { name: 'inline ([a-zA-Z]+)*', constraint: '([a-zA-Z]+)*', input: `/${'a'.repeat(23)}!` },
      { name: 'inline (a|a?)+', constraint: '(a|a?)+', input: `/${'a'.repeat(21)}!` },
    ];

    for (const { name, constraint, input } of nextjsConstraints) {
      const config = `module.exports = {
        async redirects() {
          return [{ source: '/:id(${constraint})', destination: '/ok/:id', permanent: true }];
        }
      };`;
      const elapsed = measureMs(() => {
        const parsed = parseConfig('nextjs', config);
        analyzeConfig(parsed);
        traceUrl(input, parsed.rules);
      });
      expect(elapsed, `Next.js [${name}] took ${elapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);
    }
  });

  it('Netlify inline regex constraints and matchRule/compilePattern handle oversized patterns safely', () => {
    const hugeRegexRule: RouteRule = {
      id: 'huge-re',
      platform: 'nginx',
      line: 1,
      raw: `rewrite ^/${'(a|b)'.repeat(1200)}$ /x last;`,
      source: `^/${'(a|b)'.repeat(1200)}$`,
      destination: '/x',
      statusCode: 302,
      kind: 'redirect',
      isRegex: true,
    };

    const elapsed = measureMs(() => {
      const compiled = compilePattern(hugeRegexRule);
      expect(compiled).toBeNull();
      matchRule(hugeRegexRule, parseInputUrl('/ababab'));
    });
    expect(elapsed, `Huge regex (6KB) took ${elapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);

    const netlifyInline = `/items/:id((a+)+) /dest/:id 302`;
    const inlineElapsed = measureMs(() => {
      const parsed = parseConfig('netlify', netlifyInline);
      analyzeConfig(parsed);
      traceUrl(`/items/${'a'.repeat(23)}!`, parsed.rules);
    });
    expect(inlineElapsed, `Netlify inline (a+)+ took ${inlineElapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);
  });

  it('blocks case-insensitive ambiguous alternation in Nginx location ~* rules', () => {
    const ciNginx = `server {\n  location ~* ^/(a|A)+$ {\n    return 302 /target;\n  }\n}`;
    const ciElapsed = measureMs(() => {
      const parsed = parseConfig('nginx', ciNginx);
      analyzeConfig(parsed);
      traceUrl(`/${'a'.repeat(23)}!`, parsed.rules);
    });
    expect(ciElapsed, `Nginx ~* ^/(a|A)+$ took ${ciElapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);

    // Direct matcher check with location:~* flag
    const ciRule: RouteRule = {
      id: 'ci-alt',
      platform: 'nginx',
      line: 1,
      raw: 'location ~* ^/(a|A)+$',
      source: '^/(a|A)+$',
      destination: '/target',
      statusCode: 302,
      kind: 'redirect',
      isRegex: true,
      flags: ['location:~*'],
    };
    const directElapsed = measureMs(() => {
      expect(compilePattern(ciRule)).toBeNull();
      matchRule(ciRule, parseInputUrl(`/${'a'.repeat(23)}!`));
    });
    expect(directElapsed, `Direct location:~* ^/(a|A)+$ took ${directElapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);
  });

  it('blocks consecutive unquantified (.*) splat groups in Netlify and Nginx', () => {
    // 1. Consecutive unquantified (.*) splat groups in Netlify (/********x)
    const multiSplatNetlify = `/********x /dest 302`;
    const splatElapsed = measureMs(() => {
      const parsed = parseConfig('netlify', multiSplatNetlify);
      analyzeConfig(parsed);
      traceUrl(`/${'a'.repeat(35)}!`, parsed.rules);
    });
    expect(splatElapsed, `Netlify /********x took ${splatElapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);
  });

  it('blocks consecutive unquantified (.*) capture groups in Nginx rewrite rules', () => {
    const multiGroupNginx = `server {\n  rewrite ^/${'(.*)'.repeat(8)}x$ /dest last;\n}`;
    const nginxGroupElapsed = measureMs(() => {
      const parsed = parseConfig('nginx', multiGroupNginx);
      analyzeConfig(parsed);
      traceUrl(`/${'a'.repeat(35)}!`, parsed.rules);
    });
    expect(nginxGroupElapsed, `Nginx 8x (.*) took ${nginxGroupElapsed.toFixed(1)}ms`).toBeLessThan(MAX_ALLOWED_MS);
  });
});
