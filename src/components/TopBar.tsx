import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronDown,
  Moon,
  Search,
  Share2,
  Sparkles,
  Sun,
  X,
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
  onLogoClick?: () => void;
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
    'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]',
  nextjs:
    'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]',
  nginx:
    'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
};

function RouteTraceMark() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="15"
        strokeWidth="1.5"
        className="fill-[#09090b] stroke-[#27272a] dark:fill-white dark:stroke-[#e4e4e7]"
      />
      <g opacity="0.42">
        <path
          d="M24 42.5H45.5"
          strokeWidth="4.2"
          strokeLinecap="round"
          className="stroke-white dark:stroke-[#09090b]"
        />
        <circle
          cx="46"
          cy="42.5"
          r="3.6"
          className="fill-white dark:fill-[#09090b]"
        />
      </g>
      <path
        d="M17.5 42.5H22.5C28.2 42.5 31.2 38.4 31.8 32.5C32.4 26.6 35.4 22.5 41.1 22.5H45.8"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-white dark:stroke-[#09090b]"
      />
      <path
        d="M40.8 17L46.8 22.5L40.8 28"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-white dark:stroke-[#09090b]"
      />
      <circle
        cx="17.5"
        cy="42.5"
        r="4.4"
        className="fill-white dark:fill-[#09090b]"
      />
    </svg>
  );
}

