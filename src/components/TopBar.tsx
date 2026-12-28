import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronDown,
  FileCode2,
  Moon,
  Search,
  Share2,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { SampleConfig } from '../data/samples';
import type { Platform } from '../engine/types';

export interface TopBarProps {
  platform: Platform;
  onPlatformChange: (p: Platform) => void;
  samples: SampleConfig[];
  activeSampleId: string | null;
  onSelectSample: (sample: SampleConfig) => void;
  onOpenCommandPalette: () => void;
  onShare: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  errorCount: number;
  warningCount: number;
  ruleCount: number;
}

const PLATFORMS: { id: Platform; label: string; short: string }[] = [
  { id: 'netlify', label: 'Netlify / CF', short: 'Netlify' },
  { id: 'vercel', label: 'Vercel', short: 'Vercel' },
  { id: 'nextjs', label: 'Next.js', short: 'Next.js' },
  { id: 'nginx', label: 'Nginx', short: 'Nginx' },
];

const PLATFORM_BADGE_CLASS: Record<Platform, string> = {
  netlify:
    'text-cyan-700 bg-cyan-500/10 border-cyan-500/25 dark:text-cyan-300 dark:bg-cyan-500/10 dark:border-cyan-400/20',
  vercel:
    'text-zinc-700 bg-zinc-500/10 border-zinc-500/25 dark:text-zinc-200 dark:bg-zinc-400/10 dark:border-zinc-400/20',
  nextjs:
    'text-indigo-700 bg-indigo-500/10 border-indigo-500/25 dark:text-indigo-300 dark:bg-indigo-500/12 dark:border-indigo-400/25',
  nginx:
    'text-emerald-700 bg-emerald-500/10 border-emerald-500/25 dark:text-emerald-300 dark:bg-emerald-500/10 dark:border-emerald-400/20',
};

function RouteTraceMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1"
        y="1"
        width="22"
        height="22"
        rx="6"
        className="fill-indigo-500/12 stroke-indigo-500/40 dark:fill-indigo-500/15 dark:stroke-indigo-400/35"
        strokeWidth="1"
      />
      <path
        d="M6.5 16.5H9.5C11.157 16.5 12 15.657 12 14V10C12 8.343 12.843 7.5 14.5 7.5H17.5"
        className="stroke-indigo-600 dark:stroke-indigo-400"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.2 5.4L17.6 7.5L15.2 9.6"
        className="stroke-indigo-600 dark:stroke-indigo-400"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 13.5C12 15.157 13.1 16.5 14.8 16.5H17.5"
        className="stroke-emerald-600 dark:stroke-emerald-400"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="6.5" cy="16.5" r="1.6" className="fill-cyan-600 dark:fill-cyan-400" />
    </svg>
  );
}

