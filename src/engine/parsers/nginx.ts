import type { ParseError, ParseResult, RouteRule } from '../types';

function stripInlineComment(line: string): string {
  let inQuote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === inQuote && line[i - 1] !== '\\') inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitTokens(str: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === quote && str[i - 1] !== '\\') quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function locationToPattern(modifier: string, path: string): { source: string; isRegex: boolean } {
  if (modifier === '~' || modifier === '~*') {
    return { source: path, isRegex: true };
  }
  if (modifier === '=') {
    return { source: path, isRegex: false };
  }
  // Prefix location matches everything under path
  const normalized = path.endsWith('/') ? `${path}*` : `${path}*`;
  return { source: path === '/' ? '/*' : normalized, isRegex: false };
}

export function parseNginx(input: string): ParseResult {
  const rules: RouteRule[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseError[] = [];

  const lines = input.split(/\r?\n/);
  const blockStack: Array<{ kind: string; modifier?: string; path?: string; line: number }> = [];

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const withoutComment = stripInlineComment(rawLine).trim();
    if (!withoutComment) return;

    // Detect opening location block
    const locMatch = withoutComment.match(/^location\s+(?:(=|\^~|~\*|~)\s+)?(\S+)\s*\{/);
    if (locMatch) {
      blockStack.push({
        kind: 'location',
        modifier: locMatch[1] || '',
        path: locMatch[2],
        line: lineNo,
      });
      // Handle single-line location block e.g. `location /old { return 301 /new; }`
      const afterBrace = withoutComment.slice(locMatch[0].length);
      if (afterBrace.includes('}')) {
        const inner = afterBrace.slice(0, afterBrace.indexOf('}')).trim();
        parseDirective(inner, lineNo, rawLine);
        blockStack.pop();
      }
      return;
    }

    // Track generic block openers (server, http, if, etc.)
    const genericOpen = withoutComment.match(/^([a-z_]+)\b[^{]*\{/);
    if (genericOpen && !withoutComment.includes('}')) {
      blockStack.push({ kind: genericOpen[1], line: lineNo });
      return;
    }

    if (withoutComment === '}') {
      blockStack.pop();
      return;
    }

    parseDirective(withoutComment, lineNo, rawLine);
  });

  function currentLocation() {
    for (let i = blockStack.length - 1; i >= 0; i--) {
      if (blockStack[i].kind === 'location') return blockStack[i];
    }
    return undefined;
  }

  function parseDirective(stmt: string, lineNo: number, rawLine: string) {
    // Support multiple semicolon-separated directives on one line
    const parts = stmt
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const part of parts) {
      if (part === '}') {
        blockStack.pop();
        continue;
      }

      const tokens = splitTokens(part);
      if (tokens.length === 0) continue;
      const directive = tokens[0].toLowerCase();

      if (directive === 'rewrite') {
        if (tokens.length < 3) {
          errors.push({
            line: lineNo,
            message: 'Nginx rewrite requires pattern and replacement: `rewrite <regex> <replacement> [flag];`',
            raw: rawLine,
          });
          continue;
        }
        const pattern = tokens[1];
        const replacement = tokens[2];
        const flag = tokens[3]?.toLowerCase();

        let statusCode = 200;
        let kind: RouteRule['kind'] = 'rewrite';
        let stopProcessing = false;
        const flags: string[] = [];

        if (flag === 'permanent') {
          statusCode = 301;
          kind = 'redirect';
        } else if (flag === 'redirect') {
          statusCode = 302;
          kind = 'redirect';
        } else if (flag === 'break') {
          statusCode = 200;
          kind = 'rewrite';
          stopProcessing = true;
          flags.push('break');
        } else if (flag === 'last') {
          statusCode = 200;
          kind = 'rewrite';
          flags.push('last');
        } else if (flag) {
          warnings.push({
            line: lineNo,
            message: `Unknown nginx rewrite flag "${flag}".`,
            raw: rawLine,
          });
        }

        // Convert nginx $scheme://$host$request_uri style or normal paths
        const cleanedDest = replacement.replace(/\?$/, '');

        rules.push({
          id: `nginx-rewrite-${lineNo}`,
          line: lineNo,
          endLine: lineNo,
          raw: rawLine,
          platform: 'nginx',
          source: pattern,
          destination: cleanedDest,
          statusCode,
          kind,
          isRegex: true,
          flags: flags.length > 0 ? flags : undefined,
          permanent: statusCode === 301,
          stopProcessing,
        });
        continue;
      }

      if (directive === 'return') {
        const loc = currentLocation();
        if (tokens.length < 2) {
          errors.push({ line: lineNo, message: 'Nginx return requires a status code.', raw: rawLine });
          continue;
        }
        const code = Number(tokens[1]);
        if (Number.isNaN(code)) {
          errors.push({ line: lineNo, message: `Invalid status code "${tokens[1]}" in return directive.`, raw: rawLine });
          continue;
        }
        const target = tokens[2] ?? '';
        const { source, isRegex } = loc && loc.path
          ? locationToPattern(loc.modifier ?? '', loc.path)
          : { source: '/*', isRegex: false };

        rules.push({
          id: `nginx-return-${lineNo}`,
          line: lineNo,
          endLine: lineNo,
          raw: rawLine,
          platform: 'nginx',
          source,
          destination: target,
          statusCode: code,
          kind: code >= 300 && code < 400 ? 'redirect' : 'status',
          isRegex,
          flags: loc?.modifier ? [`location:${loc.modifier}`] : undefined,
          permanent: code === 301 || code === 308,
          stopProcessing: code >= 400 || code < 300,
        });
        continue;
      }

      if (directive === 'proxy_pass') {
        const loc = currentLocation();
        const target = tokens[1];
        if (!target) continue;
        const { source, isRegex } = loc && loc.path
          ? locationToPattern(loc.modifier ?? '', loc.path)
          : { source: '/*', isRegex: false };
        rules.push({
          id: `nginx-proxy-${lineNo}`,
          line: lineNo,
          endLine: lineNo,
          raw: rawLine,
          platform: 'nginx',
          source,
          destination: target,
          statusCode: 200,
          kind: 'rewrite',
          isRegex,
          flags: ['proxy_pass'],
          stopProcessing: true,
        });
        continue;
      }

      if (directive === 'try_files' && tokens.length >= 3) {
        const lastToken = tokens[tokens.length - 1];
        if (lastToken.startsWith('/')) {
          const loc = currentLocation();
          const { source } = loc && loc.path
            ? locationToPattern(loc.modifier ?? '', loc.path)
            : { source: '/*' };
          rules.push({
            id: `nginx-tryfiles-${lineNo}`,
            line: lineNo,
            endLine: lineNo,
            raw: rawLine,
            platform: 'nginx',
            source,
            destination: lastToken,
            statusCode: 200,
            kind: 'rewrite',
            flags: ['try_files'],
            stopProcessing: true,
          });
        }
      }
    }
  }

  return { platform: 'nginx', rules, errors, warnings };
}