interface AnchorPos {
  top: number;
  right: number;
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
  onLogoClick,
}: TopBarProps) {
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [anchorPos, setAnchorPos] = useState<AnchorPos>({ top: 64, right: 16 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const wasOpenRef = useRef(false);

  const isMac =
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);

  // Sync desktop breakpoint cleanly for portal positioning
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Measure trigger button rect on open and resize so desktop popover sits right below it
  useEffect(() => {
    if (!samplesOpen) return;

    const updateAnchor = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const top = Math.min(window.innerHeight - 160, Math.max(12, rect.bottom + 8));
      const right = Math.max(12, window.innerWidth - rect.right);
      setAnchorPos({ top, right });
    };

    updateAnchor();
    window.addEventListener('resize', updateAnchor);
    window.addEventListener('scroll', updateAnchor, true);
    return () => {
      window.removeEventListener('resize', updateAnchor);
      window.removeEventListener('scroll', updateAnchor, true);
    };
  }, [samplesOpen]);

  // Escape key closes menu & restores focus back to Samples button
  useEffect(() => {
    if (!samplesOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRef.current?.focus();
      }
      return;
    }
    wasOpenRef.current = true;

    const rafId = window.requestAnimationFrame(() => {
      sheetRef.current?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSamplesOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);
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

  const samplesPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {samplesOpen && (
              <div
                className="fixed inset-0 z-[100]"
                role="presentation"
                data-samples-portal
              >
                {/* Translucent dimmed backdrop — clicking outside closes menu */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  onClick={() => setSamplesOpen(false)}
                  aria-hidden="true"
                  data-samples-backdrop
                  className="fixed inset-0 bg-black/25 backdrop-blur-[2px] dark:bg-black/55"
                />

                {/* Mobile bottom-anchored rounded-2xl sheet / Desktop top-right anchored popover */}
                <motion.div
                  ref={sheetRef}
                  tabIndex={-1}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Sample Configurations"
                  data-samples-dialog
                  initial={
                    isDesktop
                      ? { opacity: 0, y: -6, scale: 0.98 }
                      : { opacity: 0, y: 28, scale: 0.98 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    isDesktop
                      ? { opacity: 0, y: -4, scale: 0.98 }
                      : { opacity: 0, y: 24, scale: 0.98 }
                  }
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  style={
                    isDesktop
                      ? {
                          top: `${anchorPos.top}px`,
                          right: `${anchorPos.right}px`,
                          maxHeight: `calc(100dvh - ${anchorPos.top + 16}px)`,
                        }
                      : undefined
                  }
                  className="rt-popover fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-[101] flex max-h-[82dvh] flex-col overflow-hidden rounded-2xl bg-white outline-none dark:bg-black md:inset-x-auto md:bottom-auto md:w-[360px]"
                >
                  {/* Mobile grab handle */}
                  <div className="flex shrink-0 justify-center pt-2.5 md:hidden" aria-hidden="true">
                    <span className="h-1 w-9 rounded-full bg-[var(--border-strong)]" />
                  </div>

                  {/* Sticky header */}
                  <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-white px-4 py-3 dark:bg-black">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-primary)]">
                        Sample Configs
                      </span>
                      <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-[var(--text-secondary)]">
                        {samples.length} presets
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSamplesOpen(false)}
                      aria-label="Close sample configs"
                      className="rt-btn-secondary inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Preset cards */}
                  <div
                    role="menu"
                    className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain bg-white p-2.5 dark:bg-black"
                  >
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
                          className={`group flex w-full cursor-pointer flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-[background-color,border-color,transform] duration-150 active:scale-[0.98] ${
                            isSelected
                              ? 'border-[var(--border-strong)] bg-[var(--bg-subtle)]'
                              : 'border-[var(--border-hairline)] bg-white hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] dark:bg-black'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                              {sample.label}
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                                PLATFORM_BADGE_CLASS[sample.platform]
                              }`}
                            >
                              {sample.platform}
                            </span>
                          </div>

                          <p className="line-clamp-2 text-[12px] leading-[1.45] text-[var(--text-secondary)]">
                            {sample.description}
                          </p>

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                                isClean
                                  ? 'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                                  : 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]'
                              }`}
                            >
                              {sample.badge}
                            </span>
                            {isSelected && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-medium text-[var(--text-primary)]">
                                <Check className="h-3 w-3" />
                                active
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )
      : null;

  return (
    <header className="relative z-40 flex w-full min-w-0 shrink-0 flex-wrap items-center justify-between gap-x-2.5 gap-y-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 md:h-14 md:flex-nowrap md:px-4 md:py-0">
      {/* Left: Brand wordmark + rule count pill */}
      <div className="order-1 flex min-w-0 shrink items-center gap-2.5">
        {onLogoClick ? (
          <button
            type="button"
            onClick={onLogoClick}
            aria-label="Return to RouteTrace intro page"
            className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-2 rounded-full pr-2 text-left select-none transition-[opacity,transform] duration-150 hover:opacity-80 active:scale-[0.98] md:min-h-[34px]"
          >
            <RouteTraceMark />
            <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
              RouteTrace
            </span>
          </button>
        ) : (
          <div className="flex min-h-[40px] shrink-0 items-center gap-2 select-none md:min-h-[34px]">
            <RouteTraceMark />
            <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
              RouteTrace
            </span>
          </div>
        )}

        <span className="hidden shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)] lg:inline-flex">
          {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'}
        </span>
      </div>

      {/* Center: Segmented platform switcher */}
      <nav
        aria-label="Target platform"
        className="order-3 flex w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1 [scrollbar-width:none] md:order-2 md:w-auto md:shrink [&::-webkit-scrollbar]:hidden"
      >
        {PLATFORMS.map((item) => {
          const isActive = platform === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onPlatformChange(item.id)}
              aria-pressed={isActive}
              className={`relative flex h-9 flex-1 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-full px-3 text-center text-[12px] font-medium tracking-[-0.01em] transition-[color,transform] duration-150 active:scale-[0.98] md:h-[28px] md:flex-none md:px-3.5 ${
                isActive
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="rt-platform-pill"
                  transition={{ type: 'spring', stiffness: 480, damping: 36, mass: 0.7 }}
                  className="lg-active-lens absolute inset-0 rounded-full"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Samples, Command Palette, Theme Toggle, Share */}
      <div className="order-2 flex min-w-0 shrink-0 items-center gap-1.5 md:order-3">
        {/* Opt-in Samples trigger (portal menu rendered into document.body) */}
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setSamplesOpen((prev) => !prev)}
          aria-expanded={samplesOpen}
          aria-haspopup="dialog"
          data-active={samplesOpen ? 'true' : 'false'}
          title="Load sample config"
          className="rt-btn-secondary inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[12.5px] font-medium md:h-[34px] md:px-3 md:text-[12px]"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--status-warn)]" />
          <span>Samples</span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
              samplesOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Cmd+K Command Palette trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Open command palette"
          aria-label="Open command palette"
          className="rt-btn-secondary hidden h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] sm:inline-flex md:h-[34px] md:px-2.5"
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <kbd className="hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--text-muted)] lg:inline">
            {isMac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </button>

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="rt-btn-secondary inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full md:h-[34px] md:w-[34px]"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 md:h-3.5 md:w-3.5" /> : <Moon className="h-4 w-4 md:h-3.5 md:w-3.5" />}
        </button>

        {/* Share button */}
        <button
          type="button"
          onClick={handleShareClick}
          title="Copy shareable URL"
          aria-label={copied ? 'Shareable link copied' : 'Copy shareable URL'}
          className={`inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-[12.5px] font-medium transition-all duration-150 active:scale-[0.98] sm:w-auto sm:px-3.5 md:h-[34px] md:text-[12px] ${
            copied
              ? 'border border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
              : 'rt-btn-primary'
          }`}
        >
          {copied ? (
            <>
              <Check className="h-4 w-4 shrink-0 md:h-3.5 md:w-3.5" />
              <span className="hidden sm:inline">Copied</span>
            </>
          ) : (
            <>
              <Share2 className="h-4 w-4 shrink-0 md:h-3.5 md:w-3.5" />
              <span className="hidden sm:inline">Share</span>
            </>
          )}
        </button>
      </div>

      {samplesPortal}
    </header>
  );
}
