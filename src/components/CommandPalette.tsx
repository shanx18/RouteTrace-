import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  CornerDownLeft,
  FileCheck2,
  Globe,
  Info,
  Layers,
  ListChecks,
  Search,
  Share2,
  ShieldAlert,
  Sparkles,
  SunMoon,
  X,
} from 'lucide-react';
import type { SampleConfig } from '../data/samples';
import type { Diagnostic, Platform } from '../engine/types';

export type ActiveTab = 'trace' | 'diagnostics' | 'translator' | 'batch' | 'report' | 'live';

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  samples: SampleConfig[];
  onSelectSample: (s: SampleConfig) => void;
  onSelectPlatform: (p: Platform) => void;
  onSelectTab: (t: ActiveTab) => void;
  onToggleTheme: () => void;
  onShare: () => void;
  onJumpToLine: (line: number) => void;
  diagnostics: Diagnostic[];
}

type CommandGroup =
  | 'Load Sample'
  | 'Switch Platform'
  | 'Go to Diagnostic Line'
  | 'Switch View'
  | 'Utilities';

interface CommandItem {
  id: string;
  group: CommandGroup;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'rose' | 'amber' | 'emerald' | 'cyan' | 'indigo' | 'zinc';
  keywords: string;
  icon: 'sample' | 'platform' | 'error' | 'warning' | 'info' | 'trace' | 'diagnostics' | 'translator' | 'batch' | 'report' | 'live' | 'theme' | 'share';
  run: () => void;
}

const GROUP_ORDER: CommandGroup[] = [
  'Load Sample',
  'Switch Platform',
  'Switch View',
  'Go to Diagnostic Line',
  'Utilities',
];

const BADGE_CLASSES: Record<NonNullable<CommandItem['badgeTone']>, string> = {
  rose: 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
  amber: 'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
  emerald: 'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
  cyan: 'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)]',
  indigo: 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]',
  zinc: 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
};

function renderItemIcon(icon: CommandItem['icon']) {
  switch (icon) {
    case 'sample':
      return <Sparkles className="h-3.5 w-3.5 text-[var(--status-warn)]" />;
    case 'platform':
      return <Layers className="h-3.5 w-3.5 text-[var(--text-primary)]" />;
    case 'error':
      return <AlertCircle className="h-3.5 w-3.5 text-[var(--status-err)]" />;
    case 'warning':
      return <AlertTriangle className="h-3.5 w-3.5 text-[var(--status-warn)]" />;
    case 'info':
      return <Info className="h-3.5 w-3.5 text-[var(--status-info)]" />;
    case 'trace':
      return <Activity className="h-3.5 w-3.5 text-[var(--status-ok)]" />;
    case 'diagnostics':
      return <ShieldAlert className="h-3.5 w-3.5 text-[var(--status-err)]" />;
    case 'translator':
      return <ArrowRightLeft className="h-3.5 w-3.5 text-[var(--status-info)]" />;
    case 'batch':
      return <ListChecks className="h-3.5 w-3.5 text-[var(--text-primary)]" />;
    case 'report':
      return <FileCheck2 className="h-3.5 w-3.5 text-[var(--status-ok)]" />;
    case 'live':
      return <Globe className="h-3.5 w-3.5 text-[var(--status-info)]" />;
    case 'theme':
      return <SunMoon className="h-3.5 w-3.5 text-[var(--text-primary)]" />;
    case 'share':
      return <Share2 className="h-3.5 w-3.5 text-[var(--status-ok)]" />;
  }
}

