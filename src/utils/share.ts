import LZString from 'lz-string';
import type { Platform } from '../engine/types';

export type ShareableTab = 'trace' | 'diagnostics' | 'translator' | 'batch' | 'report' | 'live';

export interface SharedState {
  platform: Platform;
  config: string;
  url: string;
  tab?: ShareableTab;
  translatorTarget?: Platform;
}

/** Max allowed encoded hash payload length (256 KB) to guard against memory DoS. */
export const MAX_ENCODED_SHARE_LENGTH = 256 * 1024;
/** Max allowed decoded JSON string length (256 KB) to guard against decompression bombs. */
export const MAX_DECODED_SHARE_LENGTH = 256 * 1024;

function isValidPlatform(val: unknown): val is Platform {
  return val === 'netlify' || val === 'vercel' || val === 'nextjs' || val === 'nginx';
}

function isValidTab(val: unknown): val is ShareableTab {
  return (
    val === 'trace' ||
    val === 'diagnostics' ||
    val === 'translator' ||
    val === 'batch' ||
    val === 'report' ||
    val === 'live'
  );
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function parseSharedJson(json: string | null): SharedState | null {
  if (!json || json.length > MAX_DECODED_SHARE_LENGTH) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (!hasOwn(parsed, 'platform') || !hasOwn(parsed, 'config') || !hasOwn(parsed, 'url')) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const platform = record.platform;
    const config = record.config;
    const url = record.url;
    if (isValidPlatform(platform) && typeof config === 'string' && typeof url === 'string') {
      const state: SharedState = {
        platform,
        config,
        url,
      };
      if (hasOwn(parsed, 'tab') && isValidTab(record.tab)) {
        state.tab = record.tab;
      }
      if (hasOwn(parsed, 'translatorTarget') && isValidPlatform(record.translatorTarget)) {
        state.translatorTarget = record.translatorTarget;
      }
      return state;
    }
    return null;
  } catch {
    return null;
  }
}

function decodeBase64Url(raw: string): string | null {
  if (!raw || raw.length > MAX_ENCODED_SHARE_LENGTH) return null;
  try {
    if (!/^[A-Za-z0-9\-_]+$/.test(raw)) return null;
    let b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    if (binary.length > MAX_DECODED_SHARE_LENGTH) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function extractShareToken(hash: string): string | null {
  if (typeof hash !== 'string' || !hash) return null;
  const shareIdx = hash.indexOf('#share=');
  const rtIdx = hash.indexOf('#rt=');
  let start = -1;
  if (shareIdx !== -1 && (rtIdx === -1 || shareIdx <= rtIdx)) {
    start = shareIdx + '#share='.length;
  } else if (rtIdx !== -1) {
    start = rtIdx + '#rt='.length;
  }
  if (start === -1) return null;
  let end = hash.length;
  const ampIdx = hash.indexOf('&', start);
  const hashIdx = hash.indexOf('#', start);
  if (ampIdx !== -1 && ampIdx < end) end = ampIdx;
  if (hashIdx !== -1 && hashIdx < end) end = hashIdx;
  const raw = hash.slice(start, end);
  return raw.length > 0 ? raw : null;
}

/**
 * Returns true when the URL hash contains a `#share=` or `#rt=` prefix (even if malformed).
 */
export function hasShareHash(hash: string): boolean {
  if (typeof hash !== 'string' || !hash) return false;
  return hash.includes('#share=') || hash.includes('#rt=');
}

export function encodeShareState(state: SharedState): string {
  const safePayload: SharedState = {
    platform: state.platform,
    config: String(state.config ?? ''),
    url: String(state.url ?? ''),
  };
  if (state.tab && isValidTab(state.tab)) {
    safePayload.tab = state.tab;
  }
  if (state.translatorTarget && isValidPlatform(state.translatorTarget)) {
    safePayload.translatorTarget = state.translatorTarget;
  }
  return LZString.compressToEncodedURIComponent(JSON.stringify(safePayload));
}

export function decodeShareState(hash: string): SharedState | null {
  try {
    const raw = extractShareToken(hash);
    if (!raw || raw.length > MAX_ENCODED_SHARE_LENGTH) return null;

    // 1. Primary: LZ-String compressed URI component
    const lzCandidate = LZString.decompressFromEncodedURIComponent(raw);
    const fromLz = parseSharedJson(lzCandidate);
    if (fromLz) return fromLz;

    // Handle browsers/tools that percent-encode characters like `+` or `$`
    if (raw.includes('%')) {
      try {
        const decodedUri = decodeURIComponent(raw);
        if (decodedUri.length <= MAX_ENCODED_SHARE_LENGTH) {
          const fromDecodedLz = parseSharedJson(
            LZString.decompressFromEncodedURIComponent(decodedUri),
          );
          if (fromDecodedLz) return fromDecodedLz;
        }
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