export function TopBar({
  platform,
  onPlatformChange,
  samples,
  activeSampleId,
  onSelectSample,
  onOpenCommandPalette,
  onShare,
  theme,
  onToggleTheme,
  ruleCount,
}: TopBarProps) {
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const activeSample = samples.find((s) => s.id === activeSampleId) ?? null;

  const isMac =
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);

  useEffect(() => {
    if (!samplesOpen) return;
    function handleOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setSamplesOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setSamplesOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [samplesOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function handleShareClick() {
    onShare();
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 1800);
  }

  return (
    <header className="lg-surface relative z-40 flex w-full min-w-0 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-[#e4e4e7] px-2.5 py-1.5 sm:h-12 sm:flex-nowrap sm:px-3 sm:py-0 dark:border-[#1f1f23]">
      {/* Left: Brand mark + subtle rule count (no redundant error badges) */}
      <div className="order-1 flex min-w-0 shrink items-center gap-2">
        <div className="flex shrink-0 items-center gap-2 select-none">
          <RouteTraceMark />
          <span className="whitespace-nowrap text-[14px] font-semibold tracking-[-0.03em] text-[var(--rt-text)]">
            Route<span className="text-indigo-600 dark:text-indigo-400">Trace</span>
          </span>
        </div>

        <div className="hidden h-4 w-px shrink-0 bg-zinc-300/70 xl:block dark:bg-[#27272a]" aria-hidden="true" />

        <span className="lg-pill hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--rt-muted)] xl:inline-flex">
          <FileCode2 className="h-3 w-3 shrink-0 text-[var(--rt-subtle)]" />
          {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'}
        </span>
      </div>

      {/* Center: Segmented Liquid Glass platform selector (own full-width row on mobile <640px) */}
      <nav
        aria-label="Target platform"
        className="lg-pill order-3 flex w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full border p-0.5 [scrollbar-width:none] sm:order-2 sm:w-auto sm:shrink [&::-webkit-scrollbar]:hidden"
      >
        {PLATFORMS.map((item) => {
          const isActive = platform === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onPlatformChange(item.id)}
              aria-pressed={isActive}
              className={`relative flex-1 shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-center text-[11px] font-medium tracking-[-0.01em] transition-colors whitespace-nowrap sm:flex-none sm:px-3 sm:text-[11.5px] ${
                isActive
                  ? 'text-[var(--rt-text)]'
                  : 'text-[var(--rt-muted)] hover:text-[var(--rt-text)]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="rt-platform-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.8 }}
                  className="lg-active-lens absolute inset-0 rounded-full"
                />
              )}
              <span className="relative z-10 hidden xl:inline">{item.label}</span>
              <span className="relative z-10 xl:hidden">{item.short}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Samples dropdown, Cmd+K, Theme, Share */}
      <div className="order-2 flex min-w-0 shrink-0 items-center gap-1 sm:order-3 sm:gap-1.5">
        {/* Load Broken Sample dropdown */}
        <div ref={dropdownRef} className="relative">
          <button
            type="button"
            onClick={() => setSamplesOpen((prev) => !prev)}
            aria-expanded={samplesOpen}
            aria-haspopup="menu"
            title="Load sample config"
            className={`inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-all whitespace-nowrap ${
              samplesOpen
                ? 'lg-active-lens text-[var(--rt-text)]'
                : 'lg-pill text-[var(--rt-muted)] hover:text-[var(--rt-text)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            <span className="hidden max-w-[140px] truncate 2xl:inline">
              {activeSample ? activeSample.label : 'Load Sample'}
            </span>
            <span className="hidden sm:inline 2xl:hidden">Samples</span>
            <ChevronDown
              className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                samplesOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          <AnimatePresence>
            {samplesOpen && (
              <motion.div
                role="menu"
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="rt-popover fixed right-2.5 left-2.5 mt-1.5 max-h-[70vh] overflow-y-auto rounded-xl p-1.5 sm:absolute sm:left-auto sm:right-0 sm:w-80"
              >
                <div className="flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--rt-subtle)]">
                    Sample Configs
                  </span>
                  <span className="font-mono text-[10px] text-[var(--rt-subtle)]">
                    {samples.length} presets
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  {samples.map((sample) => {
                    const isSelected = sample.id === activeSampleId;
                    const isClean = sample.id === 'clean-reference';
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectSample(sample);
                          setSamplesOpen(false);
                        }}
                        className={`group flex w-full cursor-pointer flex-col gap-1 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          isSelected
                            ? 'bg-[var(--rt-accent-glow)]'
                            : 'hover:bg-[var(--rt-panel-elevated)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[12px] font-medium text-[var(--rt-text)]">
                            {sample.label}
                          </span>
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase ${
                              PLATFORM_BADGE_CLASS[sample.platform]
                            }`}
                          >
                            {sample.platform}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-[11px] leading-[1.35] text-[var(--rt-muted)]">
                          {sample.description}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[9.5px] font-medium ${
                              isClean
                                ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {sample.badge}
                          </span>
                          {isSelected && (
                            <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                              active
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Cmd+K Command Palette trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Open command palette"
          aria-label="Open command palette"
          className="lg-pill inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] text-[var(--rt-muted)] transition-all hover:text-[var(--rt-text)]"
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <kbd className="hidden rounded border border-zinc-300/60 bg-white/40 px-1 py-0.25 font-mono text-[10px] text-[var(--rt-subtle)] lg:inline dark:border-white/[0.12] dark:bg-white/[0.06]">
            {isMac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </button>

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="lg-pill inline-flex h-7.5 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full border text-[var(--rt-muted)] transition-all hover:text-[var(--rt-text)]"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {/* Share / Export button */}
        <button
          type="button"
          onClick={handleShareClick}
          title="Copy shareable URL"
          className={`inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 sm:px-3 text-[11.5px] font-medium transition-all whitespace-nowrap ${
            copied
              ? 'border-emerald-400/50 bg-emerald-500/18 text-emerald-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] dark:text-emerald-300'
              : 'lg-active-lens text-indigo-700 hover:brightness-110 dark:text-indigo-100'
          }`}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Copied!</span>
            </>
          ) : (
            <>
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Share</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
