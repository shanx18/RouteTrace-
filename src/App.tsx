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

interface SharedState {
  platform: Platform;
  config: string;
  url: string;
}

const WORKSPACE_STORAGE_KEY = 'routetrace-workspace-v1';

function isValidPlatform(val: unknown): val is Platform {
  return val === 'netlify' || val === 'vercel' || val === 'nextjs' || val === 'nginx';
}

function encodeShareState(state: SharedState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeShareState(hash: string): SharedState | null {
  try {
    const match = hash.match(/#(?:share|rt)=([A-Za-z0-9\-_]+)/);
    if (!match) return null;
    let b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<SharedState>;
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
  const [traceLayout, setTraceLayout] = useState<'both' | 'graph' | 'waterfall'>('both');
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [highlightNonce, setHighlightNonce] = useState(0);
  const [mobilePane, setMobilePane] = useState<'editor' | 'inspector'>('editor');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Resizable split pane (percentage width of left editor pane: ~45% desktop default)
  const [leftWidth, setLeftWidth] = useState(45);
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

  const handleResetSample = useCallback(() => {
    const current =
      SAMPLE_CONFIGS.find((s) => s.id === activeSampleId) ??
      SAMPLE_CONFIGS.find((s) => s.platform === platform) ??
      DEFAULT_SAMPLE;
    handleSelectSample(current);
  }, [activeSampleId, platform, handleSelectSample]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--rt-bg,#09090B)] text-[var(--rt-text,#FAFAFA)] transition-colors duration-200">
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
      <div className="flex shrink-0 items-center gap-1 border-b border-[var(--rt-border,#27272A)] bg-[var(--rt-panel,#111113)] px-3 py-1.5 min-[900px]:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('editor')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
            mobilePane === 'editor'
              ? 'border-indigo-500/35 bg-indigo-500/12 text-zinc-950 dark:text-zinc-50'
              : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          <span>Editor</span>
          {errorCount > 0 && (
            <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-rose-500 dark:text-rose-400">
              {errorCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('inspector')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
            mobilePane === 'inspector'
              ? 'border-indigo-500/35 bg-indigo-500/12 text-zinc-950 dark:text-zinc-50'
              : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          <span>Inspector</span>
          <span className="rounded-full bg-zinc-500/15 px-1.5 py-0.5 font-mono text-[10px] leading-none text-zinc-500 dark:text-zinc-400">
            {trace.hops.length}
          </span>
        </button>
      </div>

      {/* Main Split-Pane IDE Workbench (side-by-side >= 900px, tabbed < 900px) */}
      <div
        ref={workspaceRef}
        className="flex min-h-0 min-w-0 flex-1 overflow-hidden min-[900px]:flex-row"
      >
        {/* Left Pane: Config Editor (~45% desktop) */}
        <section
          className={`${
            mobilePane === 'editor' ? 'flex w-full' : 'hidden'
          } min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--rt-panel,#111113)] min-[900px]:flex min-[900px]:border-r min-[900px]:border-[var(--rt-border,#27272A)]`}
          data-left-pane
        >
          <style>{`
            @media (min-width: 900px) {
              [data-left-pane] {
                width: ${leftWidth}%;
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
          className="group relative hidden w-1 shrink-0 cursor-col-resize items-center justify-center bg-transparent transition-colors hover:bg-indigo-500/40 min-[900px]:flex"
        >
          <div className="h-10 w-[2px] rounded-full bg-zinc-400/30 transition-colors group-hover:bg-indigo-400" />
        </div>

        {/* Right Pane: Sticky URL Bar + Tabbed Analysis Workbench (~55% desktop) */}
        <main
          className={`${
            mobilePane === 'inspector' ? 'flex w-full' : 'hidden'
          } min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--rt-bg,#09090B)] min-[900px]:flex`}
        >
          {/* Sticky Test URL Bar */}
          <div className="shrink-0 border-b border-[var(--rt-border,#27272A)] bg-[var(--rt-panel,#111113)]/90 px-4 py-3 backdrop-blur-sm">
            <UrlTesterBar
              url={testUrl}
              onUrlChange={setTestUrl}
              trace={trace}
              quickUrls={activeQuickUrls}
              onResetUrl={() => {
                const sample = SAMPLE_CONFIGS.find((s) => s.platform === platform);
                setTestUrl(sample?.testUrl ?? 'https://myapp.com/');
              }}
            />
          </div>

          {/* Segmented Tab Bar */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--rt-border,#27272A)] bg-[var(--rt-panel,#111113)] px-4 py-2">
            <div className="flex items-center gap-1 rounded-lg border border-[var(--rt-border,#27272A)] bg-[var(--rt-bg,#09090B)] p-1">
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
                    className={`relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'text-zinc-950 dark:text-zinc-50'
                        : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="activeWorkbenchTab"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-md border border-indigo-500/30 bg-indigo-500/12 shadow-[0_0_12px_rgba(99,102,241,0.12)]"
                      />
                    )}
                    <Icon className={`relative z-10 h-3.5 w-3.5 ${isActive ? 'text-indigo-500 dark:text-indigo-400' : ''}`} />
                    <span className="relative z-10">{tab.label}</span>
                    {tab.id === 'diagnostics' && diagnostics.length > 0 && (
                      <span
                        className={`relative z-10 ml-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${
                          errorCount > 0
                            ? 'bg-rose-500/15 text-rose-500 dark:text-rose-400'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {diagnostics.length}
                      </span>
                    )}
                    {tab.id === 'trace' && (
                      <span className="relative z-10 ml-0.5 rounded-full bg-zinc-500/15 px-1.5 py-0.5 font-mono text-[10px] leading-none text-zinc-500 dark:text-zinc-400">
                        {trace.hops.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeTab === 'trace' && (
              <div className="flex items-center gap-0.5 rounded-md border border-[var(--rt-border,#27272A)] bg-[var(--rt-bg,#09090B)] p-0.5">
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
                      className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-zinc-200/70 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                          : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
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
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
            <AnimatePresence mode="wait">
              {activeTab === 'trace' && (
                <motion.div
                  key="trace"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="flex h-full min-h-[420px] flex-col gap-4"
                >
                  {(traceLayout === 'both' || traceLayout === 'graph') && (
                    <div
                      className={
                        traceLayout === 'graph'
                          ? 'min-h-[420px] flex-1 overflow-hidden rounded-xl border border-[var(--rt-border,#27272A)] bg-[var(--rt-panel,#111113)]'
                          : 'h-[310px] shrink-0 overflow-hidden rounded-xl border border-[var(--rt-border,#27272A)] bg-[var(--rt-panel,#111113)]'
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
                  transition={{ duration: 0.16 }}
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
                  transition={{ duration: 0.16 }}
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

      {/* Subtle Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            className="pointer-events-none fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-indigo-500/30 bg-[#111113]/95 px-4 py-2 text-xs font-medium text-zinc-100 shadow-2xl backdrop-blur-md"
          >
            <Check className="h-3.5 w-3.5 text-emerald-400" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
