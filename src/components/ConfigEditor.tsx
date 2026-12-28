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
  { tag: tags.keyword, color: '#818CF8', fontWeight: '500' },
  { tag: [tags.string, tags.special(tags.string)], color: '#34D399' },
  { tag: tags.link, color: '#38BDF8', textDecoration: 'underline' },
  { tag: [tags.number, tags.atom], color: '#FBBF24', fontWeight: '600' },
  { tag: [tags.propertyName, tags.attributeName], color: '#67E8F9' },
  { tag: [tags.variableName, tags.regexp], color: '#22D3EE' },
  { tag: tags.operator, color: '#F472B6' },
  { tag: tags.bool, color: '#F59E0B' },
  { tag: tags.null, color: '#A1A1AA' },
  { tag: tags.punctuation, color: '#71717A' },
  { tag: tags.invalid, color: '#FB7185' },
]);

const lightHighlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: '#71717A', fontStyle: 'italic' },
  { tag: tags.keyword, color: '#4F46E5', fontWeight: '500' },
  { tag: [tags.string, tags.special(tags.string)], color: '#059669' },
  { tag: tags.link, color: '#0284C7', textDecoration: 'underline' },
  { tag: [tags.number, tags.atom], color: '#D97706', fontWeight: '600' },
  { tag: [tags.propertyName, tags.attributeName], color: '#0E7490' },
  { tag: [tags.variableName, tags.regexp], color: '#0891B2' },
  { tag: tags.operator, color: '#DB2777' },
  { tag: tags.bool, color: '#D97706' },
  { tag: tags.null, color: '#52525B' },
  { tag: tags.punctuation, color: '#71717A' },
  { tag: tags.invalid, color: '#E11D48' },
]);

