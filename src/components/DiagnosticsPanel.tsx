import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  GitBranch,
  Info,
  Layers,
  Lightbulb,
  Repeat,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type { SuggestedFix } from '../engine/fixes';
import type { Diagnostic, DiagnosticCategory, DiagnosticSeverity } from '../engine/types';

export interface DiagnosticsPanelProps {
  diagnostics: Diagnostic[];
  onJumpToLine: (line: number) => void;
  ruleCount: number;
  hasConfig?: boolean;
  onLoadSample?: () => void;
  fixes?: SuggestedFix[];
  onApplyConfig?: (nextConfig: string, description: string) => void;
}

type FilterKey = 'all' | 'loops' | 'shadowed' | 'open-redirect' | 'chains' | 'syntax';

interface FilterDef {
  key: FilterKey;
  label: string;
  categories?: DiagnosticCategory[];
}

const FILTERS: FilterDef[] = [
  { key: 'all', label: 'All' },
  { key: 'loops', label: 'Loops', categories: ['infinite-loop'] },
  { key: 'shadowed', label: 'Shadowed', categories: ['shadowed-rule', 'duplicate-rule'] },
  { key: 'open-redirect', label: 'Open Redirect', categories: ['open-redirect'] },
  { key: 'chains', label: 'Chains', categories: ['redirect-chain'] },
  { key: 'syntax', label: 'Syntax', categories: ['parse-error', 'invalid-status', 'regex-warning'] },
];

const CATEGORY_META: Record<
  DiagnosticCategory,
  { label: string; icon: typeof Repeat }
> = {
  'infinite-loop': { label: 'Infinite Loop', icon: Repeat },
  'shadowed-rule': { label: 'Shadowed Rule', icon: Layers },
  'duplicate-rule': { label: 'Duplicate Rule', icon: Layers },
  'open-redirect': { label: 'Open Redirect', icon: ExternalLink },
  'redirect-chain': { label: 'Redirect Chain', icon: GitBranch },
  'invalid-status': { label: 'Invalid Status', icon: AlertTriangle },
  'parse-error': { label: 'Syntax Error', icon: Code2 },
  'regex-warning': { label: 'Regex Note', icon: Code2 },
};

const SEVERITY_STYLES: Record<
  DiagnosticSeverity,
  {
    border: string;
    badge: string;
    iconClass: string;
  }
> = {
  error: {
    border: 'border-l-[var(--status-err)]',
    badge:
      'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
    iconClass: 'text-[var(--status-err)]',
  },
  warning: {
    border: 'border-l-[var(--status-warn)]',
    badge:
      'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
    iconClass: 'text-[var(--status-warn)]',
  },
  info: {
    border: 'border-l-[var(--status-info)]',
    badge:
      'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)]',
    iconClass: 'text-[var(--status-info)]',
  },
};

function matchesFilter(d: Diagnostic, key: FilterKey): boolean {
  if (key === 'all') return true;
  const def = FILTERS.find((f) => f.key === key);
  if (!def?.categories) return true;
  return def.categories.includes(d.category);
}

