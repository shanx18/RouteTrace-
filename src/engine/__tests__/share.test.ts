import { describe, expect, it } from 'vitest';
import { decodeShareState, encodeShareState, type SharedState } from '../../utils/share';
import { SAMPLE_CONFIGS } from '../../data/samples';
import type { Platform } from '../types';

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('Share URL encode/decode (LZ-String + legacy Base64URL)', () => {
  it('round-trips SharedState across all 4 platforms', () => {
    const platforms: Platform[] = ['netlify', 'vercel', 'nextjs', 'nginx'];

    for (const platform of platforms) {
      const sample = SAMPLE_CONFIGS.find((s) => s.platform === platform)!;
      const state: SharedState = {
        platform,
        config: sample.content,
        url: sample.testUrl,
      };
      const encoded = encodeShareState(state);
      expect(encoded.length).toBeGreaterThan(0);
      const decoded = decodeShareState(`#share=${encoded}`);
      expect(decoded).toEqual(state);
    }
  });

  it('round-trips unicode, quotes, newlines, and long configs', () => {
    const repeatedRules = Array.from(
      { length: 80 },
      (_, i) => `/section-${i}/:slug  /v2/section-${i}/:slug  301`,
    ).join('\n');

    const state: SharedState = {
      platform: 'netlify',
      config: `# RouteTrace — résumé 日本語 🚀\n/quote/"test"  '/dest/path'  302\n${repeatedRules}`,
      url: 'https://shop.example.com/section-42/café?utm="github"&ref=日本語',
    };

    const encoded = encodeShareState(state);
    expect(decodeShareState(`#share=${encoded}`)).toEqual(state);
  });

  it('maintains backward compatibility with legacy Base64URL #share= payloads', () => {
    const state: SharedState = {
      platform: 'vercel',
      config: '{"redirects":[{"source":"/a","destination":"/b","permanent":true}]}',
      url: 'https://app.example.com/a?x=1',
    };
    const b64 = toBase64Url(JSON.stringify(state));
    expect(decodeShareState(`#share=${b64}`)).toEqual(state);
  });

  it('maintains backward compatibility with legacy #rt= Base64URL payloads', () => {
    const state: SharedState = {
      platform: 'nextjs',
      config: 'const nextConfig = { async redirects() { return []; } };',
      url: 'https://docs.example.com/old',
    };
    const b64 = toBase64Url(JSON.stringify(state));
    expect(decodeShareState(`#rt=${b64}`)).toEqual(state);
  });

  it('decodes percent-encoded LZ-String payloads', () => {
    const state: SharedState = {
      platform: 'nginx',
      config: SAMPLE_CONFIGS.find((s) => s.id === 'nginx-regex')!.content,
      url: 'https://myapp.com/v1/users/42',
    };
    const encoded = encodeShareState(state);
    const percentEncoded = encodeURIComponent(encoded).replace(/\+/g, '%2B');
    expect(decodeShareState(`#share=${percentEncoded}`)).toEqual(state);
  });

  it('returns null for empty hash, unknown prefix, corrupted payload, invalid platform, or missing fields', () => {
    expect(decodeShareState('')).toBeNull();
    expect(decodeShareState('#')).toBeNull();
    expect(decodeShareState('#other=abc123')).toBeNull();
    expect(decodeShareState('#share=!!!not-valid-payload!!!')).toBeNull();
    expect(decodeShareState('#share=%E0%A4%A')).toBeNull();

    const invalidPlatform = toBase64Url(
      JSON.stringify({ platform: 'apache', config: '/a /b 301', url: '/a' }),
    );
    expect(decodeShareState(`#share=${invalidPlatform}`)).toBeNull();

    const missingConfig = toBase64Url(
      JSON.stringify({ platform: 'netlify', url: '/a' }),
    );
    expect(decodeShareState(`#share=${missingConfig}`)).toBeNull();

    const missingUrl = toBase64Url(
      JSON.stringify({ platform: 'netlify', config: '/a /b 301' }),
    );
    expect(decodeShareState(`#share=${missingUrl}`)).toBeNull();

    const wrongTypes = toBase64Url(
      JSON.stringify({ platform: 'netlify', config: 123, url: '/a' }),
    );
    expect(decodeShareState(`#share=${wrongTypes}`)).toBeNull();
  });

  it('compresses realistic Nginx and Vercel configs shorter than raw Base64', () => {
    for (const id of ['nginx-regex', 'vercel-conflicts']) {
      const sample = SAMPLE_CONFIGS.find((s) => s.id === id)!;
      const state: SharedState = {
        platform: sample.platform,
        config: sample.content,
        url: sample.testUrl,
      };
      const lz = encodeShareState(state);
      const rawB64 = toBase64Url(JSON.stringify(state));
      expect(lz.length, id).toBeLessThan(rawB64.length);
    }
  });
});