function createEditorTheme(isDark: boolean) {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        backgroundColor: isDark ? '#000000' : '#FFFFFF',
        color: isDark ? '#FFFFFF' : '#09090B',
        fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: '12.5px',
      },
      '.cm-scroller': {
        fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
        lineHeight: '1.65',
        overflow: 'auto',
        backgroundColor: isDark ? '#000000' : '#FFFFFF',
      },
      '.cm-content': {
        padding: '10px 0',
        caretColor: '#6366F1',
      },
      '.cm-line': {
        padding: '0 18px 0 8px',
        whiteSpace: 'pre',
        transition: 'background-color 180ms ease',
      },
      '.cm-gutters': {
        backgroundColor: isDark ? '#000000' : '#FFFFFF',
        color: isDark ? '#71717A' : '#71717A',
        borderRight: `1px solid ${isDark ? '#1F1F23' : '#E4E4E7'}`,
        fontSize: '11.5px',
        paddingLeft: '6px',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        padding: '0 8px 0 12px',
        minWidth: '44px',
        textAlign: 'right',
        boxSizing: 'border-box',
      },
      '.cm-activeLine': {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.035)' : 'rgba(9, 9, 11, 0.03)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(9, 9, 11, 0.045)',
        color: isDark ? '#FFFFFF' : '#09090B',
      },
      '&.cm-focused .cm-cursor': {
        borderLeftColor: '#6366F1',
        borderLeftWidth: '1.5px',
      },
      '&.cm-focused .cm-selectionBackground, ::selection': {
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.25) !important' : 'rgba(99, 102, 241, 0.16) !important',
      },
      '.cm-selectionMatch': {
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.14)' : 'rgba(99, 102, 241, 0.1)',
      },
      '.rt-diag-gutter': {
        width: '20px',
        minWidth: '20px',
        marginRight: '2px',
      },
      '.rt-diag-marker-wrap': {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '20px',
        height: '100%',
        cursor: 'help',
      },
      '.rt-diag-dot': {
        display: 'inline-block',
        width: '7px',
        height: '7px',
        borderRadius: '9999px',
        transition: 'transform 120ms ease',
      },
      '.rt-diag-marker-wrap:hover .rt-diag-dot': {
        transform: 'scale(1.3)',
      },
      '.rt-diag-dot--error': {
        backgroundColor: '#F43F5E',
        boxShadow: '0 0 0 2px rgba(244, 63, 94, 0.24)',
      },
      '.rt-diag-dot--loop': {
        animation: 'rt-dot-pulse 1.6s ease-in-out infinite',
      },
      '.rt-diag-dot--warning': {
        backgroundColor: '#F59E0B',
        boxShadow: '0 0 0 2px rgba(245, 158, 11, 0.22)',
      },
      '.rt-diag-dot--info': {
        backgroundColor: '#06B6D4',
        boxShadow: '0 0 0 2px rgba(6, 182, 212, 0.22)',
      },
      '.rt-cm-loop-line': {
        backgroundColor: isDark ? 'rgba(244, 63, 94, 0.11) !important' : 'rgba(244, 63, 94, 0.08) !important',
        boxShadow: 'inset 2px 0 0 0 #F43F5E',
      },
      '.rt-cm-error-line': {
        backgroundColor: isDark ? 'rgba(244, 63, 94, 0.065)' : 'rgba(244, 63, 94, 0.045)',
        boxShadow: 'inset 2px 0 0 0 rgba(244, 63, 94, 0.6)',
      },
      '.rt-cm-warning-line': {
        backgroundColor: isDark ? 'rgba(245, 158, 11, 0.055)' : 'rgba(245, 158, 11, 0.04)',
        boxShadow: 'inset 2px 0 0 0 rgba(245, 158, 11, 0.5)',
      },
      '.rt-cm-jump-a': {
        animation: 'rt-jump-pulse-a 1.4s ease-out forwards',
        boxShadow: 'inset 2.5px 0 0 0 #6366F1',
      },
      '.rt-cm-jump-b': {
        animation: 'rt-jump-pulse-b 1.4s ease-out forwards',
        boxShadow: 'inset 2.5px 0 0 0 #6366F1',
      },
      '@keyframes rt-dot-pulse': {
        '0%, 100%': { opacity: 1, boxShadow: '0 0 0 2px rgba(244, 63, 94, 0.24)' },
        '50%': { opacity: 0.72, boxShadow: '0 0 0 4px rgba(244, 63, 94, 0.12)' },
      },
      '@keyframes rt-jump-pulse-a': {
        '0%': { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.30)' : 'rgba(99, 102, 241, 0.22)' },
        '55%': { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.16)' : 'rgba(99, 102, 241, 0.12)' },
        '100%': { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : 'rgba(99, 102, 241, 0.06)' },
      },
      '@keyframes rt-jump-pulse-b': {
        '0%': { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.30)' : 'rgba(99, 102, 241, 0.22)' },
        '55%': { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.16)' : 'rgba(99, 102, 241, 0.12)' },
        '100%': { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : 'rgba(99, 102, 241, 0.06)' },
      },
    },
    { dark: isDark },
  );
}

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
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-white dark:bg-black"
    >
      {/* Crisp Liquid Glass Header Strip */}
      <div className="lg-surface flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e4e7] px-3 py-2 dark:border-[#1f1f23]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="lg-pill inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11.5px] font-medium text-zinc-950 dark:text-white">
            <FileCode2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{meta.filename}</span>
          </div>
          <span className="hidden font-mono text-[11px] text-zinc-600 sm:inline dark:text-zinc-400">
            {lineCount} lines · {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Inline Severity Legend */}
          <div className="lg-pill flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-[11px] font-mono">
            <span
              className={`inline-flex items-center gap-1 ${counts.errors > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-500'}`}
              title={`${counts.errors} error${counts.errors === 1 ? '' : 's'}`}
            >
              <AlertCircle className="h-3 w-3" />
              {counts.errors}
            </span>
            <span
              className={`inline-flex items-center gap-1 ${counts.warnings > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-zinc-500 dark:text-zinc-500'}`}
              title={`${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}`}
            >
              <AlertTriangle className="h-3 w-3" />
              {counts.warnings}
            </span>
            <span
              className={`inline-flex items-center gap-1 ${counts.info > 0 ? 'text-cyan-700 dark:text-cyan-400' : 'text-zinc-500 dark:text-zinc-500'}`}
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
              className="inline-flex items-center gap-1 rounded-md border border-[#e4e4e7] bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:text-zinc-950 dark:border-[#27272a] dark:bg-black dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-white"
              title="Format or reset configuration"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* CodeMirror Body */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-white dark:bg-black">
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

      {/* Liquid Glass Footer / Privacy Strip */}
      <div className="lg-surface flex min-w-0 items-center justify-between gap-2 overflow-hidden border-t border-[#e4e4e7] px-3 py-1.5 text-[11px] dark:border-[#1f1f23]">
        <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-zinc-600 dark:text-zinc-400">
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
            Loop / Error
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
            Warning
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-500" />
            Info
          </span>
        </div>

        <div className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-emerald-700 dark:text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>100% local</span>
          <span className="hidden xl:inline">· never leaves browser</span>
        </div>
      </div>
    </section>
  );
}
