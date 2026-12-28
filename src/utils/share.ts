import LZString from 'lz-string';
import type { Platform } from '../engine/types';

export interface SharedState {
  platform: Platform;
  config: string;
  url: string;
}

function isValidPlatform(val: unknown): val is Platform {
  return val === 'netlify' || val === 'vercel' || val === 'nextjs' || val === 'nginx';
}

function parseSharedJson(json: string | null): SharedState | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<SharedState>;
    if (
      parsed &&
      isValidPlatform(parsed.platform) &&
      typeof parsed.config === 'string' &&
      typeof parsed.url === 'string'
    ) {
      return {
        platform: parsed.platform,
        config: parsed.config,
        url: parsed.url,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function decodeBase64Url(raw: string): string | null {
  try {
    if (!/^[A-Za-z0-9\-_]+$/.test(raw)) return null;
    let b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function encodeShareState(state: SharedState): string {
  return LZString.compressToEncodedURIComponent(JSON.stringify(state));
}

export function decodeShareState(hash: string): SharedState | null {
  try {
    const match = hash.match(/#(?:share|rt)=([^&#]+)/);
    if (!match) return null;
    const raw = match[1];

    // 1. Primary: LZ-String compressed URI component
    const lzCandidate = LZString.decompressFromEncodedURIComponent(raw);
    const fromLz = parseSharedJson(lzCandidate);
    if (fromLz) return fromLz;

    // Handle browsers/tools that percent-encode characters like `+` or `$`
    if (raw.includes('%')) {
      try {
        const decodedUri = decodeURIComponent(raw);
        const fromDecodedLz = parseSharedJson(
          LZString.decompressFromEncodedURIComponent(decodedUri),
        );
        if (fromDecodedLz) return fromDecodedLz;
      } catch {
        // Ignore malformed URI escape sequences and fall through
      }
    }

    // 2. Fallback: legacy Base64URL payloads (#share= or #rt=)
    const b64Json = decodeBase64Url(raw);
    return parseSharedJson(b64Json);
  } catch {
    return null;
  }
}
