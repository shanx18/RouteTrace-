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

export type TraceResultType =
  | 'redirect'
  | 'rewrite'
  | 'proxy'
  | 'passthrough'
  | 'loop'
  | 'catch-all';

/** Reason why a candidate rule did or did not match a URL */
export type NearMatchReason =
  | 'case-mismatch'
  | 'trailing-slash'
  | 'double-slash'
  | 'query-mismatch'
  | 'hash-ignored'
  | 'shadowed-by-earlier-rule'
  | 'catch-all-only';

export interface MatchedRuleSummary {
  line: number;
  endLine?: number;
  summary: string;
  source: string;
  destination: string;
  statusCode: number;
  kind: RuleKind;
  isCatchAll: boolean;
}

export interface NearMatchEntry {
  rule: RouteRule;
  line: number;
  summary: string;
  reason: NearMatchReason;
  /** Exact concise display label */
  label: string;
  /** Short explanation of why it missed or what happened */
  detail: string;
  shadowedByLine?: number;
}

export interface TraceResult {
  initialUrl: string;
  finalUrl: string;
  finalStatus: number;
  outcome: TraceOutcome;
  resultType: TraceResultType;
  matchedRule: MatchedRuleSummary | null;
  nearMatches: NearMatchEntry[];
  hops: TraceHop[];
  loopStartStep?: number;
  /** Line numbers involved in the loop (if outcome === 'loop') */
  loopLines: number[];
  totalRedirects: number;
  /** Number of rewrite / proxy hops executed during the trace */
  totalRewrites: number;
  /** Total rule-evaluation steps (`hops.length`) */
  totalSteps: number;
  /** True when the matched rule(s) only matched via a catch-all pattern (`/*`, `*`, `/:path*`) */
  isCatchAllMatch: boolean;
  /** True when a scheme-less hostname URL (e.g. `myapp.com/blog`) was normalized to `https://` */
  normalizedScheme?: boolean;
  /** Fragment portion (e.g. `#section`) stripped before server-side routing evaluation */
  ignoredHash?: string;
  /** Human-readable input or evaluation notices surfaced in the Inspector */
  warnings: string[];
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

/* ============================================================================
 * Architectural Hooks Only — Future Roadmap Phases (NO UI / Backend Yet)
 * ============================================================================ */

/** @phase 1 — "Why did this URL go here?" diagnostic contract */
export interface RuleMatchDiagnostic {
  rule: RouteRule;
  matched: boolean;
  reasons: NearMatchReason[];
}

/** @phase 1 — Batch Test Table row contract */
export interface BatchTestRow {
  inputUrl: string;
  finalUrl: string;
  finalStatus: number;
  hops: number;
  matchedLine: number | null;
  resultType: string;
  warning?: string;
  expectedFinalUrl?: string;
  expectedStatus?: number;
  passed?: boolean;
}

/** @phase 1 — Batch Test execution options */
export interface BatchTestOptions {
  maxHops?: number;
  baseOrigin?: string;
}

/** @phase 1 — Safe read-only fix suggestion with before/after diff preview */
export interface SuggestedFixPreview {
  id: string;
  diagnosticId: string;
  summary: string;
  before: string;
  after: string;
}

/** @phase 2 — Transparent 0–100 Config Health Score contract */
export interface ConfigHealthReport {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  summary: string;
  breakdown: Record<DiagnosticCategory, number>;
}

/** @phase 3 — Server-side `/api/probe` live URL comparison contract */
export interface ProbeResult {
  targetUrl: string;
  hops: Array<{ url: string; status: number; location?: string }>;
  finalUrl: string;
  finalStatus: number;
  error?: string;
}
