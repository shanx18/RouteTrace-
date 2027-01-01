import { useEffect, useMemo, useRef } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { javascript } from '@codemirror/lang-javascript';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
  placeholder,
  type DecorationSet,
} from '@codemirror/view';
import { RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { tags } from '@lezer/highlight';
import {
  AlertCircle,
  AlertTriangle,
  FileCode2,
  Info,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { Diagnostic, DiagnosticSeverity, Platform } from '../engine/types';
import { PLATFORM_META } from '../engine/parsers';

export interface ConfigEditorProps {
  platform: Platform;
  value: string;
  onChange: (next: string) => void;
  diagnostics: Diagnostic[];
  loopLines: number[];
  highlightLine: number | null;
  highlightNonce: number;
  theme: 'dark' | 'light';
  onFormatOrReset?: () => void;
  resetLabel?: string;
  ruleCount: number;
}

interface AnnotationState {
  diagnosticsByLine: Map<number, Diagnostic[]>;
  loopLines: Set<number>;
  highlightLine: number | null;
  highlightNonce: number;
}

const EMPTY_ANNOTATIONS: AnnotationState = {
  diagnosticsByLine: new Map(),
  loopLines: new Set(),
  highlightLine: null,
  highlightNonce: 0,
};

const setAnnotationsEffect = StateEffect.define<AnnotationState>();

const annotationsField = StateField.define<AnnotationState>({
  create: () => EMPTY_ANNOTATIONS,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setAnnotationsEffect)) {
        return effect.value;
      }
    }
    return value;
  },
});

const SEVERITY_RANK: Record<DiagnosticSeverity, number> = {
  error: 3,
  warning: 2,
  info: 1,
};

function getLineSeverity(
  line: number,
  diagnosticsByLine: Map<number, Diagnostic[]>,
  loopLines: Set<number>,
): { severity: DiagnosticSeverity; isLoop: boolean; tooltip: string; count: number } | null {
  const diags = diagnosticsByLine.get(line) ?? [];
  const isLoop = loopLines.has(line);
  if (diags.length === 0 && !isLoop) return null;

  let severity: DiagnosticSeverity = isLoop ? 'error' : 'info';
  const lines: string[] = [];

  if (isLoop) {
    lines.push('● Active redirect loop participates on this line');
  }
  for (const d of diags) {
    if (SEVERITY_RANK[d.severity] > SEVERITY_RANK[severity]) {
      severity = d.severity;
    }
    const label = d.severity.toUpperCase();
    lines.push(`[${label}] ${d.title}: ${d.message}`);
  }

  return {
    severity,
    isLoop,
    tooltip: lines.join('\n'),
    count: diags.length + (isLoop && diags.length === 0 ? 1 : 0),
  };
}

class DiagnosticGutterMarker extends GutterMarker {
  readonly severity: DiagnosticSeverity;
  readonly isLoop: boolean;
  readonly tooltip: string;
  readonly count: number;

  constructor(severity: DiagnosticSeverity, isLoop: boolean, tooltip: string, count: number) {
    super();
    this.severity = severity;
    this.isLoop = isLoop;
    this.tooltip = tooltip;
    this.count = count;
  }

  eq(other: DiagnosticGutterMarker): boolean {
    return (
      this.severity === other.severity &&
      this.isLoop === other.isLoop &&
      this.tooltip === other.tooltip &&
      this.count === other.count
    );
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'rt-diag-marker-wrap';
    wrap.title = this.tooltip;
    wrap.setAttribute('aria-label', this.tooltip);

    const dot = document.createElement('span');
    dot.className = `rt-diag-dot rt-diag-dot--${this.severity}${this.isLoop ? ' rt-diag-dot--loop' : ''}`;
    wrap.appendChild(dot);
    return wrap;
  }
}

