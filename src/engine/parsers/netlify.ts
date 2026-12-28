import type { ParseError, ParseResult, RouteCondition, RouteRule } from '../types';

const VALID_STATUSES = new Set([200, 301, 302, 303, 307, 308, 404, 410, 451]);

function tokenizeLine(line: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: string | null = null;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function parseNetlify(input: string): ParseResult {
  const rules: RouteRule[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseError[] = [];
  const lines = input.split(/\r?\n/);

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const trimmed = rawLine.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      return;
    }

    // Strip inline comments only when preceded by whitespace and not inside URL fragment
    let clean = trimmed;
    const commentMatch = clean.match(/\s+#\s.*$/);
    if (commentMatch && commentMatch.index !== undefined) {
      clean = clean.slice(0, commentMatch.index).trim();
    }

    const tokens = tokenizeLine(clean);
    if (tokens.length < 2) {
      errors.push({
        line: lineNo,
        message: 'Expected at least a source path and destination target.',
        raw: rawLine,
      });
      return;
    }

    const source = tokens[0];
    let idx = 1;
    const conditions: RouteCondition[] = [];

    // Netlify supports query param matching tokens before destination, e.g. `/old id=:id /new`
    while (idx < tokens.length - 1 && tokens[idx].includes('=') && !tokens[idx].startsWith('http') && !tokens[idx].startsWith('/')) {
      const [key, ...rest] = tokens[idx].split('=');
      conditions.push({ type: 'query', key, value: rest.join('=') });
      idx++;
    }

    const destination = tokens[idx++];
    if (!destination) {
      errors.push({
        line: lineNo,
        message: 'Missing destination path or URL.',
        raw: rawLine,
      });
      return;
    }

    let statusCode = 302;
    let force = false;
    const flags: string[] = [];

    if (idx < tokens.length) {
      const statusToken = tokens[idx];
      const match = statusToken.match(/^(\d{3})(!)?$/);
      if (match) {
        statusCode = Number(match[1]);
        force = Boolean(match[2]);
        if (force) flags.push('force');
        idx++;
        if (!VALID_STATUSES.has(statusCode)) {
          warnings.push({
            line: lineNo,
            message: `Unusual Netlify/Cloudflare redirect status code ${statusCode}.`,
            raw: rawLine,
          });
        }
      } else if (statusToken === '!') {
        force = true;
        flags.push('force');
        idx++;
      } else if (!statusToken.includes('=')) {
        warnings.push({
          line: lineNo,
          message: `Unrecognized status token "${statusToken}", defaulting to 301/302.`,
          raw: rawLine,
        });
        idx++;
      }
    }

    // Trailing key=value conditions (e.g., Country=US, Language=fr, Role=admin)
    for (; idx < tokens.length; idx++) {
      const tok = tokens[idx];
      if (tok.includes('=')) {
        const [key, ...rest] = tok.split('=');
        conditions.push({
          type: key.toLowerCase() === 'host' ? 'host' : 'header',
          key,
          value: rest.join('='),
        });
      }
    }

    // Check for inline query parameter rule syntax without destination status defaulting
    let kind: RouteRule['kind'] = 'redirect';
    if (statusCode === 200) {
      kind = 'rewrite';
    } else if (statusCode >= 400) {
      kind = 'status';
    }

    const isExternalProxy = statusCode === 200 && /^https?:\/\//i.test(destination);

    rules.push({
      id: `netlify-${lineNo}`,
      line: lineNo,
      endLine: lineNo,
      raw: rawLine,
      platform: 'netlify',
      source,
      destination,
      statusCode,
      kind,
      force,
      flags: isExternalProxy ? [...flags, 'proxy'] : flags,
      conditions: conditions.length > 0 ? conditions : undefined,
      isRegex: false,
      permanent: statusCode === 301 || statusCode === 308,
      stopProcessing: kind === 'rewrite' || kind === 'status',
    });
  });

  return { platform: 'netlify', rules, errors, warnings };
}