export function CommandPalette({
  isOpen,
  onClose,
  samples,
  onSelectSample,
  onSelectPlatform,
  onSelectTab,
  onToggleTheme,
  onShare,
  onJumpToLine,
  diagnostics,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const allItems = useMemo<CommandItem[]>(() => {
    const sampleItems: CommandItem[] = samples.map((s) => ({
      id: `sample-${s.id}`,
      group: 'Load Sample',
      title: s.label,
      subtitle: s.description,
      badge: s.platform.toUpperCase(),
      badgeTone: s.id === 'clean-reference' ? 'emerald' : 'indigo',
      keywords: `${s.label} ${s.badge} ${s.description} ${s.platform} sample preset`,
      icon: 'sample',
      run: () => onSelectSample(s),
    }));

    const platformDefs: { id: Platform; title: string; subtitle: string; badge: string }[] = [
      {
        id: 'netlify',
        title: 'Switch to Netlify / Cloudflare',
        subtitle: 'Parse _redirects syntax with splats & force rules',
        badge: '_redirects',
      },
      {
        id: 'vercel',
        title: 'Switch to Vercel',
        subtitle: 'Parse vercel.json redirects & rewrites arrays',
        badge: 'vercel.json',
      },
      {
        id: 'nextjs',
        title: 'Switch to Next.js',
        subtitle: 'Parse next.config.ts beforeFiles/afterFiles/fallback',
        badge: 'next.config.ts',
      },
      {
        id: 'nginx',
        title: 'Switch to Nginx',
        subtitle: 'Parse nginx.conf location, rewrite & proxy_pass blocks',
        badge: 'nginx.conf',
      },
    ];

    const platformItems: CommandItem[] = platformDefs.map((p) => ({
      id: `platform-${p.id}`,
      group: 'Switch Platform',
      title: p.title,
      subtitle: p.subtitle,
      badge: p.badge,
      badgeTone: 'zinc',
      keywords: `platform switch ${p.id} ${p.title} ${p.badge}`,
      icon: 'platform',
      run: () => onSelectPlatform(p.id),
    }));

    const viewItems: CommandItem[] = [
      {
        id: 'tab-trace',
        group: 'Switch View',
        title: 'Trace Waterfall & Hop Graph',
        subtitle: 'Inspect step-by-step evaluation and visual redirect graph',
        badge: 'Trace',
        badgeTone: 'emerald',
        keywords: 'view tab trace waterfall hop graph',
        icon: 'trace',
        run: () => onSelectTab('trace'),
      },
      {
        id: 'tab-diagnostics',
        group: 'Switch View',
        title: 'Conflict Diagnostics',
        subtitle: 'Review loops, shadowed rules, chains & open redirects',
        badge: `${diagnostics.length}`,
        badgeTone: diagnostics.some((d) => d.severity === 'error') ? 'rose' : 'zinc',
        keywords: 'view tab diagnostics errors warnings loops shadowed',
        icon: 'diagnostics',
        run: () => onSelectTab('diagnostics'),
      },
      {
        id: 'tab-translator',
        group: 'Switch View',
        title: 'Config Translator',
        subtitle: 'Migrate routing rules between Netlify, Vercel, Next.js & Nginx',
        badge: 'Migrate',
        badgeTone: 'cyan',
        keywords: 'view tab translator migrate convert export',
        icon: 'translator',
        run: () => onSelectTab('translator'),
      },
      {
        id: 'tab-batch',
        group: 'Switch View',
        title: 'Batch QA',
        subtitle: 'Test many URLs or CSV lists with filters & safe exports',
        badge: 'QA',
        badgeTone: 'zinc',
        keywords: 'view tab batch qa csv bulk urls export',
        icon: 'batch',
        run: () => onSelectTab('batch'),
      },
      {
        id: 'tab-report',
        group: 'Switch View',
        title: 'Migration Safety Report',
        subtitle: 'View 0–100 health score, deductions, Markdown & PDF export',
        badge: 'Score',
        badgeTone: 'emerald',
        keywords: 'view tab report safety score grade pdf markdown share',
        icon: 'report',
        run: () => onSelectTab('report'),
      },
      {
        id: 'tab-live',
        group: 'Switch View',
        title: 'Live Check',
        subtitle: 'Compare deployed URL redirect chains vs local simulation',
        badge: 'Live',
        badgeTone: 'cyan',
        keywords: 'view tab live probe check deployed server diff ssrf',
        icon: 'live',
        run: () => onSelectTab('live'),
      },
    ];

    const diagnosticItems: CommandItem[] = diagnostics.map((d) => ({
      id: `diag-${d.id}`,
      group: 'Go to Diagnostic Line',
      title: d.title,
      subtitle: d.message,
      badge: `Line ${d.line}`,
      badgeTone:
        d.severity === 'error' ? 'rose' : d.severity === 'warning' ? 'amber' : 'cyan',
      keywords: `diagnostic jump line ${d.line} ${d.category} ${d.severity} ${d.title} ${d.message}`,
      icon: d.severity,
      run: () => onJumpToLine(d.line),
    }));

    const utilityItems: CommandItem[] = [
      {
        id: 'util-theme',
        group: 'Utilities',
        title: 'Toggle Dark / Light Theme',
        subtitle: 'Switch between pure OLED dark and pure white light mode',
        badge: 'Theme',
        badgeTone: 'zinc',
        keywords: 'theme dark light mode appearance toggle',
        icon: 'theme',
        run: () => onToggleTheme(),
      },
      {
        id: 'util-share',
        group: 'Utilities',
        title: 'Copy Shareable URL',
        subtitle: 'Encode config, platform & test URL into the address hash',
        badge: 'Share',
        badgeTone: 'emerald',
        keywords: 'share copy link export url hash',
        icon: 'share',
        run: () => onShare(),
      },
    ];

    return [
      ...sampleItems,
      ...platformItems,
      ...viewItems,
      ...diagnosticItems,
      ...utilityItems,
    ];
  }, [
    samples,
    diagnostics,
    onSelectSample,
    onSelectPlatform,
    onSelectTab,
    onJumpToLine,
    onToggleTheme,
    onShare,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    const tokens = q.split(/\s+/);
    return allItems.filter((item) => {
      const haystack = `${item.group} ${item.title} ${item.subtitle ?? ''} ${item.badge ?? ''} ${item.keywords}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [allItems, query]);

  const grouped = useMemo(() => {
    const buckets: Array<{ group: CommandGroup; items: Array<{ item: CommandItem; flatIndex: number }> }> = [];
    let flatIndex = 0;
    for (const group of GROUP_ORDER) {
      const matches = filteredItems.filter((i) => i.group === group);
      if (matches.length === 0) continue;
      buckets.push({
        group,
        items: matches.map((item) => ({ item, flatIndex: flatIndex++ })),
      });
    }
    return buckets;
  }, [filteredItems]);

  const flatOrdered = useMemo(
    () => grouped.flatMap((g) => g.items.map((entry) => entry.item)),
    [grouped],
  );

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const el = itemRefs.current[activeIndex];
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (flatOrdered.length === 0) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % flatOrdered.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + flatOrdered.length) % flatOrdered.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const chosen = flatOrdered[activeIndex];
        if (chosen) {
          chosen.run();
          onClose();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, flatOrdered, activeIndex, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-start justify-center px-3 pt-[10vh] sm:px-4 sm:pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/30 backdrop-blur-[2px] dark:bg-black/60"
          />

          {/* Modal panel (pure #FFFFFF / #000000 elevated flat) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.8 }}
            className="lg-modal relative z-10 flex w-full max-w-[580px] flex-col overflow-hidden rounded-2xl bg-white dark:bg-black"
          >
            {/* Search input row */}
            <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search samples, platforms, diagnostics, or actions..."
                className="min-w-0 flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                aria-label="Search commands"
              />
              <kbd className="hidden shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)] sm:inline-flex">
                ESC
              </kbd>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close command palette"
                className="rt-btn-secondary inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full sm:hidden"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Grouped list */}
            <div className="max-h-[380px] overflow-y-auto bg-white p-2 dark:bg-black">
              {grouped.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 py-12 text-center">
                  <Search className="h-5 w-5 text-[var(--text-muted)]" />
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    No matching commands
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Try searching for a platform, sample, or line number.
                  </p>
                </div>
              ) : (
                grouped.map(({ group, items }) => (
                  <div key={group} className="mb-2 last:mb-0">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
                      {group}
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {items.map(({ item, flatIndex }) => {
                        const isActive = flatIndex === activeIndex;
                        return (
                          <button
                            key={item.id}
                            ref={(el) => {
                              itemRefs.current[flatIndex] = el;
                            }}
                            type="button"
                            onMouseEnter={() => setActiveIndex(flatIndex)}
                            onClick={() => {
                              item.run();
                              onClose();
                            }}
                            className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-[background-color,transform] duration-120 active:scale-[0.98] ${
                              isActive
                                ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border md:h-7 md:w-7 md:rounded-lg ${
                                  isActive
                                    ? 'border-[var(--border-strong)] bg-white dark:bg-black'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
                                }`}
                              >
                                {renderItemIcon(item.icon)}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-[13px] font-medium text-[var(--text-primary)] md:text-[12.5px]">
                                  {item.title}
                                </div>
                                {item.subtitle && (
                                  <div className="truncate text-[11px] text-[var(--text-muted)]">
                                    {item.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {item.badge && (
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                                    BADGE_CLASSES[item.badgeTone ?? 'zinc']
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              {isActive && (
                                <CornerDownLeft className="h-3.5 w-3.5 text-[var(--text-primary)]" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer hints */}
            <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2 text-[10.5px] text-[var(--text-muted)]">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-md border border-[var(--border-hairline)] bg-white px-1 font-mono text-[9.5px] dark:bg-black">
                    ↑↓
                  </kbd>
                  navigate
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-md border border-[var(--border-hairline)] bg-white px-1 font-mono text-[9.5px] dark:bg-black">
                    ↵
                  </kbd>
                  select
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-md border border-[var(--border-hairline)] bg-white px-1 font-mono text-[9.5px] dark:bg-black">
                    esc
                  </kbd>
                  close
                </span>
              </div>
              <span className="font-mono text-[10px] tabular-nums">
                {flatOrdered.length} {flatOrdered.length === 1 ? 'action' : 'actions'}
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
