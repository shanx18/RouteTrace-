import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowLeftRight,
  Check,
  GitBranch,
  Layers,
  ListTree,
  ShieldAlert,
} from 'lucide-react';
import { parseConfig } from './engine/parsers';
import { traceUrl } from './engine/matcher';
import { analyzeConfig } from './engine/analyzer';
import type { Platform } from './engine/types';
import { DEFAULT_SAMPLE, SAMPLE_CONFIGS, type SampleConfig } from './data/samples';
import { TopBar } from './components/TopBar';
import { UrlTesterBar } from './components/UrlTesterBar';
import { CommandPalette, type ActiveTab } from './components/CommandPalette';
import { ConfigEditor } from './components/ConfigEditor';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { TranslatorView } from './components/TranslatorView';
import { TraceWaterfall } from './components/TraceWaterfall';
import { HopGraph } from './components/HopGraph';
import { LiquidBackdrop } from './components/LiquidBackdrop';
import {
  decodeShareState,
  encodeShareState,
  type SharedState,
} from './utils/share';

const WORKSPACE_STORAGE_KEY = 'routetrace-workspace-v1';

function isValidPlatform(val: unknown): val is Platform {
  return val === 'netlify' || val === 'vercel' || val === 'nextjs' || val === 'nginx';
}

function loadSavedWorkspace(): SharedState | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SharedState>;
    if (
      parsed &&
      isValidPlatform(parsed.platform) &&
      typeof parsed.config === 'string' &&
      typeof parsed.url === 'string'
    ) {
      return { platform: parsed.platform, config: parsed.config, url: parsed.url };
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
  return 'dark';
}

const VALID_PLATFORMS: Platform[] = ['netlify', 'vercel', 'nextjs', 'nginx'];

