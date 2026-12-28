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
  Sparkles,
} from 'lucide-react';
import type { Platform, RouteRule } from '../engine/types';
import { PLATFORM_META } from '../engine/parsers';
import { translateConfig } from '../engine/translator';

export interface TranslatorViewProps {
  sourcePlatform: Platform;
  sourceConfig: string;
  rules: RouteRule[];
  theme: 'dark' | 'light';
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

  const commentColor = isDark ? 'text-[#71717A] italic' : 'text-zinc-500 italic';
  const keywordColor = isDark ? 'text-indigo-300 font-medium' : 'text-indigo-700 font-medium';
  const stringColor = isDark ? 'text-emerald-300' : 'text-emerald-700';
  const numberColor = isDark ? 'text-amber-300 font-semibold' : 'text-amber-700 font-semibold';
  const paramColor = isDark ? 'text-cyan-300' : 'text-cyan-700';
  const linkColor = isDark ? 'text-sky-300 underline decoration-sky-500/40' : 'text-sky-700 underline decoration-sky-500/40';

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

  // JSON / TypeScript light tokenization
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
}: TranslatorViewProps) {
  const isDark = theme === 'dark';
  const [targetPlatform, setTargetPlatform] = useState<Platform>(() =>
    pickDefaultTarget(sourcePlatform),
  );
  const [copied, setCopied] = useState(false);
  const [notesOpen, setNotesOpen] = useState(true);
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    if (targetPlatform === sourcePlatform) {
      setTargetPlatform(pickDefaultTarget(sourcePlatform));
    }
  }, [sourcePlatform, targetPlatform]);

  const translation = useMemo(
    () => translateConfig(rules, sourcePlatform, targetPlatform),
    [rules, sourcePlatform, targetPlatform],
  );

  const sourceLines = useMemo(() => sourceConfig.split('\n'), [sourceConfig]);
  const targetLines = useMemo(() => translation.output.split('\n'), [translation.output]);

  // Mark target lines that differ from the raw source lines as converted/added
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

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Target Platform Selector Strip */}
      <div className="lg-panel flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-[#A1A1AA]">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
            Translate to
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {ALL_PLATFORMS.map((p) => {
              const meta = PLATFORM_META[p];
              const isSource = p === sourcePlatform;
              const isSelected = p === targetPlatform;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setTargetPlatform(p)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${
                    isSelected
                      ? 'border-indigo-500/60 bg-indigo-50 text-indigo-700 dark:border-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-200'
                      : isSource
                        ? 'border-[#e4e4e7] bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-800 dark:border-[#27272a] dark:bg-black dark:text-zinc-500 dark:hover:text-zinc-300'
                        : 'border-[#e4e4e7] bg-white text-zinc-800 hover:border-zinc-300 hover:text-zinc-950 dark:border-[#27272a] dark:bg-black dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:text-white'
                  }`}
                >
                  <span>{meta.shortLabel}</span>
                  {isSource && (
                    <span className="rounded bg-zinc-200/80 px-1 font-mono text-[9.5px] uppercase text-zinc-500 dark:bg-[#1E1E22] dark:text-[#71717A]">
                      src
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500 dark:text-[#71717A]">
          <span>{sourceMeta.filename}</span>
          <ArrowRight className="h-3 w-3 text-indigo-500 dark:text-indigo-400" />
          <span className="font-medium text-zinc-900 dark:text-[#FAFAFA]">
            {targetMeta.filename}
          </span>
        </div>
      </div>

      {/* Migration Fidelity Banner */}
      <div
        className={`rounded-xl border px-3.5 py-2.5 ${
          isLossy
            ? 'border-amber-500/45 bg-white dark:border-amber-500/45 dark:bg-black'
            : 'border-emerald-500/40 bg-white dark:border-emerald-500/40 dark:bg-black'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            {isLossy ? (
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            )}
            <span className="text-xs font-medium text-zinc-950 dark:text-white">
              <span className="font-mono font-semibold">{rules.length}</span>{' '}
              {rules.length === 1 ? 'rule' : 'rules'} translated from{' '}
              <span className="font-semibold">{sourceMeta.label}</span> to{' '}
              <span className="font-semibold">{targetMeta.label}</span>
            </span>

            {translation.notes.length > 0 ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                  isLossy
                    ? 'border-amber-500/45 bg-amber-500/10 text-amber-900 dark:border-amber-500/45 dark:bg-amber-500/15 dark:text-amber-200'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200'
                }`}
              >
                {translation.notes.length} {isLossy ? 'conversion ' : ''}
                {translation.notes.length === 1 ? 'note' : 'notes'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200">
                100% Fidelity
              </span>
            )}
          </div>

          {translation.notes.length > 0 && (
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-black/5 dark:text-[#D4D4D8] dark:hover:bg-white/5"
            >
              {notesOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span>
                {translation.notes.length} {translation.notes.length === 1 ? 'note' : 'notes'}
              </span>
            </button>
          )}
        </div>

        {notesOpen && translation.notes.length > 0 && (
          <ul className="mt-2 space-y-1 border-t border-zinc-200/70 pt-2 text-xs text-zinc-700 dark:border-white/10 dark:text-[#D4D4D8]">
            {translation.notes.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    isLossy ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Target Output Pane (full width by default; optional Source side-by-side toggle) */}
      <div className={`grid min-h-0 flex-1 gap-3 ${showSource ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        {/* Optional Source Pane */}
        {showSource && (
          <div className="flex min-h-[220px] min-w-0 flex-col overflow-hidden rounded-xl border border-[#e4e4e7] bg-white dark:border-[#1f1f23] dark:bg-black">
            <div className="flex items-center justify-between border-b border-[#e4e4e7] bg-white px-3 py-2 dark:border-[#1f1f23] dark:bg-black">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span className="font-mono text-xs font-medium text-zinc-950 dark:text-white">
                  {sourceMeta.filename}
                </span>
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                  Source
                </span>
              </div>
              <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                {sourceLines.length} lines
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-auto bg-white py-2 font-mono text-[12px] leading-6 dark:bg-black">
              {sourceLines.map((line, i) => (
                <div
                  key={i}
                  className="flex items-baseline px-2 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
                >
                  <span className="w-8 shrink-0 select-none pr-3 text-right text-[11px] text-zinc-400 dark:text-[#52525B]">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre-wrap break-all text-zinc-800 dark:text-[#E4E4E7]">
                    {renderTokenizedLine(line, sourcePlatform, isDark)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Target Pane (full width, zero horizontal clipping, high-contrast code well) */}
        <div className="lg-panel flex min-h-[260px] min-w-0 flex-col overflow-hidden rounded-2xl border border-indigo-300/60 dark:border-indigo-400/28">
          <div className="lg-surface flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/70 px-3 py-2 dark:border-white/[0.08]">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
              <span className="font-mono text-xs font-medium text-zinc-900 dark:text-[#FAFAFA]">
                {targetMeta.filename}
              </span>
              <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                Target
              </span>
              <span className="font-mono text-[11px] text-zinc-500 dark:text-[#71717A]">
                {targetLines.length} lines
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSource((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  showSource
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/45 dark:bg-indigo-500/15 dark:text-indigo-200'
                    : 'border-[#e4e4e7] bg-white text-zinc-700 hover:border-zinc-300 hover:text-zinc-950 dark:border-[#27272a] dark:bg-black dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-white'
                }`}
              >
                {showSource ? 'Hide Source' : 'Compare Source'}
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  copied
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/45 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'border-[#e4e4e7] bg-white text-zinc-700 hover:border-zinc-300 hover:text-zinc-950 dark:border-[#27272a] dark:bg-black dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-white'
                }`}
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
              >
                <Download className="h-3 w-3" />
                <span>Download</span>
              </button>
            </div>
          </div>

          <div className="lg-code-well min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-2 font-mono text-[12px] leading-6">
            {targetLines.map((line, i) => {
              const flag = targetDiffFlags[i];
              const rowBg = showSource
                ? flag === 'added'
                  ? 'bg-emerald-50/70 dark:bg-emerald-500/[0.08]'
                  : flag === 'converted'
                    ? 'bg-cyan-50/45 dark:bg-cyan-500/[0.045]'
                    : ''
                : '';
              const barCls =
                flag === 'added'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : flag === 'converted'
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-transparent';
              const marker = flag === 'added' ? '+' : flag === 'converted' ? '~' : ' ';

              return (
                <div
                  key={i}
                  className={`flex min-w-0 items-baseline px-2.5 ${rowBg} hover:bg-zinc-50/80 dark:hover:bg-white/[0.03]`}
                >
                  <span className="w-8 shrink-0 select-none pr-3 text-right text-[11px] text-zinc-400 dark:text-[#52525B]">
                    {i + 1}
                  </span>
                  {showSource && (
                    <span className={`w-3.5 shrink-0 select-none text-center text-[11px] font-semibold ${barCls}`}>
                      {marker}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-zinc-800 dark:text-[#E4E4E7]">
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
