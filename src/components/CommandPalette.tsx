import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  CornerDownLeft,
  Info,
  Layers,
  Search,
  Share2,
  ShieldAlert,
  Sparkles,
  SunMoon,
} from 'lucide-react';
import type { SampleConfig } from '../data/samples';
import type { Diagnostic, Platform } from '../engine/types';

export type ActiveTab = 'trace' | 'diagnostics' | 'translator';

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
  icon: 'sample' | 'platform' | 'error' | 'warning' | 'info' | 'trace' | 'diagnostics' | 'translator' | 'theme' | 'share';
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
  rose: 'border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400',
  amber: 'border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  emerald: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  cyan: 'border-cyan-500/25 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
  indigo: 'border-indigo-500/25 bg-indigo-500/12 text-indigo-600 dark:text-indigo-300',
  zinc: 'border-[var(--rt-border)] bg-[var(--rt-panel-elevated)] text-[var(--rt-muted)]',
};

function renderItemIcon(icon: CommandItem['icon']) {
  switch (icon) {
    case 'sample':
      return <Sparkles className="h-3.5 w-3.5 text-amber-500" />;
    case 'platform':
      return <Layers className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />;
    case 'error':
      return <AlertCircle className="h-3.5 w-3.5 text-rose-500" />;
    case 'warning':
      return <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />;
    case 'info':
      return <Info className="h-3.5 w-3.5 text-cyan-500" />;
    case 'trace':
      return <Activity className="h-3.5 w-3.5 text-emerald-500" />;
    case 'diagnostics':
      return <ShieldAlert className="h-3.5 w-3.5 text-rose-500" />;
    case 'translator':
      return <ArrowRightLeft className="h-3.5 w-3.5 text-cyan-500" />;
    case 'theme':
      return <SunMoon className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />;
    case 'share':
      return <Share2 className="h-3.5 w-3.5 text-emerald-500" />;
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
        subtitle: 'Switch between obsidian dark and crisp zinc light mode',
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

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-[3px]"
          />

          {/* Modal panel */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.8 }}
            className="lg-modal relative z-10 flex w-full max-w-[580px] flex-col overflow-hidden rounded-2xl"
          >
            {/* Search input row */}
            <div className="flex items-center gap-2.5 border-b border-[var(--rt-border)] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-[var(--rt-subtle)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search samples, platforms, diagnostics, or actions..."
                className="w-full bg-transparent text-[13.5px] text-[var(--rt-text)] placeholder:text-[var(--rt-subtle)] focus:outline-none"
                aria-label="Search commands"
              />
              <kbd className="shrink-0 rounded border border-[var(--rt-border)] bg-[var(--rt-bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--rt-subtle)]">
                ESC
              </kbd>
            </div>

            {/* Grouped list */}
            <div className="max-h-[380px] overflow-y-auto p-2">
              {grouped.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 py-12 text-center">
                  <Search className="h-5 w-5 text-[var(--rt-subtle)]" />
                  <p className="text-[12.5px] font-medium text-[var(--rt-muted)]">
                    No matching commands
                  </p>
                  <p className="text-[11px] text-[var(--rt-subtle)]">
                    Try searching for a platform, sample, or line number.
                  </p>
                </div>
              ) : (
                grouped.map(({ group, items }) => (
                  <div key={group} className="mb-2 last:mb-0">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--rt-subtle)]">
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
                            className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                              isActive
                                ? 'bg-[var(--rt-accent-glow)] text-[var(--rt-text)]'
                                : 'text-[var(--rt-muted)] hover:bg-[var(--rt-panel-elevated)]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                                  isActive
                                    ? 'border-[var(--rt-accent-border)] bg-[var(--rt-panel)]'
                                    : 'border-[var(--rt-border)] bg-[var(--rt-bg-subtle)]'
                                }`}
                              >
                                {renderItemIcon(item.icon)}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-[12.5px] font-medium text-[var(--rt-text)]">
                                  {item.title}
                                </div>
                                {item.subtitle && (
                                  <div className="truncate text-[11px] text-[var(--rt-subtle)]">
                                    {item.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {item.badge && (
                                <span
                                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                    BADGE_CLASSES[item.badgeTone ?? 'zinc']
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              {isActive && (
                                <CornerDownLeft className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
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
            <div className="flex items-center justify-between border-t border-[var(--rt-border)] bg-white px-3.5 py-2 text-[10.5px] text-[var(--rt-subtle)] dark:bg-black">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-[var(--rt-border)] bg-[var(--rt-panel)] px-1 font-mono text-[9.5px]">
                    ↑↓
                  </kbd>
                  navigate
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-[var(--rt-border)] bg-[var(--rt-panel)] px-1 font-mono text-[9.5px]">
                    ↵
                  </kbd>
                  select
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-[var(--rt-border)] bg-[var(--rt-panel)] px-1 font-mono text-[9.5px]">
                    esc
                  </kbd>
                  close
                </span>
              </div>
              <span className="font-mono text-[10px]">
                {flatOrdered.length} {flatOrdered.length === 1 ? 'action' : 'actions'}
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
