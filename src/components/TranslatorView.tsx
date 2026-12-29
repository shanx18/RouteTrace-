import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
} from 'lucide-react';
import type { Platform, RouteRule } from '../engine/types';
import { PLATFORM_META } from '../engine/parsers';
import { translateConfig } from '../engine/translator';

export interface TranslatorViewProps {
  sourcePlatform: Platform;
  sourceConfig: string;
  rules: RouteRule[];
  theme: 'dark' | 'light';
  targetPlatform?: Platform;
  onTargetPlatformChange?: (p: Platform) => void;
}

const ALL_PLATFORMS: Platform[] = ['netlify', 'vercel', 'nextjs', 'nginx'];

function pickDefaultTarget(source: Platform): Platform {
  if (source === 'netlify') return 'vercel';
  if (source === 'vercel') return 'netlify';
  return 'netlify';
}

function renderTokenizedLine(line: string, platform: Platform, isDark: boolean): ReactNode {
  const trimmed = line.trim();
  if (!trimmed) return '\u00A0';

  const commentColor = 'text-[var(--text-muted)] italic';
  const keywordColor = isDark ? 'text-blue-400 font-medium' : 'text-blue-700 font-medium';
  const stringColor = isDark ? 'text-emerald-400' : 'text-emerald-700';
  const numberColor = isDark ? 'text-amber-400 font-semibold' : 'text-amber-700 font-semibold';
  const paramColor = isDark ? 'text-sky-400' : 'text-sky-700';
  const linkColor = isDark
    ? 'text-blue-300 underline decoration-blue-500/40'
    : 'text-blue-700 underline decoration-blue-500/40';

  if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
    return <span className={commentColor}>{line}</span>;
  }

  if (platform === 'netlify') {
    const parts = line.split(/(\s+)/);
    return parts.map((part, idx) => {
      if (/^\s+$/.test(part)) return <span key={idx}>{part}</span>;
      if (/^[1-5]\d{2}!?$/.test(part)) return <span key={idx} className={numberColor}>{part}</span>;
      if (/^https?:\/\//.test(part)) return <span key={idx} className={linkColor}>{part}</span>;
      if (part.startsWith('/') || part.includes(':')) {
        const sub = part.split(/(:[A-Za-z_][A-Za-z0-9_]*[*+]?|\*)/g);
        return (
          <span key={idx} className={stringColor}>
            {sub.map((s, si) =>
              /^(:[A-Za-z_][A-Za-z0-9_]*[*+]?|\*)$/.test(s) ? (
                <span key={si} className={paramColor}>{s}</span>
              ) : (
                <span key={si}>{s}</span>
              ),
            )}
          </span>
        );
      }
      if (part.startsWith('#')) return <span key={idx} className={commentColor}>{part}</span>;
      return <span key={idx}>{part}</span>;
    });
  }

  if (platform === 'nginx') {
    const parts = line.split(/(\s+|[;{}])/);
    const directives = new Set([
      'server',
      'location',
      'rewrite',
      'return',
      'proxy_pass',
      'listen',
      'server_name',
      'if',
      'set',
      'add_header',
    ]);
    const flags = new Set(['permanent', 'redirect', 'break', 'last']);
    return parts.map((part, idx) => {
      if (directives.has(part)) return <span key={idx} className={keywordColor}>{part}</span>;
      if (flags.has(part)) return <span key={idx} className={numberColor}>{part}</span>;
      if (/^\$[A-Za-z0-9_]+$/.test(part)) return <span key={idx} className={paramColor}>{part}</span>;
      if (/^[0-9]{3}$/.test(part)) return <span key={idx} className={numberColor}>{part}</span>;
      if (/^https?:\/\//.test(part)) return <span key={idx} className={linkColor}>{part}</span>;
      if (part.startsWith('^') || part.startsWith('/')) {
        return <span key={idx} className={stringColor}>{part}</span>;
      }
      return <span key={idx}>{part}</span>;
    });
  }

  const tokens = line.split(/("(?:[^"\\]|\\.)*"|\b(?:true|false|null|import|type|from|const|async|return|export|default)\b|\b\d{3}\b)/g);
  return tokens.map((tok, idx) => {
    if (!tok) return null;
    if (tok.startsWith('"') && tok.endsWith('"')) {
      const nextTok = tokens[idx + 1] ?? '';
      if (nextTok.trimStart().startsWith(':')) {
        return <span key={idx} className={paramColor}>{tok}</span>;
      }
      return <span key={idx} className={stringColor}>{tok}</span>;
    }
    if (/^(?:true|false|null|import|type|from|const|async|return|export|default)$/.test(tok)) {
      return <span key={idx} className={keywordColor}>{tok}</span>;
    }
    if (/^\d{3}$/.test(tok)) {
      return <span key={idx} className={numberColor}>{tok}</span>;
    }
    return <span key={idx}>{tok}</span>;
  });
}

export function TranslatorView({
  sourcePlatform,
  sourceConfig,
  rules,
  theme,
  targetPlatform: controlledTarget,
  onTargetPlatformChange,
}: TranslatorViewProps) {
  const isDark = theme === 'dark';
  const [uncontrolledTarget, setUncontrolledTarget] = useState<Platform>(() =>
    pickDefaultTarget(sourcePlatform),
  );
  const targetPlatform = controlledTarget ?? uncontrolledTarget;
  const setTargetPlatform = (next: Platform) => {
    if (onTargetPlatformChange) onTargetPlatformChange(next);
    else setUncontrolledTarget(next);
  };
  const [copied, setCopied] = useState(false);
  const [notesOpen, setNotesOpen] = useState(true);
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    if (targetPlatform === sourcePlatform) {
      setTargetPlatform(pickDefaultTarget(sourcePlatform));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcePlatform, targetPlatform]);

  const translation = useMemo(
    () => translateConfig(rules, sourcePlatform, targetPlatform),
    [rules, sourcePlatform, targetPlatform],
  );

  const sourceLines = useMemo(() => sourceConfig.split('\n'), [sourceConfig]);
  const targetLines = useMemo(() => translation.output.split('\n'), [translation.output]);

  const targetDiffFlags = useMemo(() => {
    const sourceSet = new Set(sourceLines.map((l) => l.trim()).filter(Boolean));
    return targetLines.map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return 'same' as const;
      if (trimmed.startsWith('# Translated') || trimmed.startsWith('// Translated')) {
        return 'added' as const;
      }
      if (!sourceSet.has(trimmed)) {
        return 'converted' as const;
      }
      return 'same' as const;
    });
  }, [sourceLines, targetLines]);

  const sourceMeta = PLATFORM_META[sourcePlatform];
  const targetMeta = PLATFORM_META[targetPlatform];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(translation.output);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = translation.output;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([translation.output], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = targetMeta.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const isLossy = translation.lossyCount > 0;
  const noteCount = translation.notes.length;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Target Platform Selector Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            Translate to
          </span>
          <div className="flex flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ALL_PLATFORMS.map((p) => {
              const meta = PLATFORM_META[p];
              const isSource = p === sourcePlatform;
              const isSelected = p === targetPlatform;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setTargetPlatform(p)}
                  className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] font-medium transition-all duration-150 active:scale-[0.98] md:h-[28px] ${
                    isSelected
                      ? 'lg-active-lens text-[var(--text-primary)]'
                      : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{meta.shortLabel}</span>
                  {isSource && (
                    <span className="rounded-full bg-[var(--brand-primary-tint)] px-1.5 font-mono text-[9.5px] uppercase text-[var(--text-muted)]">
                      src
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
          <span>{sourceMeta.filename}</span>
          <ArrowRight className="h-3 w-3 text-[var(--text-secondary)]" />
          <span className="font-medium text-[var(--text-primary)]">
            {targetMeta.filename}
          </span>
        </div>
      </div>

      {/* Migration Fidelity Banner */}
      <div
        className={`rounded-2xl border px-3.5 py-2.5 ${
          isLossy
            ? 'border-[var(--status-warn)]/30 bg-[var(--bg-canvas)]'
            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            {isLossy ? (
              <AlertTriangle className="h-4 w-4 text-[var(--status-warn)]" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-[var(--status-ok)]" />
            )}
            <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
              <span className="font-mono font-semibold tabular-nums">{rules.length}</span>{' '}
              {rules.length === 1 ? 'rule' : 'rules'} translated from{' '}
              <span className="font-semibold">{sourceMeta.label}</span> to{' '}
              <span className="font-semibold">{targetMeta.label}</span>
            </span>

            {noteCount > 0 ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                  isLossy
                    ? 'border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
                    : 'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                }`}
              >
                {noteCount} {isLossy ? 'conversion ' : ''}
                {noteCount === 1 ? 'note' : 'notes'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--status-ok)]">
                100% Fidelity
              </span>
            )}
          </div>

          {noteCount > 0 && (
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-[11.5px] font-medium md:h-7"
            >
              {notesOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span>{notesOpen ? 'Hide notes' : 'Show notes'}</span>
            </button>
          )}
        </div>

        {notesOpen && noteCount > 0 && (
          <ul className="mt-2.5 space-y-1.5 border-t border-[var(--border-hairline)] pt-2.5 text-[12.5px] leading-[1.45] text-[var(--text-secondary)]">
            {translation.notes.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span
                  className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${
                    isLossy ? 'bg-[var(--status-warn)]' : 'bg-[var(--status-ok)]'
                  }`}
                />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Code Panes */}
      <div className={`grid min-h-0 flex-1 gap-3 ${showSource ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        {showSource && (
          <div className="flex min-h-[220px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span className="font-mono text-[12px] font-medium text-[var(--text-primary)]">
                  {sourceMeta.filename}
                </span>
                <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--text-secondary)]">
                  Source
                </span>
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {sourceLines.length} lines
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-auto bg-[var(--bg-canvas)] py-2 font-mono text-[13px] leading-[1.6]">
              {sourceLines.map((line, i) => (
                <div key={i} className="flex min-w-max items-baseline px-2.5">
                  <span className="w-8 shrink-0 select-none pr-3 text-right text-[11px] text-[var(--text-muted)]">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre text-[var(--text-primary)]">
                    {renderTokenizedLine(line, sourcePlatform, isDark)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex min-h-[260px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-3.5 w-3.5 text-[var(--text-primary)]" />
              <span className="font-mono text-[12px] font-medium text-[var(--text-primary)]">
                {targetMeta.filename}
              </span>
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--text-primary)]">
                Target
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {targetLines.length} lines
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSource((prev) => !prev)}
                className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-medium transition-all duration-150 active:scale-[0.98] md:h-8 md:px-3 md:text-[11.5px] ${
                  showSource
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--bg-canvas)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                {showSource ? 'Hide Source' : 'Compare Source'}
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-medium transition-all duration-150 active:scale-[0.98] md:h-8 md:px-3 md:text-[11.5px] ${
                  copied
                    ? 'border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                {copied ? <Check className="h-3.5 w-3.5 md:h-3 md:w-3" /> : <Copy className="h-3.5 w-3.5 md:h-3 md:w-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="rt-btn-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium md:h-8 md:px-3 md:text-[11.5px]"
              >
                <Download className="h-3.5 w-3.5 md:h-3 md:w-3" />
                <span>Download</span>
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto bg-[var(--bg-canvas)] py-2 font-mono text-[13px] leading-[1.6]">
            {targetLines.map((line, i) => {
              const flag = targetDiffFlags[i];
              const rowBg = showSource
                ? flag === 'added'
                  ? 'bg-[var(--status-ok-bg)]'
                  : flag === 'converted'
                    ? 'bg-[var(--status-info-bg)]'
                    : ''
                : '';
              const barCls =
                flag === 'added'
                  ? 'text-[var(--status-ok)]'
                  : flag === 'converted'
                    ? 'text-[var(--status-info)]'
                    : 'text-transparent';
              const marker = flag === 'added' ? '+' : flag === 'converted' ? '~' : ' ';

              return (
                <div
                  key={i}
                  className={`flex min-w-max items-baseline px-2.5 ${rowBg}`}
                >
                  <span className="w-8 shrink-0 select-none pr-3 text-right text-[11px] text-[var(--text-muted)]">
                    {i + 1}
                  </span>
                  {showSource && (
                    <span className={`w-4 shrink-0 select-none text-center text-[11px] font-semibold ${barCls}`}>
                      {marker}
                    </span>
                  )}
                  <span className="whitespace-pre text-[var(--text-primary)]">
                    {renderTokenizedLine(line, targetPlatform, isDark)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
