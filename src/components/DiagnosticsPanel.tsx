import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  GitBranch,
  Info,
  Layers,
  Lightbulb,
  Repeat,
  ShieldCheck,
} from 'lucide-react';
import type { Diagnostic, DiagnosticCategory, DiagnosticSeverity } from '../engine/types';

export interface DiagnosticsPanelProps {
  diagnostics: Diagnostic[];
  onJumpToLine: (line: number) => void;
  ruleCount: number;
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
    dot: string;
    icon: typeof AlertCircle;
    iconClass: string;
  }
> = {
  error: {
    border: 'border-l-rose-500',
    badge:
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300',
    dot: 'bg-rose-500',
    icon: AlertCircle,
    iconClass: 'text-rose-500 dark:text-rose-400',
  },
  warning: {
    border: 'border-l-amber-500',
    badge:
      'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
    dot: 'bg-amber-500',
    icon: AlertTriangle,
    iconClass: 'text-amber-500 dark:text-amber-400',
  },
  info: {
    border: 'border-l-cyan-500',
    badge:
      'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300',
    dot: 'bg-cyan-500',
    icon: Info,
    iconClass: 'text-cyan-500 dark:text-cyan-400',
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
}: DiagnosticsPanelProps) {
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const [expandedSuggestions, setExpandedSuggestions] = useState<Record<string, boolean>>({});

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
          label: 'Critical Issues',
          cls: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/12 dark:text-rose-300',
          dot: 'bg-rose-500',
        }
      : stats.warnings > 0
        ? {
            label: 'Needs Review',
            cls: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/12 dark:text-amber-300',
            dot: 'bg-amber-500',
          }
        : {
            label: 'Healthy',
            cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/12 dark:text-emerald-300',
            dot: 'bg-emerald-500',
          };

  const toggleSuggestion = (d: Diagnostic) => {
    setExpandedSuggestions((prev) => {
      const current = prev[d.id] ?? d.severity === 'error';
      return { ...prev, [d.id]: !current };
    });
  };

  if (diagnostics.length === 0) {
    return (
      <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-12 text-center dark:border-[#27272A] dark:bg-[#111113]">
        <div className="relative mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 shadow-[0_0_40px_rgba(16,185,129,0.18)] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:shadow-[0_0_48px_rgba(16,185,129,0.2)]">
          <ShieldCheck className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
        </div>
        <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-[#FAFAFA]">
          Zero Conflicts Detected
        </h3>
        <p className="mt-1.5 max-w-sm text-sm text-zinc-500 dark:text-[#A1A1AA]">
          All{' '}
          <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
            {ruleCount}
          </span>{' '}
          active {ruleCount === 1 ? 'rule' : 'rules'} passed static analysis with no infinite loops,
          shadowed rules, open redirects, or syntax errors.
        </p>
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/70 px-3 py-1 font-mono text-[11px] font-medium text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          STATUS: HEALTHY
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Summary Metric Strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-[#27272A] dark:bg-[#111113]">
          <div>
            <p className="text-[11px] font-medium text-zinc-500 dark:text-[#71717A]">Errors</p>
            <p className="font-mono text-lg font-semibold text-rose-600 dark:text-rose-400">
              {stats.errors}
            </p>
          </div>
          <AlertCircle className="h-4 w-4 text-rose-500/70" />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-[#27272A] dark:bg-[#111113]">
          <div>
            <p className="text-[11px] font-medium text-zinc-500 dark:text-[#71717A]">Warnings</p>
            <p className="font-mono text-lg font-semibold text-amber-600 dark:text-amber-400">
              {stats.warnings}
            </p>
          </div>
          <AlertTriangle className="h-4 w-4 text-amber-500/70" />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-[#27272A] dark:bg-[#111113]">
          <div>
            <p className="text-[11px] font-medium text-zinc-500 dark:text-[#71717A]">Info</p>
            <p className="font-mono text-lg font-semibold text-cyan-600 dark:text-cyan-400">
              {stats.info}
            </p>
          </div>
          <Info className="h-4 w-4 text-cyan-500/70" />
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-[#27272A] dark:bg-[#111113]">
          <p className="text-[11px] font-medium text-zinc-500 dark:text-[#71717A]">Health</p>
          <div className="mt-1 flex items-center justify-between gap-1">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${health.cls}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${health.dot}`} />
              {health.label}
            </span>
          </div>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => {
            const count = filterCounts[f.key];
            const isActive = activeFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setActiveFilter(f.key)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-indigo-500/50 bg-indigo-50 text-indigo-700 shadow-[0_0_16px_rgba(99,102,241,0.12)] dark:border-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-200'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-[#27272A] dark:bg-[#111113] dark:text-[#A1A1AA] dark:hover:border-[#3F3F46] dark:hover:text-[#FAFAFA]'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`rounded px-1 font-mono text-[10px] ${
                    isActive
                      ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-200'
                      : 'bg-zinc-100 text-zinc-500 dark:bg-[#1E1E22] dark:text-[#71717A]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <span className="font-mono text-[11px] text-zinc-500 dark:text-[#71717A]">
          {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'} scanned
        </span>
      </div>

      {/* Diagnostic Cards */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50/50 py-10 text-center dark:border-[#27272A] dark:bg-[#111113]/60">
            <p className="text-sm font-medium text-zinc-700 dark:text-[#A1A1AA]">
              No diagnostics in this category.
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="mt-2 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#09090B] dark:text-indigo-400 dark:hover:bg-[#18181B]"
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
                className={`group cursor-pointer rounded-lg border border-l-[3px] border-zinc-200 bg-white p-3.5 text-left transition-all hover:border-zinc-300 hover:bg-zinc-50/80 dark:border-[#27272A] dark:bg-[#111113] dark:hover:border-[#3F3F46] dark:hover:bg-[#151519] ${sev.border}`}
              >
                {/* Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-medium ${sev.badge}`}
                    >
                      <CatIcon className="h-3 w-3" />
                      {cat.label}
                    </span>

                    <span className="inline-flex items-center rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-800 group-hover:border-indigo-300 group-hover:text-indigo-700 dark:border-[#27272A] dark:bg-[#09090B] dark:text-[#E4E4E7] dark:group-hover:border-indigo-500/40 dark:group-hover:text-indigo-300">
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
                        className="inline-flex items-center gap-0.5 rounded border border-cyan-200 bg-cyan-50/80 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-cyan-700 transition-colors hover:border-cyan-300 hover:bg-cyan-100 dark:border-cyan-500/25 dark:bg-cyan-500/10 dark:text-cyan-300 dark:hover:border-cyan-400/50 dark:hover:bg-cyan-500/20"
                        title={`Jump to related line ${rl}`}
                      >
                        <ArrowLeftRight className="h-2.5 w-2.5" />
                        L{rl}
                      </button>
                    ))}
                  </div>

                  <span className="text-[11px] font-medium text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 dark:text-[#71717A]">
                    Jump →
                  </span>
                </div>

                {/* Title & Message */}
                <h4 className="mt-2 text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-[#FAFAFA]">
                  {d.title}
                </h4>
                <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-[#A1A1AA]">
                  {d.message}
                </p>

                {/* Collapsible Suggested Fix */}
                {d.suggestion && (
                  <div className="mt-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSuggestion(d);
                      }}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-indigo-600 transition-colors hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/10"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      <Lightbulb className="h-3 w-3" />
                      <span>Suggested Fix</span>
                    </button>

                    {isExpanded && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1.5 rounded-md border border-indigo-200/80 bg-indigo-50/60 px-3 py-2 text-xs leading-relaxed text-indigo-950 dark:border-indigo-500/25 dark:bg-indigo-500/[0.08] dark:text-indigo-100"
                      >
                        {d.suggestion}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
