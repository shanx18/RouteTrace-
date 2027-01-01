import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowLeftRight,
  Check,
  Code2,
  FileCheck2,
  GitBranch,
  Globe,
  Layers,
  ListChecks,
  ListTree,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { parseConfig } from './engine/parsers';
import { traceUrl } from './engine/matcher';
import { analyzeConfig } from './engine/analyzer';
import { suggestFixes } from './engine/fixes';
import { buildSafetyReport } from './engine/report';
import type { Platform } from './engine/types';
import { DEFAULT_SAMPLE, SAMPLE_CONFIGS, type SampleConfig } from './data/samples';
import { TopBar } from './components/TopBar';
import { IntroPage } from './components/IntroPage';
import { UrlTesterBar } from './components/UrlTesterBar';
import { CommandPalette, type ActiveTab } from './components/CommandPalette';
import { ConfigEditor } from './components/ConfigEditor';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { TranslatorView } from './components/TranslatorView';
import { BatchQAPanel } from './components/BatchQAPanel';
import { SafetyReportPanel } from './components/SafetyReportPanel';
import { LiveProbePanel } from './components/LiveProbePanel';
import { TraceWaterfall } from './components/TraceWaterfall';
import { HopGraph } from './components/HopGraph';
import {
  decodeShareState,
  encodeShareState,
  hasShareHash,
  type SharedState,
} from './utils/share';

const WORKSPACE_STORAGE_KEY = 'routetrace-workspace-v2';

function isValidPlatform(val: unknown): val is Platform {
  return val === 'netlify' || val === 'vercel' || val === 'nextjs' || val === 'nginx';
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function loadSavedWorkspace(): SharedState | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!hasOwn(parsed, 'platform') || !hasOwn(parsed, 'config') || !hasOwn(parsed, 'url')) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const platform = record.platform;
    const config = record.config;
    const url = record.url;
    if (isValidPlatform(platform) && typeof config === 'string' && typeof url === 'string') {
      if (!config.trim() && !url.trim()) return null;
      return { platform, config, url };
    }
    return null;
  } catch {
    return null;
  }
}

function getInitialTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem('routetrace-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

const VALID_PLATFORMS: Platform[] = ['netlify', 'vercel', 'nextjs', 'nginx'];

function pickDefaultTranslatorTarget(source: Platform): Platform {
  if (source === 'netlify') return 'vercel';
  return 'netlify';
}

export function App() {
  const initialHasShareHash = useMemo(() => hasShareHash(window.location.hash), []);
  const initialShared = useMemo(
    () => (initialHasShareHash ? decodeShareState(window.location.hash) : null),
    [initialHasShareHash],
  );
  const initialSaved = useMemo(
    () => (initialHasShareHash ? null : loadSavedWorkspace()),
    [initialHasShareHash],
  );
  const initialState = initialShared ?? initialSaved;
  const initialPlatform: Platform = initialState?.platform ?? 'netlify';

  const [view, setView] = useState<'intro' | 'workbench'>(() =>
    initialHasShareHash ? 'workbench' : 'intro',
  );
  const [platform, setPlatform] = useState<Platform>(initialPlatform);
  const [config, setConfig] = useState<string>(initialState?.config ?? '');
  const [testUrl, setTestUrl] = useState<string>(initialState?.url ?? '');
  const [activeSampleId, setActiveSampleId] = useState<string | null>(() => {
    if (!initialState || !initialState.config) return null;
    const matched = SAMPLE_CONFIGS.find(
      (s) => s.platform === initialState.platform && s.content === initialState.config,
    );
    return matched?.id ?? null;
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialShared?.tab ?? 'trace');
  const [translatorTarget, setTranslatorTarget] = useState<Platform>(() =>
    initialShared?.translatorTarget && initialShared.translatorTarget !== initialPlatform
      ? initialShared.translatorTarget
      : pickDefaultTranslatorTarget(initialPlatform),
  );
  const [traceLayout, setTraceLayout] = useState<'both' | 'graph' | 'waterfall'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'graph' : 'both',
  );
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [highlightNonce, setHighlightNonce] = useState(0);
  const [mobilePane, setMobilePane] = useState<'editor' | 'inspector'>('inspector');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const warnedMalformedHashRef = useRef(false);

  // Resizable split pane (percentage width of left editor pane: 40% desktop default)
  const [leftWidth, setLeftWidth] = useState(40);
  const isResizingRef = useRef(false);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const clearStaleShareHash = useCallback(() => {
    if (hasShareHash(window.location.hash)) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  // Warn once if initial URL contained a malformed #share= / #rt= hash
  useEffect(() => {
    if (initialHasShareHash && !initialShared && !warnedMalformedHashRef.current) {
      warnedMalformedHashRef.current = true;
      showToast('Invalid or corrupted share link');
    }
  }, [initialHasShareHash, initialShared, showToast]);

  // Apply theme class to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('routetrace-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  // Restore #share= / #rt= state when the hash changes in-place
  useEffect(() => {
    const onHashChange = () => {
      if (!hasShareHash(window.location.hash)) return;
      setView('workbench');
      const decoded = decodeShareState(window.location.hash);
      if (!decoded) {
        showToast('Invalid or corrupted share link');
        return;
      }
      setPlatform(decoded.platform);
      setConfig(decoded.config);
      setTestUrl(decoded.url);
      const matched = SAMPLE_CONFIGS.find(
        (s) => s.platform === decoded.platform && s.content === decoded.config,
      );
      setActiveSampleId(matched?.id ?? null);
      setHighlightLine(null);
      setActiveTab(decoded.tab ?? 'trace');
      setTranslatorTarget(
        decoded.translatorTarget && decoded.translatorTarget !== decoded.platform
          ? decoded.translatorTarget
          : pickDefaultTranslatorTarget(decoded.platform),
      );
      showToast('Restored shared configuration');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [showToast]);

  // Keep mobile viewports (<768px) out of cramped Split mode
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const syncLayout = () => {
      if (mq.matches) {
        setTraceLayout((prev) => (prev === 'both' ? 'graph' : prev));
      }
    };
    syncLayout();
    mq.addEventListener('change', syncLayout);
    return () => mq.removeEventListener('change', syncLayout);
  }, []);

  // Auto-save active workspace (platform, config, testUrl) only when user has entered content
  useEffect(() => {
    try {
      if (!config.trim() && !testUrl.trim()) {
        localStorage.removeItem(WORKSPACE_STORAGE_KEY);
        return;
      }
      const payload: SharedState = { platform, config, url: testUrl };
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [platform, config, testUrl]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette (workbench view only)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (view !== 'workbench') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view]);

  // Pane drag resizing
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isResizingRef.current || !workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftWidth(Math.min(60, Math.max(28, pct)));
    };
    const handlePointerUp = () => {
      isResizingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const startResize = () => {
    isResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const hasConfig = config.trim().length > 0;
  const hasUrl = testUrl.trim().length > 0;

  // Pure TypeScript engine pipeline (100% live in browser)
  const parseResult = useMemo(() => parseConfig(platform, config), [platform, config]);
  const diagnostics = useMemo(
    () => (hasConfig ? analyzeConfig(parseResult) : []),
    [hasConfig, parseResult],
  );
  const trace = useMemo(
    () => traceUrl(hasUrl ? testUrl : '/', parseResult.rules),
    [hasUrl, testUrl, parseResult.rules],
  );
  const suggestedFixes = useMemo(
    () => (hasConfig ? suggestFixes(platform, config, parseResult, diagnostics, hasUrl ? testUrl : undefined) : []),
    [hasConfig, platform, config, parseResult, diagnostics, hasUrl, testUrl],
  );
  const safetyReport = useMemo(
    () => buildSafetyReport(platform, parseResult, diagnostics),
    [platform, parseResult, diagnostics],
  );

  const handleCopyReportShareLink = useCallback(async () => {
    const encoded = encodeShareState({
      platform,
      config,
      url: testUrl,
      tab: 'report',
      translatorTarget,
    });
    const shareUrl = `${window.location.origin}${window.location.pathname}#share=${encoded}`;
    window.history.replaceState(null, '', `#share=${encoded}`);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Report share link copied');
    } catch {
      showToast('Report share link updated');
    }
  }, [platform, config, testUrl, translatorTarget, showToast]);

  const handleApplyFix = useCallback(
    (nextConfig: string, title: string) => {
      clearStaleShareHash();
      setConfig(nextConfig);
      setActiveSampleId(null);
      showToast(`Applied fix: ${title}`);
    },
    [clearStaleShareHash, showToast],
  );

  const errorCount = useMemo(
    () => diagnostics.filter((d) => d.severity === 'error').length,
    [diagnostics],
  );
  const warningCount = useMemo(
    () => diagnostics.filter((d) => d.severity === 'warning').length,
    [diagnostics],
  );

  const handleJumpToLine = useCallback((line: number) => {
    setHighlightLine(line);
    setHighlightNonce((n) => n + 1);
    setMobilePane('editor');
  }, []);

  const handleSelectSample = useCallback(
    (sample: SampleConfig) => {
      clearStaleShareHash();
      setPlatform(sample.platform);
      setConfig(sample.content);
      setTestUrl(sample.testUrl);
      setActiveSampleId(sample.id);
      setHighlightLine(null);
      setTranslatorTarget(pickDefaultTranslatorTarget(sample.platform));
      showToast(`Loaded "${sample.label}"`);
    },
    [clearStaleShareHash, showToast],
  );

  const handlePlatformChange = useCallback(
    (nextPlatform: Platform) => {
      if (!VALID_PLATFORMS.includes(nextPlatform)) return;
      if (nextPlatform === platform) return;
      clearStaleShareHash();
      setPlatform(nextPlatform);
      setActiveSampleId(null);
      setHighlightLine(null);
      if (translatorTarget === nextPlatform) {
        setTranslatorTarget(pickDefaultTranslatorTarget(nextPlatform));
      }
    },
    [clearStaleShareHash, platform, translatorTarget],
  );

  const handleConfigChange = useCallback(
    (next: string) => {
      clearStaleShareHash();
      setConfig(next);
      setActiveSampleId(null);
    },
    [clearStaleShareHash],
  );

  const handleTestUrlChange = useCallback(
    (next: string) => {
      clearStaleShareHash();
      setTestUrl(next);
    },
    [clearStaleShareHash],
  );

  const handleTabChange = useCallback(
    (nextTab: ActiveTab) => {
      clearStaleShareHash();
      setActiveTab(nextTab);
    },
    [clearStaleShareHash],
  );

  const handleTranslatorTargetChange = useCallback(
    (nextTarget: Platform) => {
      clearStaleShareHash();
      setTranslatorTarget(nextTarget);
    },
    [clearStaleShareHash],
  );

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleShare = useCallback(async () => {
    const encoded = encodeShareState({
      platform,
      config,
      url: testUrl,
      tab: activeTab,
      translatorTarget,
    });
    const shareUrl = `${window.location.origin}${window.location.pathname}#share=${encoded}`;
    window.history.replaceState(null, '', `#share=${encoded}`);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Shareable link copied');
    } catch {
      showToast('Share link updated');
    }
  }, [platform, config, testUrl, activeTab, translatorTarget, showToast]);

  // Quick-test URL chips are strictly opt-in (shown only when a sample is explicitly active)
  const activeQuickUrls = useMemo(() => {
    if (!activeSampleId) return [];
    return SAMPLE_CONFIGS.find((s) => s.id === activeSampleId)?.quickUrls ?? [];
  }, [activeSampleId]);

  const handleSubmitUrl = useCallback(
    (submittedUrl: string) => {
      clearStaleShareHash();
      setTestUrl(submittedUrl);
      setActiveTab('trace');
      setMobilePane('inspector');
    },
    [clearStaleShareHash],
  );

  const handleReset = useCallback(() => {
    clearStaleShareHash();
    if (activeSampleId) {
      const current = SAMPLE_CONFIGS.find((s) => s.id === activeSampleId);
      if (current) {
        handleSelectSample(current);
        return;
      }
    }
    setConfig('');
    setTestUrl('');
    setActiveSampleId(null);
    setHighlightLine(null);
    showToast('Cleared editor and URL');
  }, [activeSampleId, clearStaleShareHash, handleSelectSample, showToast]);

  const handleLoadDefaultSample = useCallback(() => {
    const sample = SAMPLE_CONFIGS.find((s) => s.platform === platform) ?? DEFAULT_SAMPLE;
    handleSelectSample(sample);
  }, [platform, handleSelectSample]);

  const handleOpenWorkbench = useCallback(() => {
    setView('workbench');
  }, []);

  const handleTrySample = useCallback(() => {
    handleSelectSample(DEFAULT_SAMPLE);
    setActiveTab('trace');
    setMobilePane('inspector');
    setView('workbench');
  }, [handleSelectSample]);

  const handleLogoClick = useCallback(() => {
    setPaletteOpen(false);
    setView('intro');
  }, []);

  const toastOverlay = (
    <AnimatePresence>
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.98 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="lg-modal pointer-events-none fixed bottom-5 left-1/2 z-[120] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-[12px] font-medium text-[var(--text-primary)]"
        >
          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]" />
          <span className="truncate">{toast}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (view === 'intro') {
    return (
      <div className="h-dvh w-full max-w-full overflow-hidden bg-[#FFFFFF] text-[var(--text-primary)] dark:bg-[#000000]">
        <IntroPage
          onOpenWorkbench={handleOpenWorkbench}
          onTrySample={handleTrySample}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
        {toastOverlay}
      </div>
    );
  }

  return (
    <div className="rt-print-shell flex h-dvh w-full max-w-full flex-col overflow-hidden overflow-x-hidden bg-[#FFFFFF] text-[var(--text-primary)] dark:bg-[#000000]">
      <TopBar
        platform={platform}
        onPlatformChange={handlePlatformChange}
        samples={SAMPLE_CONFIGS}
        activeSampleId={activeSampleId}
        onSelectSample={handleSelectSample}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onShare={handleShare}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        errorCount={errorCount}
        warningCount={warningCount}
        ruleCount={parseResult.rules.length}
        onLogoClick={handleLogoClick}
      />

      {/* Mobile (<768px) Full-Width Editor | Inspector Segmented Toggle */}
      <div className="rt-print-hide shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 md:hidden">
        <div className="grid grid-cols-2 gap-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
          <button
            type="button"
            onClick={() => setMobilePane('editor')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[12px] font-medium transition-colors ${
              mobilePane === 'editor'
                ? 'lg-active-lens text-[var(--text-primary)]'
                : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>Editor</span>
            {errorCount > 0 && (
              <span className="rounded-full bg-[var(--status-err-bg)] px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-[var(--status-err)]">
                {errorCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('inspector')}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[12px] font-medium transition-colors ${
              mobilePane === 'inspector'
                ? 'lg-active-lens text-[var(--text-primary)]'
                : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>Inspector</span>
            {hasUrl && (
              <span className="rounded-full bg-[var(--brand-primary-tint)] px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-[var(--text-secondary)]">
                {trace.hops.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Main Split-Pane Workspace (CSS Grid >= 768px, tabbed < 768px) */}
      <div
        ref={workspaceRef}
        data-workspace
        className="flex min-h-0 min-w-0 flex-1 overflow-hidden md:grid md:h-[calc(100dvh-56px)]"
      >
        <style>{`
          @media (min-width: 768px) {
            [data-workspace] {
              grid-template-columns: minmax(320px, ${leftWidth}%) 1px minmax(0, 1fr);
            }
          }
        `}</style>

        {/* Left Pane: Config Editor */}
        <section
          className={`${
            mobilePane === 'editor' ? 'flex w-full' : 'hidden'
          } min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--bg-canvas)] md:flex md:w-auto`}
        >
          <ConfigEditor
            platform={platform}
            value={config}
            onChange={handleConfigChange}
            diagnostics={diagnostics}
            loopLines={hasUrl ? trace.loopLines : []}
            highlightLine={highlightLine}
            highlightNonce={highlightNonce}
            theme={theme}
            onFormatOrReset={hasConfig || hasUrl ? handleReset : undefined}
            resetLabel={activeSampleId ? 'Reset' : 'Clear'}
            ruleCount={parseResult.rules.length}
          />
        </section>

        {/* Hairline Draggable Divider (Desktop >= 768px) */}
        <div
          onPointerDown={startResize}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize editor pane"
          title="Drag to resize panes"
          className="group relative hidden w-px shrink-0 cursor-col-resize bg-[var(--border-hairline)] transition-colors hover:bg-[var(--border-strong)] md:block"
        >
          <span className="absolute inset-y-0 -left-1 -right-1" />
        </div>

        {/* Right Pane: Inspector (ALWAYS VISIBLE on desktop >= 768px) */}
        <main
          className={`${
            mobilePane === 'inspector' ? 'flex w-full' : 'hidden'
          } min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)] md:flex md:w-auto`}
        >
          {/* Top Test URL Bar */}
          <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 sm:px-4 sm:py-3">
            <UrlTesterBar
              url={testUrl}
              onUrlChange={handleTestUrlChange}
              onSubmitUrl={handleSubmitUrl}
              trace={trace}
              hasUrl={hasUrl}
              quickUrls={activeQuickUrls}
              onResetUrl={hasUrl ? () => handleTestUrlChange('') : undefined}
            />
          </div>

          {/* Tab Strip */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 sm:px-4">
            <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(
                [
                  { id: 'trace' as const, label: 'Trace & Hops', icon: Activity },
                  { id: 'diagnostics' as const, label: 'Diagnostics', icon: ShieldAlert },
                  { id: 'translator' as const, label: 'Translator', icon: ArrowLeftRight },
                  { id: 'batch' as const, label: 'Batch QA', icon: ListChecks },
                  { id: 'report' as const, label: 'Report', icon: FileCheck2 },
                  { id: 'live' as const, label: 'Live Check', icon: Globe },
                ]
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleTabChange(tab.id)}
                    className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="activeWorkbenchTab"
                        transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.7 }}
                        className="lg-active-lens absolute inset-0 rounded-[7px]"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                    <span className="relative z-10">{tab.label}</span>
                    {tab.id === 'diagnostics' && diagnostics.length > 0 && (
                      <span
                        className={`relative z-10 ml-0.5 rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${
                          errorCount > 0
                            ? 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]'
                            : 'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
                        }`}
                      >
                        {diagnostics.length}
                      </span>
                    )}
                    {tab.id === 'trace' && hasUrl && (
                      <span className="relative z-10 ml-0.5 rounded-full bg-[var(--brand-primary-tint)] px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-[var(--text-secondary)]">
                        {trace.hops.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeTab === 'trace' && hasUrl && (
              <div className="flex items-center gap-0.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5">
                {(
                  [
                    { id: 'both' as const, label: 'Split', icon: Layers },
                    { id: 'graph' as const, label: 'Graph', icon: GitBranch },
                    { id: 'waterfall' as const, label: 'Waterfall', icon: ListTree },
                  ]
                ).map((mode) => {
                  const Icon = mode.icon;
                  const active = traceLayout === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setTraceLayout(mode.id)}
                      className={`${mode.id === 'both' ? 'hidden md:flex' : 'flex'} cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'lg-active-lens text-[var(--text-primary)]'
                          : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      <span className="hidden sm:inline">{mode.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Tab Body */}
          <div className="rt-print-tab-body min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-[var(--bg-canvas)] p-3 sm:p-5">
            <AnimatePresence mode="wait">
              {activeTab === 'trace' && (
                <motion.div
                  key="trace"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="flex h-full min-h-[320px] flex-col gap-4"
                >
                  {!hasUrl ? (
                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-6 py-12 text-center">
                      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                        {hasConfig ? (
                          <Search className="h-5 w-5" />
                        ) : (
                          <Activity className="h-5 w-5" />
                        )}
                      </div>
                      <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                        {hasConfig
                          ? 'Enter a URL to trace'
                          : 'Paste routing rules to start debugging'}
                      </h2>
                      <p className="mt-1.5 max-w-md text-[13px] leading-[1.5] text-[var(--text-secondary)]">
                        {hasConfig
                          ? 'Type any path or full URL in the GET bar above to simulate redirect hops, rewrites, loops, and parameter captures against your rules.'
                          : 'Add Netlify/Cloudflare _redirects, vercel.json, next.config.ts, or nginx.conf rules in the editor, then enter a test URL above — or load a sample preset to explore.'}
                      </p>
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                        {!hasConfig && (
                          <button
                            type="button"
                            onClick={() => setMobilePane('editor')}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] md:hidden"
                          >
                            <Code2 className="h-3.5 w-3.5" />
                            Open Editor
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleLoadDefaultSample}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[var(--status-warn)]" />
                          Load Sample
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {(traceLayout === 'both' || traceLayout === 'graph') && (
                        <div
                          className={
                            traceLayout === 'graph'
                              ? 'min-h-[360px] flex-1 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] sm:min-h-[420px]'
                              : 'h-[310px] shrink-0 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]'
                          }
                        >
                          <HopGraph
                            trace={trace}
                            theme={theme}
                            onJumpToLine={handleJumpToLine}
                          />
                        </div>
                      )}

                      {(traceLayout === 'both' || traceLayout === 'waterfall') && (
                        <div className="min-h-0 flex-1">
                          <TraceWaterfall
                            trace={trace}
                            onJumpToLine={handleJumpToLine}
                          />
                        </div>
                      )}
                    </>
                  )}
                </motion.div>
              )}

              {activeTab === 'diagnostics' && (
                <motion.div
                  key="diagnostics"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full"
                >
                  <DiagnosticsPanel
                    diagnostics={diagnostics}
                    onJumpToLine={handleJumpToLine}
                    ruleCount={parseResult.rules.length}
                    hasConfig={hasConfig}
                    onLoadSample={handleLoadDefaultSample}
                    fixes={suggestedFixes}
                    onApplyConfig={handleApplyFix}
                  />
                </motion.div>
              )}

              {activeTab === 'translator' && (
                <motion.div
                  key="translator"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full"
                >
                  <TranslatorView
                    sourcePlatform={platform}
                    sourceConfig={config}
                    rules={parseResult.rules}
                    theme={theme}
                    targetPlatform={translatorTarget}
                    onTargetPlatformChange={handleTranslatorTargetChange}
                  />
                </motion.div>
              )}

              {activeTab === 'batch' && (
                <motion.div
                  key="batch"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full"
                >
                  <BatchQAPanel
                    rules={parseResult.rules}
                    onJumpToLine={handleJumpToLine}
                  />
                </motion.div>
              )}

              {activeTab === 'report' && (
                <motion.div
                  key="report"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full"
                >
                  <SafetyReportPanel
                    report={safetyReport}
                    onJumpToLine={handleJumpToLine}
                    onCopyShareLink={handleCopyReportShareLink}
                  />
                </motion.div>
              )}

              {activeTab === 'live' && (
                <motion.div
                  key="live"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full"
                >
                  <LiveProbePanel
                    rules={parseResult.rules}
                    initialUrl={hasUrl ? testUrl : ''}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Cmd+K Command Palette */}
      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        samples={SAMPLE_CONFIGS}
        onSelectSample={handleSelectSample}
        onSelectPlatform={handlePlatformChange}
        onSelectTab={handleTabChange}
        onToggleTheme={handleToggleTheme}
        onShare={handleShare}
        onJumpToLine={handleJumpToLine}
        diagnostics={diagnostics}
      />

      {/* Minimal Toast Notification */}
      {toastOverlay}
    </div>
  );
}

export default App;