const diagnosticGutterExtension = gutter({
  class: 'rt-diag-gutter',
  lineMarkerChange(update) {
    return update.transactions.some((tr) =>
      tr.effects.some((e) => e.is(setAnnotationsEffect)),
    );
  },
  markers(view) {
    const annotations = view.state.field(annotationsField);
    const builder = new RangeSetBuilder<GutterMarker>();
    const totalLines = view.state.doc.lines;

    const lineNums = new Set<number>();
    annotations.diagnosticsByLine.forEach((_v, k) => lineNums.add(k));
    annotations.loopLines.forEach((k) => lineNums.add(k));

    const sorted = Array.from(lineNums)
      .filter((n) => n >= 1 && n <= totalLines)
      .sort((a, b) => a - b);

    for (const lineNo of sorted) {
      const info = getLineSeverity(lineNo, annotations.diagnosticsByLine, annotations.loopLines);
      if (!info) continue;
      const lineObj = view.state.doc.line(lineNo);
      builder.add(
        lineObj.from,
        lineObj.from,
        new DiagnosticGutterMarker(info.severity, info.isLoop, info.tooltip, info.count),
      );
    }

    return builder.finish();
  },
  initialSpacer: () => new DiagnosticGutterMarker('info', false, '', 0),
});

function buildLineDecorations(viewDocLines: number, docLine: (n: number) => { from: number }, state: AnnotationState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const lineClasses = new Map<number, string[]>();

  const pushClass = (line: number, cls: string) => {
    if (line < 1 || line > viewDocLines) return;
    const arr = lineClasses.get(line);
    if (arr) arr.push(cls);
    else lineClasses.set(line, [cls]);
  };

  state.loopLines.forEach((line) => pushClass(line, 'rt-cm-loop-line'));

  state.diagnosticsByLine.forEach((diags, line) => {
    if (state.loopLines.has(line)) return;
    const hasError = diags.some((d) => d.severity === 'error');
    const hasWarning = diags.some((d) => d.severity === 'warning');
    if (hasError) pushClass(line, 'rt-cm-error-line');
    else if (hasWarning) pushClass(line, 'rt-cm-warning-line');
  });

  if (state.highlightLine !== null) {
    const pulseCls = state.highlightNonce % 2 === 0 ? 'rt-cm-jump-a' : 'rt-cm-jump-b';
    pushClass(state.highlightLine, pulseCls);
  }

  const sortedLines = Array.from(lineClasses.keys()).sort((a, b) => a - b);
  for (const lineNo of sortedLines) {
    const classes = lineClasses.get(lineNo);
    if (!classes || classes.length === 0) continue;
    const pos = docLine(lineNo).from;
    builder.add(pos, pos, Decoration.line({ class: classes.join(' ') }));
  }

  return builder.finish();
}

const lineDecorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    let nextAnnotations: AnnotationState | null = null;
    for (const effect of tr.effects) {
      if (effect.is(setAnnotationsEffect)) {
        nextAnnotations = effect.value;
      }
    }
    if (nextAnnotations) {
      return buildLineDecorations(
        tr.state.doc.lines,
        (n) => tr.state.doc.line(n),
        nextAnnotations,
      );
    }
    if (tr.docChanged) {
      return decos.map(tr.changes);
    }
    return decos;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const netlifyLanguage = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.sol() && stream.peek() === '#') {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.peek() === '#') {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^https?:\/\/[^\s]+/)) return 'link';
    if (stream.match(/^[1-5]\d{2}!?(?=\s|$)/)) return 'number';
    if (stream.match(/^:[A-Za-z_][A-Za-z0-9_]*[*+]?/)) return 'variableName';
    if (stream.match(/^\*/)) return 'variableName';
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_-]*=/)) return 'propertyName';
    if (stream.match(/^\/[^\s]*/)) return 'string';
    if (stream.match(/^!/)) return 'keyword';
    stream.next();
    return null;
  },
});

const nginxKeywords = new Set([
  'server',
  'location',
  'http',
  'events',
  'upstream',
  'if',
  'rewrite',
  'return',
  'proxy_pass',
  'proxy_set_header',
  'proxy_redirect',
  'listen',
  'server_name',
  'root',
  'index',
  'try_files',
  'add_header',
  'error_page',
  'map',
  'set',
  'access_log',
  'error_log',
  'ssl_certificate',
  'ssl_certificate_key',
]);