export function DiagnosticsPanel({
  diagnostics,
  onJumpToLine,
  ruleCount,
  hasConfig = true,
  onLoadSample,
  fixes = [],
  onApplyConfig,
}: DiagnosticsPanelProps) {
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const [expandedSuggestions, setExpandedSuggestions] = useState<Record<string, boolean>>({});
  const [previewFix, setPreviewFix] = useState<SuggestedFix | null>(null);

  const fixesByDiagnostic = useMemo(() => {
    const map = new Map<string, SuggestedFix>();
    for (const fix of fixes) {
      if (fix.diagnosticId) {
        map.set(fix.diagnosticId, fix);
      }
    }
    return map;
  }, [fixes]);

  const standaloneFixes = useMemo(
    () => fixes.filter((fix) => !fix.diagnosticId),
    [fixes],
  );

  const stats = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    let info = 0;
    for (const d of diagnostics) {
      if (d.severity === 'error') errors++;
      else if (d.severity === 'warning') warnings++;
      else info++;
    }
    return { errors, warnings, info };
  }, [diagnostics]);

  const filterCounts = useMemo(() => {
    const out: Record<FilterKey, number> = {
      all: diagnostics.length,
      loops: 0,
      shadowed: 0,
      'open-redirect': 0,
      chains: 0,
      syntax: 0,
    };
    for (const d of diagnostics) {
      for (const f of FILTERS) {
        if (f.key !== 'all' && f.categories?.includes(d.category)) {
          out[f.key]++;
        }
      }
    }
    return out;
  }, [diagnostics]);

  const filtered = useMemo(() => {
    const severityOrder: Record<DiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };
    return diagnostics
      .filter((d) => matchesFilter(d, activeFilter))
      .sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || a.line - b.line);
  }, [diagnostics, activeFilter]);

  const health =
    stats.errors > 0
      ? {
          label: 'Critical',
          cls: 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
          dot: 'bg-[var(--status-err)]',
        }
      : stats.warnings > 0
        ? {
            label: 'Review',
            cls: 'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
            dot: 'bg-[var(--status-warn)]',
          }
        : {
            label: 'Healthy',
            cls: 'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
            dot: 'bg-[var(--status-ok)]',
          };

  const toggleSuggestion = (d: Diagnostic) => {
    setExpandedSuggestions((prev) => {
      const current = prev[d.id] ?? d.severity === 'error';
      return { ...prev, [d.id]: !current };
    });
  };

  if (!hasConfig) {
    return (
      <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-12 text-center">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
          No routing rules yet
        </h3>
        <p className="mt-1.5 max-w-md text-[13px] leading-[1.5] text-[var(--text-secondary)]">
          Paste a routing configuration in the editor to scan for infinite loops, shadowed rules,
          open redirects, and syntax errors.
        </p>
        {onLoadSample && (
          <button
            type="button"
            onClick={onLoadSample}
            className="rt-btn-secondary mt-5 inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[12.5px] font-medium text-[var(--text-primary)] md:h-9"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--status-warn)]" />
            Load Sample
          </button>
        )}
      </div>
    );
  }

  if (diagnostics.length === 0) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto">
        <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-10 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)]">
            <ShieldCheck className="h-6 w-6 text-[var(--status-ok)]" />
          </div>
          <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Zero Conflicts Detected
          </h3>
          <p className="mt-1.5 max-w-sm text-[13px] leading-[1.5] text-[var(--text-secondary)]">
            All <span className="font-mono font-semibold text-[var(--status-ok)]">{ruleCount}</span>{' '}
            active {ruleCount === 1 ? 'rule' : 'rules'} passed static analysis with no infinite loops,
            shadowed rules, open redirects, or syntax errors.
          </p>
          <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--status-ok)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]" />
            HEALTHY
          </div>
        </div>

        {standaloneFixes.length > 0 && (
          <QuickFixesSection fixes={standaloneFixes} onPreview={setPreviewFix} />
        )}

        {previewFix && (
          <FixPreviewModal
            fix={previewFix}
            onClose={() => setPreviewFix(null)}
            onApply={(nextConfig, title) => {
              onApplyConfig?.(nextConfig, title);
              setPreviewFix(null);
            }}
            canApplyHandler={Boolean(onApplyConfig)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Summary Metric Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="flex items-center justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <div>
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Errors</p>
            <p className="font-mono text-lg font-semibold tabular-nums text-[var(--status-err)]">
              {stats.errors}
            </p>
          </div>
          <AlertCircle className="h-4 w-4 text-[var(--status-err)]" />
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <div>
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Warnings</p>
            <p className="font-mono text-lg font-semibold tabular-nums text-[var(--status-warn)]">
              {stats.warnings}
            </p>
          </div>
          <AlertTriangle className="h-4 w-4 text-[var(--status-warn)]" />
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <div>
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Info</p>
            <p className="font-mono text-lg font-semibold tabular-nums text-[var(--status-info)]">
              {stats.info}
            </p>
          </div>
          <Info className="h-4 w-4 text-[var(--status-info)]" />
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-[var(--text-muted)]">Health</p>
          <div className="mt-1">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${health.cls}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${health.dot}`} />
              {health.label}
            </span>
          </div>
        </div>
      </div>

      {/* Filter Pills (scrollable single row on mobile) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] md:w-auto md:flex-wrap [&::-webkit-scrollbar]:hidden">
          {FILTERS.map((f) => {
            const count = filterCounts[f.key];
            const isActive = activeFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setActiveFilter(f.key)}
                className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12px] font-medium transition-all duration-150 active:scale-[0.98] md:h-8 ${
                  isActive
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--bg-canvas)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                    isActive
                      ? 'bg-white/20 text-[var(--bg-canvas)] dark:bg-black/15'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
          {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'} scanned
        </span>
      </div>

      {/* Diagnostic Cards */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-10 text-center">
            <p className="text-[13px] font-medium text-[var(--text-secondary)]">
              No diagnostics in this category.
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="rt-btn-secondary mt-3 inline-flex h-9 cursor-pointer items-center rounded-full px-3.5 text-[12px] font-medium text-[var(--text-primary)] md:h-8"
            >
              Show all ({diagnostics.length})
            </button>
          </div>
        ) : (
          filtered.map((d) => {
            const sev = SEVERITY_STYLES[d.severity];
            const cat = CATEGORY_META[d.category];
            const CatIcon = cat.icon;
            const isExpanded = expandedSuggestions[d.id] ?? d.severity === 'error';
            const relatedLines = (d.relatedLines ?? []).filter((rl) => rl !== d.line);

            return (
              <div
                key={d.id}
                role="button"
                tabIndex={0}
                onClick={() => onJumpToLine(d.line)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onJumpToLine(d.line);
                  }
                }}
                className={`group cursor-pointer rounded-2xl border border-[var(--border-hairline)] border-l-[3px] bg-[var(--bg-canvas)] p-4 text-left transition-[border-color,transform] duration-150 hover:border-[var(--border-strong)] active:scale-[0.995] ${sev.border}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${sev.badge}`}
                    >
                      <CatIcon className="h-3 w-3" />
                      {cat.label}
                    </span>

                    <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-primary)]">
                      Line {d.line}
                      {d.endLine && d.endLine > d.line ? `–${d.endLine}` : ''}
                    </span>

                    {relatedLines.map((rl) => (
                      <button
                        key={rl}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onJumpToLine(rl);
                        }}
                        className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-full border border-[var(--status-info)]/25 bg-[var(--status-info-bg)] px-2 font-mono text-[10.5px] font-medium tabular-nums text-[var(--status-info)] transition-[opacity,transform] duration-150 hover:opacity-85 active:scale-[0.96]"
                        title={`Jump to related line ${rl}`}
                      >
                        <ArrowLeftRight className="h-2.5 w-2.5" />
                        L{rl}
                      </button>
                    ))}
                  </div>

                  <span className="text-[11px] font-medium text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100">
                    Jump →
                  </span>
                </div>

                <h4 className="mt-2.5 text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                  {d.title}
                </h4>
                <p className="mt-1 text-[13px] leading-[1.5] text-[var(--text-secondary)]">
                  {d.message}
                </p>

                {(d.suggestion || fixesByDiagnostic.has(d.id)) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {d.suggestion && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSuggestion(d);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium text-[var(--status-info)] transition-[background-color,transform] duration-150 hover:bg-[var(--status-info-bg)] active:scale-[0.98]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        <Lightbulb className="h-3 w-3" />
                        <span>Suggested Fix</span>
                      </button>
                    )}

                    {fixesByDiagnostic.has(d.id) && (
                      <button
                        type="button"
                        data-preview-fix-btn
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewFix(fixesByDiagnostic.get(d.id)!);
                        }}
                        className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] font-semibold text-[var(--text-primary)] active:scale-[0.98] md:h-7"
                      >
                        <Wrench className="h-3 w-3" />
                        <span>Preview fix</span>
                      </button>
                    )}
                  </div>
                )}

                {d.suggestion && isExpanded && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-1.5 rounded-xl border border-[var(--status-info)]/20 bg-[var(--status-info-bg)] px-3 py-2 text-[12.5px] leading-[1.5] text-[var(--text-primary)]"
                  >
                    {d.suggestion}
                  </div>
                )}
              </div>
            );
          })
        )}

        {standaloneFixes.length > 0 && (
          <QuickFixesSection fixes={standaloneFixes} onPreview={setPreviewFix} />
        )}
      </div>

      {previewFix && (
        <FixPreviewModal
          fix={previewFix}
          onClose={() => setPreviewFix(null)}
          onApply={(nextConfig, title) => {
            onApplyConfig?.(nextConfig, title);
            setPreviewFix(null);
          }}
          canApplyHandler={Boolean(onApplyConfig)}
        />
      )}
    </div>
  );
}

interface QuickFixesSectionProps {
  fixes: SuggestedFix[];
  onPreview: (fix: SuggestedFix) => void;
}

function QuickFixesSection({ fixes, onPreview }: QuickFixesSectionProps) {
  return (
    <section
      data-quick-fixes
      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Wrench className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <h4 className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
            Quick Fixes
          </h4>
        </div>
        <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
          Preview required before applying
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {fixes.map((fix) => (
          <div
            key={fix.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                {fix.title}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                {fix.explanation}
              </p>
            </div>
            <button
              type="button"
              data-preview-fix-btn
              onClick={() => onPreview(fix)}
              className="rt-btn-secondary inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[11.5px] font-semibold text-[var(--text-primary)] active:scale-[0.98] md:h-7"
            >
              <Wrench className="h-3 w-3" />
              <span>Preview fix</span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

interface FixPreviewModalProps {
  fix: SuggestedFix;
  onClose: () => void;
  onApply: (nextConfig: string, title: string) => void;
  canApplyHandler: boolean;
}

function FixPreviewModal({ fix, onClose, onApply, canApplyHandler }: FixPreviewModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fix.snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const applyDisabled = !fix.canApply || !fix.nextConfig || !canApplyHandler;
  const beforeLines = fix.before.split('\n');
  const afterLines = fix.after.split('\n');

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rt-fix-preview-title"
      data-fix-preview-modal
    >
      {/* Dimmed backdrop */}
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px] dark:bg-black/70"
        onClick={onClose}
      />

      {/* Modal card (strict pure white / pure black surface) */}
      <div className="relative z-[111] flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-white text-[var(--text-primary)] dark:bg-black">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="rt-fix-preview-title"
                className="text-sm font-semibold tracking-tight text-[var(--text-primary)]"
              >
                {fix.title}
              </h3>
              <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                {fix.kind}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)] [overflow-wrap:anywhere]">
              {fix.explanation}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close fix preview"
            className="rt-btn-secondary inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full active:scale-[0.98]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Before -> After Diff */}
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Before → After Diff
            </span>
            <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-mono text-[11px] leading-relaxed">
              {beforeLines.map((line, i) => (
                <div
                  key={`b-${i}`}
                  className="flex gap-2 bg-[var(--status-err-bg)] px-3 py-1 text-[var(--status-err)]"
                >
                  <span className="select-none opacity-70">-</span>
                  <span className="whitespace-pre">{line}</span>
                </div>
              ))}
              {afterLines.map((line, i) => (
                <div
                  key={`a-${i}`}
                  className="flex gap-2 border-t border-[var(--border-hairline)]/40 bg-[var(--status-ok-bg)] px-3 py-1 text-[var(--status-ok)]"
                >
                  <span className="select-none opacity-70">+</span>
                  <span className="whitespace-pre">{line}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Simulated Trace Preview */}
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Simulated Trace Preview
              </span>
              <code className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-primary)] [overflow-wrap:anywhere]">
                GET {fix.previewUrl}
              </code>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Before
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    HTTP {fix.beforeTrace.finalStatus}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {fix.beforeTrace.outcome}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    · {fix.beforeTrace.totalSteps} {fix.beforeTrace.totalSteps === 1 ? 'step' : 'steps'}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[10.5px] text-[var(--text-secondary)]">
                  → {fix.beforeTrace.finalUrl}
                </p>
              </div>

              <ArrowRight className="hidden h-4 w-4 text-[var(--text-muted)] sm:block" />

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  After
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    HTTP {fix.afterTrace.finalStatus}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {fix.afterTrace.outcome}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    · {fix.afterTrace.totalSteps} {fix.afterTrace.totalSteps === 1 ? 'step' : 'steps'}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[10.5px] text-[var(--text-secondary)]">
                  → {fix.afterTrace.finalUrl}
                </p>
              </div>
            </div>
          </div>

          {!fix.canApply && (
            <div className="flex items-start gap-2 rounded-xl border border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Automatic apply is disabled for this syntax format to avoid corrupting your config. Use{' '}
                <strong>Copy Snippet</strong> to apply manually.
              </span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-hairline)] px-4 py-3 sm:px-5">
          <button
            type="button"
            data-copy-fix-snippet
            onClick={handleCopy}
            className="rt-btn-secondary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium active:scale-[0.98]"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Snippet</span>
              </>
            )}
          </button>
          <button
            type="button"
            data-apply-fix-btn
            disabled={applyDisabled}
            onClick={() => {
              if (fix.canApply && fix.nextConfig) {
                onApply(fix.nextConfig, fix.title);
              }
            }}
            className="rt-btn-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Apply Fix</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
