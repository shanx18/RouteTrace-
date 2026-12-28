import type { ParseError, ParseResult, RouteCondition, RouteRule } from '../types';

function getLineNumber(input: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < input.length; i++) {
    if (input[i] === '\n') line++;
  }
  return line;
}

/**
 * Finds the matching closing delimiter (`[`/`]` or `{`/`}`), ignoring strings and comments.
 */
function findMatchingClose(src: string, openIndex: number, openChar: string, closeChar: string): number {
  let depth = 0;
  let inString: string | null = null;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = openIndex; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inString = ch;
      continue;
    }

    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractTopLevelObjects(arrayContent: string, baseOffset: number): Array<{ text: string; start: number; end: number }> {
  const objects: Array<{ text: string; start: number; end: number }> = [];
  let i = 0;
  while (i < arrayContent.length) {
    const ch = arrayContent[i];
    const next = arrayContent[i + 1];
    if (ch === '/' && next === '/') {
      while (i < arrayContent.length && arrayContent[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < arrayContent.length && !(arrayContent[i] === '*' && arrayContent[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '{') {
      const end = findMatchingClose(arrayContent, i, '{', '}');
      if (end === -1) break;
      objects.push({
        text: arrayContent.slice(i, end + 1),
        start: baseOffset + i,
        end: baseOffset + end,
      });
      i = end + 1;
      continue;
    }
    i++;
  }
  return objects;
}

function extractStringProp(objText: string, prop: string): string | undefined {
  const regex = new RegExp(`(?:["']?${prop}["']?)\\s*:\\s*(?:"((?:\\\\.|[^"\\\\])*)"|'((?:\\\\.|[^'\\\\])*)'|\`((?:\\\\.|[^\`\\\\])*)\`)`);
  const match = regex.exec(objText);
  if (!match) return undefined;
  const raw = match[1] ?? match[2] ?? match[3];
  return raw.replace(/\\([\\'"`])/g, '$1');
}

function extractBoolProp(objText: string, prop: string): boolean | undefined {
  const regex = new RegExp(`(?:["']?${prop}["']?)\\s*:\\s*(true|false)\\b`);
  const match = regex.exec(objText);
  if (!match) return undefined;
  return match[1] === 'true';
}

function extractNumberProp(objText: string, prop: string): number | undefined {
  const regex = new RegExp(`(?:["']?${prop}["']?)\\s*:\\s*(\\d{3})\\b`);
  const match = regex.exec(objText);
  if (!match) return undefined;
  return Number(match[1]);
}

function extractHasConditions(objText: string): RouteCondition[] | undefined {
  const hasMatch = /(?:["']?has["']?)\s*:\s*\[/.exec(objText);
  if (!hasMatch) return undefined;
  const openIdx = hasMatch.index + hasMatch[0].length - 1;
  const closeIdx = findMatchingClose(objText, openIdx, '[', ']');
  if (closeIdx === -1) return undefined;
  const inner = objText.slice(openIdx + 1, closeIdx);
  const items = extractTopLevelObjects(inner, 0);
  const conds: RouteCondition[] = [];
  for (const item of items) {
    const type = extractStringProp(item.text, 'type');
    if (type && ['host', 'header', 'cookie', 'query'].includes(type)) {
      conds.push({
        type: type as RouteCondition['type'],
        key: extractStringProp(item.text, 'key'),
        value: extractStringProp(item.text, 'value'),
      });
    }
  }
  return conds.length > 0 ? conds : undefined;
}

/**
 * Locate the first `return [...]` or `return { ... }` inside a function body for redirects/rewrites.
 */
function findFunctionReturn(src: string, fnRegex: RegExp): { type: 'array' | 'object'; content: string; offset: number } | null {
  const match = fnRegex.exec(src);
  if (!match) return null;

  const afterMatch = match.index + match[0].length;
  // Find opening brace of the function body
  const bodyOpen = src.indexOf('{', afterMatch);
  if (bodyOpen === -1) return null;
  const bodyClose = findMatchingClose(src, bodyOpen, '{', '}');
  if (bodyClose === -1) return null;

  const body = src.slice(bodyOpen, bodyClose + 1);
  const retMatch = /\breturn\s*(\[|\{)/.exec(body);
  if (!retMatch) return null;

  const delim = retMatch[1];
  const openLocal = retMatch.index + retMatch[0].length - 1;
  const closeLocal = findMatchingClose(body, openLocal, delim, delim === '[' ? ']' : '}');
  if (closeLocal === -1) return null;

  return {
    type: delim === '[' ? 'array' : 'object',
    content: body.slice(openLocal + 1, closeLocal),
    offset: bodyOpen + openLocal + 1,
  };
}

export function parseNextJs(input: string): ParseResult {
  const rules: RouteRule[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseError[] = [];
  const lines = input.split(/\r?\n/);

  if (!input.trim()) {
    return { platform: 'nextjs', rules, errors, warnings };
  }

  const pushObjects = (
    objects: Array<{ text: string; start: number; end: number }>,
    mode: 'redirect' | 'rewrite',
    phase?: string,
  ) => {
    objects.forEach((obj, idx) => {
      const line = getLineNumber(input, obj.start);
      const endLine = getLineNumber(input, obj.end);
      const source = extractStringProp(obj.text, 'source');
      const destination = extractStringProp(obj.text, 'destination');
      if (!source || !destination) {
        errors.push({
          line,
          message: `Next.js ${mode} object is missing static "source" or "destination" string.`,
        });
        return;
      }

      const permanent = extractBoolProp(obj.text, 'permanent');
      const explicitStatus = extractNumberProp(obj.text, 'statusCode');
      const statusCode =
        mode === 'rewrite'
          ? 200
          : explicitStatus ?? (permanent ? 308 : 307);

      const flags: string[] = [];
      if (phase) flags.push(phase);
      const basePath = extractBoolProp(obj.text, 'basePath');
      if (basePath === false) flags.push('basePath:false');

      rules.push({
        id: `nextjs-${mode}-${phase ?? 'main'}-${idx}-${line}`,
        line,
        endLine,
        raw: lines.slice(line - 1, endLine).join('\n'),
        platform: 'nextjs',
        source,
        destination,
        statusCode,
        kind: mode,
        permanent: mode === 'redirect' ? (permanent ?? (statusCode === 301 || statusCode === 308)) : undefined,
        conditions: extractHasConditions(obj.text),
        flags: flags.length > 0 ? flags : undefined,
        stopProcessing: mode === 'rewrite',
      });
    });
  };

  // redirects()
  const redirectsBlock = findFunctionReturn(input, /(?:async\s+)?redirects\s*\(\s*\)\s*(?::[^{]+)?/);
  if (redirectsBlock?.type === 'array') {
    const objs = extractTopLevelObjects(redirectsBlock.content, redirectsBlock.offset);
    pushObjects(objs, 'redirect');
  }

  // rewrites()
  const rewritesBlock = findFunctionReturn(input, /(?:async\s+)?rewrites\s*\(\s*\)\s*(?::[^{]+)?/);
  if (rewritesBlock) {
    if (rewritesBlock.type === 'array') {
      const objs = extractTopLevelObjects(rewritesBlock.content, rewritesBlock.offset);
      pushObjects(objs, 'rewrite');
    } else {
      // Object form: beforeFiles, afterFiles, fallback
      for (const phase of ['beforeFiles', 'afterFiles', 'fallback'] as const) {
        const phaseMatch = new RegExp(`["']?${phase}["']?\\s*:\\s*\\[`).exec(rewritesBlock.content);
        if (!phaseMatch) continue;
        const openLocal = phaseMatch.index + phaseMatch[0].length - 1;
        const closeLocal = findMatchingClose(rewritesBlock.content, openLocal, '[', ']');
        if (closeLocal === -1) continue;
        const inner = rewritesBlock.content.slice(openLocal + 1, closeLocal);
        const objs = extractTopLevelObjects(inner, rewritesBlock.offset + openLocal + 1);
        pushObjects(objs, 'rewrite', phase);
      }
    }
  }

  if (rules.length === 0 && !redirectsBlock && !rewritesBlock) {
    warnings.push({
      line: 1,
      message: 'No static redirects() or rewrites() return arrays detected in next.config.',
    });
  }

  return { platform: 'nextjs', rules, errors, warnings };
}