const nginxFlags = new Set(['permanent', 'redirect', 'break', 'last', 'on', 'off']);

const nginxLanguage = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.peek() === '#') {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'(?:[^'\\]|\\.)*'/)) {
      return 'string';
    }
    if (stream.match(/^https?:\/\/[^\s;]+/)) return 'link';
    if (stream.match(/^\$[A-Za-z0-9_]+/)) return 'variableName';
    if (stream.match(/^(?:~\*|~|=|\^~)/)) return 'operator';
    if (stream.match(/^[0-9]+[kKmMgGsS]?(?=[\s;]|$)/)) return 'number';
    if (stream.match(/^\^[^\s;]+/)) return 'regexp';
    if (stream.match(/^\/[^\s;{]*/)) return 'string';
    if (stream.match(/^[{}();]/)) return 'punctuation';
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
      const word = stream.current();
      if (nginxKeywords.has(word)) return 'keyword';
      if (nginxFlags.has(word)) return 'atom';
      return 'propertyName';
    }
    stream.next();
    return null;
  },
});

const darkHighlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: '#71717A', fontStyle: 'italic' },
  { tag: tags.keyword, color: '#60A5FA', fontWeight: '500' },
  { tag: [tags.string, tags.special(tags.string)], color: '#4ADE80' },
  { tag: tags.link, color: '#60A5FA', textDecoration: 'underline' },
  { tag: [tags.number, tags.atom], color: '#FBBF24', fontWeight: '600' },
  { tag: [tags.propertyName, tags.attributeName], color: '#93C5FD' },
  { tag: [tags.variableName, tags.regexp], color: '#38BDF8' },
  { tag: tags.operator, color: '#A1A1AA' },
  { tag: tags.bool, color: '#FBBF24' },
  { tag: tags.null, color: '#A1A1AA' },
  { tag: tags.punctuation, color: '#71717A' },
  { tag: tags.invalid, color: '#F87171' },
]);

const lightHighlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: '#71717A', fontStyle: 'italic' },
  { tag: tags.keyword, color: '#1D4ED8', fontWeight: '500' },
  { tag: [tags.string, tags.special(tags.string)], color: '#15803D' },
  { tag: tags.link, color: '#1D4ED8', textDecoration: 'underline' },
  { tag: [tags.number, tags.atom], color: '#B45309', fontWeight: '600' },
  { tag: [tags.propertyName, tags.attributeName], color: '#0369A1' },
  { tag: [tags.variableName, tags.regexp], color: '#1D4ED8' },
  { tag: tags.operator, color: '#52525B' },
  { tag: tags.bool, color: '#B45309' },
  { tag: tags.null, color: '#52525B' },
  { tag: tags.punctuation, color: '#71717A' },
  { tag: tags.invalid, color: '#B91C1C' },
]);