export function App() {
  const initialShared = useMemo(() => decodeShareState(window.location.hash), []);
  const initialSaved = useMemo(() => (initialShared ? null : loadSavedWorkspace()), [initialShared]);
  const initialState = initialShared ?? initialSaved;

  const [platform, setPlatform] = useState<Platform>(
    initialState?.platform ?? DEFAULT_SAMPLE.platform,
  );
  const [config, setConfig] = useState<string>(
    initialState?.config ?? DEFAULT_SAMPLE.content,
  );
  const [testUrl, setTestUrl] = useState<string>(
    initialState?.url ?? DEFAULT_SAMPLE.testUrl,
  );
  const [activeSampleId, setActiveSampleId] = useState<string | null>(() => {
    if (!initialState) return DEFAULT_SAMPLE.id;
    const matched = SAMPLE_CONFIGS.find(
      (s) => s.platform === initialState.platform && s.content === initialState.config,
    );
    return matched?.id ?? null;
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('trace');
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

  // Resizable split pane (percentage width of left editor pane: ~40% desktop default)
  const [leftWidth, setLeftWidth] = useState(40);
  const isResizingRef = useRef(false);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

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
      const decoded = decodeShareState(window.location.hash);
      if (!decoded) return;
      setPlatform(decoded.platform);
      setConfig(decoded.config);
      setTestUrl(decoded.url);
      const matched = SAMPLE_CONFIGS.find(
        (s) => s.platform === decoded.platform && s.content === decoded.config,
      );
      setActiveSampleId(matched?.id ?? null);
      setHighlightLine(null);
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

  // Auto-save active workspace (platform, config, testUrl) to localStorage
  useEffect(() => {
    try {
      const payload: SharedState = { platform, config, url: testUrl };
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [platform, config, testUrl]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Pane drag resizing
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isResizingRef.current || !workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftWidth(Math.min(62, Math.max(26, pct)));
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

  // Pure TypeScript engine pipeline (100% live in browser)
  const parseResult = useMemo(() => parseConfig(platform, config), [platform, config]);
  const diagnostics = useMemo(() => analyzeConfig(parseResult), [parseResult]);
  const trace = useMemo(
    () => traceUrl(testUrl, parseResult.rules),
    [testUrl, parseResult.rules],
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
      setPlatform(sample.platform);
      setConfig(sample.content);
      setTestUrl(sample.testUrl);
      setActiveSampleId(sample.id);
      setHighlightLine(null);
      showToast(`Loaded "${sample.label}"`);
    },
    [showToast],
  );

  const handlePlatformChange = useCallback(
    (nextPlatform: Platform) => {
      if (!VALID_PLATFORMS.includes(nextPlatform)) return;
      if (nextPlatform === platform) return;
      const matchingSample = SAMPLE_CONFIGS.find((s) => s.platform === nextPlatform);
      setPlatform(nextPlatform);
      if (matchingSample) {
        setConfig(matchingSample.content);
        setTestUrl(matchingSample.testUrl);
        setActiveSampleId(matchingSample.id);
      } else {
        setActiveSampleId(null);
      }
      setHighlightLine(null);
    },
    [platform],
  );

  const handleConfigChange = useCallback((next: string) => {
    setConfig(next);
    setActiveSampleId(null);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleShare = useCallback(async () => {
    const encoded = encodeShareState({ platform, config, url: testUrl });
    const shareUrl = `${window.location.origin}${window.location.pathname}#share=${encoded}`;
    window.history.replaceState(null, '', `#share=${encoded}`);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Shareable link copied to clipboard');
    } catch {
      showToast('Share link updated in address bar');
    }
  }, [platform, config, testUrl, showToast]);

  const activeQuickUrls = useMemo(() => {
    const matched =
      SAMPLE_CONFIGS.find((s) => s.id === activeSampleId) ??
      SAMPLE_CONFIGS.find((s) => s.platform === platform);
    return matched?.quickUrls ?? [];
  }, [activeSampleId, platform]);

  const handleSubmitUrl = useCallback(
    (submittedUrl: string) => {
      setTestUrl(submittedUrl);
      setActiveTab('trace');
      setMobilePane('inspector');
    },
    [],
  );

  const handleResetSample = useCallback(() => {
    const current =
      SAMPLE_CONFIGS.find((s) => s.id === activeSampleId) ??
      SAMPLE_CONFIGS.find((s) => s.platform === platform) ??
      DEFAULT_SAMPLE;
    handleSelectSample(current);
  }, [activeSampleId, platform, handleSelectSample]);

  return (
    <div className="relative flex h-dvh w-full max-w-full flex-col overflow-hidden bg-white text-[var(--rt-text,#09090B)] transition-colors duration-200 dark:bg-black dark:text-[var(--rt-text,#FFFFFF)]">
      {/* GPU-friendly Three.js refractive ambient light field */}
      <LiquidBackdrop theme={theme} />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden overflow-x-hidden">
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
      />

      {/* Narrow-viewport (<900px) Editor / Inspector tab toggle */}
      <div className="lg-surface flex shrink-0 items-center gap-1 border-b border-[#e4e4e7] px-3 py-1.5 min-[900px]:hidden dark:border-[#1f1f23]">
        <button
          type="button"
          onClick={() => setMobilePane('editor')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
            mobilePane === 'editor'
              ? 'lg-active-lens text-zinc-950 dark:text-white'
              : 'border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          <span>Editor</span>
          {errorCount > 0 && (
            <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-rose-600 dark:text-rose-400">
              {errorCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('inspector')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
            mobilePane === 'inspector'
              ? 'lg-active-lens text-zinc-950 dark:text-white'
              : 'border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          <span>Inspector</span>
          <span className="rounded-full bg-zinc-500/15 px-1.5 py-0.5 font-mono text-[10px] leading-none text-zinc-600 dark:text-zinc-400">
            {trace.hops.length}
          </span>
        </button>
      </div>

      {/* Main Split-Pane IDE Workbench (side-by-side >= 900px, tabbed < 900px) */}
      <div
        ref={workspaceRef}
        className="flex min-h-0 min-w-0 flex-1 overflow-hidden min-[900px]:flex-row"
      >
        {/* Left Pane: Config Editor (40% desktop default) */}
        <section
          className={`${
            mobilePane === 'editor' ? 'flex w-full' : 'hidden'
          } min-h-0 min-w-0 flex-col overflow-hidden bg-white min-[900px]:flex min-[900px]:border-r min-[900px]:border-[#e4e4e7] dark:bg-black dark:min-[900px]:border-[#1f1f23]`}
          data-left-pane
        >
          <style>{`
            @media (min-width: 900px) {
              [data-left-pane] {
                width: ${leftWidth}%;
                min-width: 340px;
                flex-shrink: 0;
              }
            }
          `}</style>
          <ConfigEditor
            platform={platform}
            value={config}
            onChange={handleConfigChange}
            diagnostics={diagnostics}
            loopLines={trace.loopLines}
            highlightLine={highlightLine}
            highlightNonce={highlightNonce}
            theme={theme}
            onFormatOrReset={handleResetSample}
            ruleCount={parseResult.rules.length}
          />
        </section>

        {/* Subtle Draggable Hairline Divider (Desktop >= 900px) */}
        <div
          onPointerDown={startResize}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize editor pane"
          title="Drag to resize panes"
          className="group relative hidden w-1 shrink-0 cursor-col-resize items-center justify-center bg-transparent transition-colors hover:bg-indigo-400/35 min-[900px]:flex"
        >
          <div className="h-10 w-[2px] rounded-full bg-white/20 transition-colors group-hover:bg-indigo-300" />
        </div>

        {/* Right Pane: Sticky URL Bar + Tabbed Analysis Workbench (~55% desktop) */}
        <main
          className={`${
            mobilePane === 'inspector' ? 'flex w-full' : 'hidden'
          } min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent min-[900px]:flex`}
        >
          {/* Sticky Liquid Glass Test URL Bar */}
          <div className="lg-surface shrink-0 border-b border-[#e4e4e7] px-3 py-2.5 sm:px-4 sm:py-3 dark:border-[#1f1f23]">
            <UrlTesterBar
              url={testUrl}
              onUrlChange={setTestUrl}
              onSubmitUrl={handleSubmitUrl}
              trace={trace}
              quickUrls={activeQuickUrls}
              onResetUrl={() => {
                const sample = SAMPLE_CONFIGS.find((s) => s.platform === platform);
                setTestUrl(sample?.testUrl ?? 'https://myapp.com/');
              }}
            />
          </div>

          {/* Segmented Liquid Glass Tab Bar */}
          <div className="lg-surface flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#e4e4e7] px-3 py-2 sm:px-4 dark:border-[#1f1f23]">
            <div className="lg-pill flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(
                [
                  { id: 'trace' as const, label: 'Trace & Hops', icon: Activity },
                  { id: 'diagnostics' as const, label: 'Diagnostics', icon: ShieldAlert },
                  { id: 'translator' as const, label: 'Translator', icon: ArrowLeftRight },
                ]
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'text-zinc-950 dark:text-zinc-50'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="activeWorkbenchTab"
                        transition={{ type: 'spring', stiffness: 440, damping: 30, mass: 0.8 }}
                        className="lg-active-lens absolute inset-0 rounded-lg"
                      />
                    )}
                    <Icon className={`relative z-10 h-3.5 w-3.5 ${isActive ? 'text-indigo-600 dark:text-indigo-300' : ''}`} />
                    <span className="relative z-10">{tab.label}</span>
                    {tab.id === 'diagnostics' && diagnostics.length > 0 && (
                      <span
                        className={`relative z-10 ml-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${
                          errorCount > 0
                            ? 'bg-rose-500/18 text-rose-600 dark:text-rose-300'
                            : 'bg-amber-500/18 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {diagnostics.length}
                      </span>
                    )}
                    {tab.id === 'trace' && (
                      <span className="relative z-10 ml-0.5 rounded-full bg-zinc-500/15 px-1.5 py-0.5 font-mono text-[10px] leading-none text-zinc-600 dark:text-zinc-300">
                        {trace.hops.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeTab === 'trace' && (
              <div className="lg-pill flex items-center gap-0.5 rounded-lg border p-0.5">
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
                      className={`${mode.id === 'both' ? 'hidden md:flex' : 'flex'} cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-all ${
                        active
                          ? 'lg-active-lens text-zinc-900 dark:text-white'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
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
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-white p-3 sm:p-4 dark:bg-black">
            <AnimatePresence mode="wait">
              {activeTab === 'trace' && (
                <motion.div
                  key="trace"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }}
                  className="flex h-full min-h-[380px] flex-col gap-4"
                >
                  {(traceLayout === 'both' || traceLayout === 'graph') && (
                    <div
                      className={
                        traceLayout === 'graph'
                          ? 'lg-panel min-h-[360px] flex-1 overflow-hidden rounded-2xl border sm:min-h-[420px]'
                          : 'lg-panel h-[320px] shrink-0 overflow-hidden rounded-2xl border'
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
                </motion.div>
              )}

              {activeTab === 'diagnostics' && (
                <motion.div
                  key="diagnostics"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }}
                >
                  <DiagnosticsPanel
                    diagnostics={diagnostics}
                    onJumpToLine={handleJumpToLine}
                    ruleCount={parseResult.rules.length}
                  />
                </motion.div>
              )}

              {activeTab === 'translator' && (
                <motion.div
                  key="translator"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }}
                >
                  <TranslatorView
                    sourcePlatform={platform}
                    sourceConfig={config}
                    rules={parseResult.rules}
                    theme={theme}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>
      </div>
      </div>

      {/* Cmd+K Command Palette */}
      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        samples={SAMPLE_CONFIGS}
        onSelectSample={handleSelectSample}
        onSelectPlatform={handlePlatformChange}
        onSelectTab={setActiveTab}
        onToggleTheme={handleToggleTheme}
        onShare={handleShare}
        onJumpToLine={handleJumpToLine}
        diagnostics={diagnostics}
      />

      {/* Subtle Liquid Glass Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 30 }}
            className="lg-modal pointer-events-none fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100"
          >
            <Check className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
