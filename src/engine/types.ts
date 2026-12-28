export type Platform = 'netlify' | 'vercel' | 'nextjs' | 'nginx';

export type RuleKind = 'redirect' | 'rewrite' | 'header' | 'status';

export interface RouteCondition {
  type: 'host' | 'header' | 'cookie' | 'query';
  key?: string;
  value?: string;
}

export interface RouteRule {
  id: string;
  /** 1-based line number in the source config */
  line: number;
  /** Optional 1-based end line for multi-line rules (e.g., JSON objects, nginx blocks) */
  endLine?: number;
  /** Original raw line or snippet from the config */
  raw: string;
  /** Source platform */
  platform: Platform;
  /** Pattern as written in the source config */
  source: string;
  /** Destination URL or path as written in the source config */
  destination: string;
  /** HTTP status code (200 for rewrite, 301/302/307/308 for redirect, 404/410 etc.) */
  statusCode: number;
  /** Classified behavior */
  kind: RuleKind;
  /** Force match even if a static asset exists (Netlify !, Nginx break/last, etc.) */
  force?: boolean;
  /** Nginx flags or Next.js/Vercel metadata */
  flags?: string[];
  /** Query/header/cookie/host conditions */
  conditions?: RouteCondition[];
  /** True if rule uses regex syntax directly (Nginx ~ / ~*, Vercel regex) */
  isRegex?: boolean;
  /** Next.js basePath / locale / permanent flag metadata */
  permanent?: boolean;
  /** True if rule stops further processing inside same config pass (e.g., nginx break, rewrite) */
  stopProcessing?: boolean;
}

export interface ParseError {
  line: number;
  message: string;
  raw?: string;
}

export interface ParseResult {
  platform: Platform;
  rules: RouteRule[];
  errors: ParseError[];
  warnings: ParseError[];
}

export interface TraceHop {
  step: number;
  inputUrl: string;
  outputUrl: string;
  statusCode: number;
  kind: RuleKind | 'passthrough' | 'external' | 'loop-detected' | 'max-hops';
  matchedRule: RouteRule | null;
  params: Record<string, string>;
  queryPreserved: boolean;
  note?: string;
}

export type TraceOutcome =
  | 'final-match'
  | 'external-redirect'
  | 'passthrough'
  | 'loop'
  | 'max-hops';

export interface TraceResult {
  initialUrl: string;
  finalUrl: string;
  finalStatus: number;
  outcome: TraceOutcome;
  hops: TraceHop[];
  loopStartStep?: number;
  /** Line numbers involved in the loop (if outcome === 'loop') */
  loopLines: number[];
  totalRedirects: number;
  durationMs: number;
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export type DiagnosticCategory =
  | 'infinite-loop'
  | 'shadowed-rule'
  | 'open-redirect'
  | 'redirect-chain'
  | 'duplicate-rule'
  | 'invalid-status'
  | 'parse-error'
  | 'regex-warning';

export interface Diagnostic {
  id: string;
  severity: DiagnosticSeverity;
  category: DiagnosticCategory;
  title: string;
  message: string;
  line: number;
  endLine?: number;
  relatedLines?: number[];
  suggestion?: string;
  ruleId?: string;
}

export interface TranslationResult {
  sourcePlatform: Platform;
  targetPlatform: Platform;
  output: string;
  notes: string[];
  lossyCount: number;
}

export interface NormalizedPattern {
  regex: RegExp;
  paramNames: string[];
  specificity: number;
  isCatchAll: boolean;
  isExact: boolean;
}