function createEditorTheme(isDark: boolean) {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        backgroundColor: isDark ? '#000000' : '#FFFFFF',
        color: isDark ? '#FAFAFA' : '#09090B',
        fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: '13px',
      },
      '.cm-scroller': {
        fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
        lineHeight: '1.6',
        overflow: 'auto',
        backgroundColor: isDark ? '#000000' : '#FFFFFF',
      },
      '.cm-content': {
        padding: '10px 0',
        caretColor: isDark ? '#FAFAFA' : '#09090B',
      },
      '.cm-placeholder': {
        color: '#71717A',
        fontStyle: 'normal',
      },
      '.cm-line': {
        padding: '0 16px 0 8px',
        whiteSpace: 'pre',
        transition: 'background-color 140ms ease',
      },
      '.cm-gutters': {
        backgroundColor: isDark ? '#000000' : '#FFFFFF',
        color: '#71717A',
        borderRight: `1px solid ${isDark ? '#1F1F23' : '#E5E7EB'}`,
        fontSize: '12px',
        paddingLeft: '4px',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        padding: '0 8px 0 10px',
        minWidth: '40px',
        textAlign: 'right',
        boxSizing: 'border-box',
      },
      '.cm-activeLine': {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(9, 9, 11, 0.025)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(9, 9, 11, 0.04)',
        color: isDark ? '#FAFAFA' : '#09090B',
      },
      '&.cm-focused .cm-cursor': {
        borderLeftColor: isDark ? '#FAFAFA' : '#09090B',
        borderLeftWidth: '1.5px',
      },
      '&.cm-focused .cm-selectionBackground, ::selection': {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.16) !important' : 'rgba(24, 24, 27, 0.1) !important',
      },
      '.cm-selectionMatch': {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(24, 24, 27, 0.06)',
      },
      '.rt-diag-gutter': {
        width: '18px',
        minWidth: '18px',
        marginRight: '2px',
      },
      '.rt-diag-marker-wrap': {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '18px',
        height: '100%',
        cursor: 'help',
      },
      '.rt-diag-dot': {
        display: 'inline-block',
        width: '6px',
        height: '6px',
        borderRadius: '9999px',
        transition: 'transform 120ms ease',
      },
      '.rt-diag-marker-wrap:hover .rt-diag-dot': {
        transform: 'scale(1.3)',
      },
      '.rt-diag-dot--error': {
        backgroundColor: '#B91C1C',
      },
      '.rt-diag-dot--loop': {
        backgroundColor: isDark ? '#F87171' : '#B91C1C',
        animation: 'rt-dot-pulse 1.6s ease-in-out infinite',
      },
      '.rt-diag-dot--warning': {
        backgroundColor: isDark ? '#FBBF24' : '#B45309',
      },
      '.rt-diag-dot--info': {
        backgroundColor: isDark ? '#60A5FA' : '#1D4ED8',
      },
      '.rt-cm-loop-line': {
        backgroundColor: isDark ? '#450A0A !important' : '#FEF2F2 !important',
        boxShadow: `inset 2px 0 0 0 ${isDark ? '#F87171' : '#B91C1C'}`,
      },
      '.rt-cm-error-line': {
        backgroundColor: isDark ? 'rgba(69, 10, 10, 0.7)' : 'rgba(254, 242, 242, 0.85)',
        boxShadow: `inset 2px 0 0 0 ${isDark ? '#F87171' : '#B91C1C'}`,
      },
      '.rt-cm-warning-line': {
        backgroundColor: isDark ? 'rgba(69, 26, 3, 0.55)' : 'rgba(255, 251, 235, 0.85)',
        boxShadow: `inset 2px 0 0 0 ${isDark ? '#FBBF24' : '#B45309'}`,
      },
      '.rt-cm-jump-a': {
        animation: 'rt-jump-pulse-a 1.4s ease-out forwards',
        boxShadow: 'inset 3px 0 0 0 #EA580C',
      },
      '.rt-cm-jump-b': {
        animation: 'rt-jump-pulse-b 1.4s ease-out forwards',
        boxShadow: 'inset 3px 0 0 0 #EA580C',
      },
      '@keyframes rt-dot-pulse': {
        '0%, 100%': { opacity: 1 },
        '50%': { opacity: 0.45 },
      },
      '@keyframes rt-jump-pulse-a': {
        '0%': { backgroundColor: isDark ? 'rgba(249, 115, 22, 0.34)' : 'rgba(249, 115, 22, 0.24)' },
        '40%': { backgroundColor: isDark ? 'rgba(249, 115, 22, 0.20)' : 'rgba(249, 115, 22, 0.14)' },
        '100%': { backgroundColor: isDark ? 'rgba(249, 115, 22, 0.08)' : 'rgba(249, 115, 22, 0.06)' },
      },
      '@keyframes rt-jump-pulse-b': {
        '0%': { backgroundColor: isDark ? 'rgba(249, 115, 22, 0.34)' : 'rgba(249, 115, 22, 0.24)' },
        '40%': { backgroundColor: isDark ? 'rgba(249, 115, 22, 0.20)' : 'rgba(249, 115, 22, 0.14)' },
        '100%': { backgroundColor: isDark ? 'rgba(249, 115, 22, 0.08)' : 'rgba(249, 115, 22, 0.06)' },
      },
    },
    { dark: isDark },
  );
}

