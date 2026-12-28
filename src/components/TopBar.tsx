import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronDown,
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

const PLATFORMS: { id: Platform; label: string }[] = [
  { id: 'netlify', label: 'Netlify' },
  { id: 'vercel', label: 'Vercel' },
  { id: 'nextjs', label: 'Next.js' },
  { id: 'nginx', label: 'Nginx' },
];

const PLATFORM_BADGE_CLASS: Record<Platform, string> = {
  netlify:
    'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)]',
  vercel:
    'border-[var(--border-hairline)] bg-[var(--brand-primary-tint)] text-[var(--text-primary)]',
  nextjs:
    'border-[var(--border-hairline)] bg-[var(--brand-primary-tint)] text-[var(--text-primary)]',
  nginx:
    'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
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
        className="fill-[var(--brand-primary-tint)] stroke-[var(--border-strong)]"
        strokeWidth="1"
      />
      <path
        d="M6.5 16.5H9.5C11.157 16.5 12 15.657 12 14V10C12 8.343 12.843 7.5 14.5 7.5H17.5"
        className="stroke-[var(--text-primary)]"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.2 5.4L17.6 7.5L15.2 9.6"
        className="stroke-[var(--text-primary)]"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 13.5C12 15.157 13.1 16.5 14.8 16.5H17.5"
        className="stroke-[var(--status-ok)]"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="6.5" cy="16.5" r="1.6" className="fill-[var(--text-primary)]" />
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
    <header className="relative z-40 flex w-full min-w-0 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 md:h-14 md:flex-nowrap md:px-4 md:py-0">
      {/* Left: Brand wordmark + rule count badge */}
      <div className="order-1 flex min-w-0 shrink items-center gap-2.5">
        <div className="flex shrink-0 items-center gap-2 select-none">
          <RouteTraceMark />
          <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            RouteTrace
          </span>
        </div>

        <span className="hidden shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)] lg:inline-flex">
          {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'}
        </span>
      </div>

      {/* Center: Segmented platform switcher */}
      <nav
        aria-label="Target platform"
        className="order-3 flex w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1 [scrollbar-width:none] md:order-2 md:w-auto md:shrink [&::-webkit-scrollbar]:hidden"
      >
        {PLATFORMS.map((item) => {
          const isActive = platform === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onPlatformChange(item.id)}
              aria-pressed={isActive}
              className={`relative flex-1 shrink-0 cursor-pointer whitespace-nowrap rounded-[7px] px-2.5 py-1 text-center text-[12px] font-medium tracking-[-0.01em] transition-colors md:flex-none md:px-3 ${
                isActive
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="rt-platform-pill"
                  transition={{ type: 'spring', stiffness: 480, damping: 34, mass: 0.7 }}
                  className="lg-active-lens absolute inset-0 rounded-[7px]"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Samples, Command Palette, Theme Toggle, Share */}
      <div className="order-2 flex min-w-0 shrink-0 items-center gap-1.5 md:order-3">
        {/* Opt-in Samples dropdown */}
        <div ref={dropdownRef} className="relative">
          <button
            type="button"
            onClick={() => setSamplesOpen((prev) => !prev)}
            aria-expanded={samplesOpen}
            aria-haspopup="menu"
            title="Load sample config"
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${
              samplesOpen
                ? 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--status-warn)]" />
            <span>Samples</span>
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
                className="rt-popover fixed right-3 left-3 mt-1.5 max-h-[70vh] overflow-y-auto rounded-xl p-1.5 md:absolute md:left-auto md:right-0 md:w-80"
              >
                <div className="flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                    Sample Configs
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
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
                            ? 'bg-[var(--bg-subtle)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                            {sample.label}
                          </span>
                          <span
                            className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${
                              PLATFORM_BADGE_CLASS[sample.platform]
                            }`}
                          >
                            {sample.platform}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-[11.5px] leading-[1.4] text-[var(--text-secondary)]">
                          {sample.description}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                              isClean
                                ? 'border-[var(--status-ok)]/20 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                                : 'border-[var(--status-err)]/20 bg-[var(--status-err-bg)] text-[var(--status-err)]'
                            }`}
                          >
                            {sample.badge}
                          </span>
                          {isSelected && (
                            <span className="font-mono text-[10.5px] font-medium text-[var(--text-primary)]">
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
          className="hidden h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:inline-flex"
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <kbd className="hidden rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1 font-mono text-[10px] text-[var(--text-muted)] lg:inline">
            {isMac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </button>

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {/* Share button */}
        <button
          type="button"
          onClick={handleShareClick}
          title="Copy shareable URL"
          className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] font-medium transition-colors sm:px-3 ${
            copied
              ? 'border border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
              : 'rt-btn-primary'
          }`}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Copied</span>
            </>
          ) : (
            <>
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Share</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