const PLACEHOLDER_BY_PLATFORM: Record<Platform, string> = {
  netlify: '# Paste Netlify/Cloudflare _redirects rules here...\n# e.g. /old  /new  301\n# or click Samples above to explore.',
  vercel: '{\n  // Paste vercel.json redirects/rewrites here\n  // or click Samples above to explore.\n}',
  nextjs: '// Paste next.config.ts redirects/rewrites here\n// or click Samples above to explore.',
  nginx: '# Paste nginx.conf server / location rules here...\n# or click Samples above to explore.',
};

export function ConfigEditor({
  platform,
  value,
  onChange,
  diagnostics,
  loopLines,
  highlightLine,
  highlightNonce,
  theme,
  onFormatOrReset,
  resetLabel = 'Reset',
  ruleCount,
}: ConfigEditorProps) {
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const lastJumpNonceRef = useRef<number>(-1);
  const isDark = theme === 'dark';
  const meta = PLATFORM_META[platform];

  const lineCount = useMemo(() => (value.length === 0 ? 1 : value.split('\n').length), [value]);

  const counts = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    let info = 0;
    for (const d of diagnostics) {
      if (d.severity === 'error') errors++;
      else if (d.severity === 'warning') warnings++;
      else info++;
    }
    return { errors, warnings, info };
  }, [diagnostics]);

  const diagnosticsByLine = useMemo(() => {
    const map = new Map<number, Diagnostic[]>();
    const addToLine = (lineNo: number, diag: Diagnostic) => {
      if (!Number.isFinite(lineNo) || lineNo < 1) return;
      const existing = map.get(lineNo);
      if (existing) {
        if (!existing.includes(diag)) existing.push(diag);
      } else {
        map.set(lineNo, [diag]);
      }
    };
    for (const d of diagnostics) {
      addToLine(d.line, d);
      if (d.category === 'infinite-loop' && d.relatedLines?.length) {
        for (const rl of d.relatedLines) {
          addToLine(rl, d);
        }
      }
    }
    return map;
  }, [diagnostics]);

  const loopLineSet = useMemo(() => {
    const set = new Set(loopLines);
    for (const d of diagnostics) {
      if (d.category === 'infinite-loop') {
        if (d.line >= 1) set.add(d.line);
        if (d.relatedLines?.length) {
          for (const rl of d.relatedLines) {
            if (rl >= 1) set.add(rl);
          }
        }
      }
    }
    return set;
  }, [loopLines, diagnostics]);

  const extensions = useMemo(() => {
    const langExt =
      platform === 'vercel'
        ? json()
        : platform === 'nextjs'
          ? javascript({ typescript: true })
          : platform === 'nginx'
            ? nginxLanguage
            : netlifyLanguage;

    return [
      langExt,
      syntaxHighlighting(isDark ? darkHighlightStyle : lightHighlightStyle),
      createEditorTheme(isDark),
      placeholder(PLACEHOLDER_BY_PLATFORM[platform]),
      annotationsField,
      lineDecorationsField,
      diagnosticGutterExtension,
    ];
  }, [platform, isDark]);

  // Keep latest annotations in a ref so onCreateEditor can hydrate on frame 1
  const latestAnnotationsRef = useRef<AnnotationState>({
    diagnosticsByLine,
    loopLines: loopLineSet,
    highlightLine,
    highlightNonce,
  });
  latestAnnotationsRef.current = {
    diagnosticsByLine,
    loopLines: loopLineSet,
    highlightLine,
    highlightNonce,
  };

  // Push annotation updates into CodeMirror state & scroll on highlight jumps
  useEffect(() => {
    const view = editorRef.current?.view;
    if (!view) return;

    const payload: AnnotationState = {
      diagnosticsByLine,
      loopLines: loopLineSet,
      highlightLine,
      highlightNonce,
    };

    view.dispatch({
      effects: setAnnotationsEffect.of(payload),
    });

    const isNewJump =
      highlightLine !== null &&
      highlightNonce !== lastJumpNonceRef.current &&
      highlightLine >= 1 &&
      highlightLine <= view.state.doc.lines;

    if (isNewJump && highlightLine !== null) {
      lastJumpNonceRef.current = highlightNonce;
      const lineInfo = view.state.doc.line(highlightLine);

      requestAnimationFrame(() => {
        try {
          const block = view.lineBlockAt(lineInfo.from);
          const targetTop = Math.max(
            0,
            block.top - view.scrollDOM.clientHeight / 2 + block.height / 2,
          );
          if (typeof view.scrollDOM.scrollTo === 'function') {
            view.scrollDOM.scrollTo({ top: targetTop, behavior: 'smooth' });
          } else {
            view.dispatch({
              effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
            });
          }
        } catch {
          view.dispatch({
            effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
          });
        }
      });
    }
  }, [diagnosticsByLine, loopLineSet, highlightLine, highlightNonce, value, platform, isDark]);

  return (
    <section
      aria-label="Route configuration editor"
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[var(--bg-canvas)]"
    >
      {/* Flat Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11.5px] font-medium text-[var(--text-primary)]">
            <FileCode2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>{meta.filename}</span>
          </div>
          <span className="hidden font-mono text-[11px] tabular-nums text-[var(--text-muted)] sm:inline">
            {value.length === 0 ? 'empty' : `${lineCount} lines · ${ruleCount} ${ruleCount === 1 ? 'rule' : 'rules'}`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Diagnostic Summary Counts */}
          <div className="flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] tabular-nums">
            <span
              className={`inline-flex items-center gap-1 ${counts.errors > 0 ? 'text-[var(--status-err)]' : 'text-[var(--text-muted)]'}`}
              title={`${counts.errors} error${counts.errors === 1 ? '' : 's'}`}
            >
              <AlertCircle className="h-3 w-3" />
              {counts.errors}
            </span>
            <span
              className={`inline-flex items-center gap-1 ${counts.warnings > 0 ? 'text-[var(--status-warn)]' : 'text-[var(--text-muted)]'}`}
              title={`${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}`}
            >
              <AlertTriangle className="h-3 w-3" />
              {counts.warnings}
            </span>
            <span
              className={`inline-flex items-center gap-1 ${counts.info > 0 ? 'text-[var(--status-info)]' : 'text-[var(--text-muted)]'}`}
              title={`${counts.info} info note${counts.info === 1 ? '' : 's'}`}
            >
              <Info className="h-3 w-3" />
              {counts.info}
            </span>
          </div>

          {onFormatOrReset && (
            <button
              type="button"
              onClick={onFormatOrReset}
              className="rt-btn-secondary inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium md:h-[30px] md:px-2.5 md:text-[11.5px]"
              title={`${resetLabel} configuration`}
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">{resetLabel}</span>
            </button>
          )}
        </div>
      </div>

      {/* CodeMirror Body */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]">
        <CodeMirror
          ref={editorRef}
          value={value}
          onChange={onChange}
          onCreateEditor={(view) => {
            view.dispatch({
              effects: setAnnotationsEffect.of(latestAnnotationsRef.current),
            });
          }}
          theme={isDark ? 'dark' : 'light'}
          extensions={extensions}
          height="100%"
          className="h-full"
          basicSetup={{
            lineNumbers: true,
            highlightActiveLineGutter: true,
            highlightActiveLine: true,
            foldGutter: false,
            bracketMatching: true,
            closeBrackets: true,
            autocompletion: false,
            indentOnInput: true,
            searchKeymap: true,
          }}
        />
      </div>

      {/* Single-line Legend Footer */}
      <div className="flex min-w-0 items-center justify-between gap-2 overflow-hidden border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[10.5px] sm:text-[11px]">
        <div className="flex min-w-0 shrink items-center gap-2 overflow-hidden whitespace-nowrap text-[var(--text-secondary)] sm:gap-3">
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-err)]" />
            <span>Loop<span className="hidden sm:inline"> / Error</span></span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-warn)]" />
            Warning
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-info)]" />
            Info
          </span>
        </div>

        <div className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-[var(--status-ok)]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>100% local</span>
          <span className="hidden xl:inline">· never leaves browser</span>
        </div>
      </div>
    </section>
  );
}
