import { useEffect, useMemo, useRef } from 'react';
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertOctagon,
  CheckCircle2,
  ExternalLink,
  Repeat,
  Sparkles,
} from 'lucide-react';
import type { TraceHop, TraceResult } from '../engine/types';

export interface HopGraphProps {
  trace: TraceResult;
  theme: 'dark' | 'light';
  onJumpToLine: (line: number) => void;
}

type RouteNodeRole =
  | 'ENTRY'
  | 'HOP'
  | 'REWRITE'
  | 'FINAL'
  | 'LOOP'
  | 'EXTERNAL'
  | 'ORIGIN';

type RouteNodeTone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'cyan';

interface RouteNodeData extends Record<string, unknown> {
  url: string;
  displayPath: string;
  host: string | null;
  role: RouteNodeRole;
  tone: RouteNodeTone;
  statusCode: number | null;
  params: Array<[string, string]>;
  matchedLine: number | null;
  isDark: boolean;
  onJumpToLine: (line: number) => void;
}

interface RouteEdgeData extends Record<string, unknown> {
  label: string;
  line: number | null;
  tone: RouteNodeTone;
  isLoopback?: boolean;
  isSelfLoop?: boolean;
  isWrapEdge?: boolean;
  isDark: boolean;
  onJumpToLine: (line: number) => void;
}

type RouteFlowNode = Node<RouteNodeData, 'routeNode'>;
type RouteFlowEdge = Edge<RouteEdgeData, 'routeEdge'>;

function splitUrl(url: string): { displayPath: string; host: string | null } {
  try {
    if (/^https?:\/\//i.test(url)) {
      const parsed = new URL(url);
      return {
        displayPath: `${parsed.pathname}${parsed.search}` || '/',
        host: parsed.host,
      };
    }
    if (url.startsWith('//')) {
      const parsed = new URL(`https:${url}`);
      return {
        displayPath: `${parsed.pathname}${parsed.search}` || '/',
        host: parsed.host,
      };
    }
  } catch {
    // Fall through to raw URL
  }
  return { displayPath: url || '/', host: null };
}

function getEdgeTone(hop: TraceHop): RouteNodeTone {
  if (hop.kind === 'loop-detected' || hop.kind === 'max-hops') return 'rose';
  if (hop.kind === 'external') return 'cyan';
  if (hop.kind === 'rewrite' || hop.kind === 'passthrough') return 'emerald';
  if (hop.kind === 'status') {
    if (hop.statusCode >= 400) return 'rose';
    if (hop.statusCode >= 300) return 'amber';
    return 'emerald';
  }
  return 'amber';
}

const STROKE_HEX: Record<RouteNodeTone, string> = {
  amber: '#B45309',
  emerald: '#15803D',
  rose: '#B91C1C',
  cyan: '#1D4ED8',
  indigo: '#52525B',
};

const NODE_BORDER_CLASS: Record<RouteNodeTone, string> = {
  indigo: 'border-[var(--border-strong)]',
  emerald: 'border-[var(--status-ok)]/40',
  amber: 'border-[var(--status-warn)]/40',
  rose: 'border-[var(--status-err)]/55',
  cyan: 'border-[var(--status-info)]/40',
};

const ROLE_BADGE_CLASS: Record<RouteNodeTone, string> = {
  indigo: 'border-[var(--border-hairline)] bg-[var(--brand-primary-tint)] text-[var(--text-primary)]',
  emerald: 'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
  amber: 'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
  rose: 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
  cyan: 'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)]',
};

const HANDLE_STYLE =
  '!h-2 !w-2 !border-0 !bg-transparent !min-w-0 !min-h-0 !pointer-events-none';

function RouteNode({ data }: NodeProps<RouteFlowNode>) {
  const isClickable = data.matchedLine !== null;
  const visibleParams = data.params.slice(0, 2);
  const extraParams = data.params.length - visibleParams.length;

  return (
    <div
      onClick={() => {
        if (data.matchedLine !== null) {
          data.onJumpToLine(data.matchedLine);
        }
      }}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onKeyDown={(e) => {
        if (isClickable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          data.onJumpToLine(data.matchedLine!);
        }
      }}
      className={`group relative w-[240px] rounded-xl border p-3 text-left transition-colors ${
        data.isDark ? 'bg-[#111113] text-[#FAFAFA]' : 'bg-[#FFFFFF] text-[#09090B]'
      } ${NODE_BORDER_CLASS[data.tone]} ${
        isClickable
          ? 'cursor-pointer hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rt-focus-ring)]'
          : ''
      }`}
    >
      {/* Directional Handles */}
      <Handle id="left-in" type="target" position={Position.Left} className={HANDLE_STYLE} />
      <Handle id="right-out" type="source" position={Position.Right} className={HANDLE_STYLE} />
      <Handle id="right-in" type="target" position={Position.Right} className={HANDLE_STYLE} />
      <Handle id="left-out" type="source" position={Position.Left} className={HANDLE_STYLE} />
      <Handle id="top-in" type="target" position={Position.Top} className={HANDLE_STYLE} />
      <Handle id="bottom-out" type="source" position={Position.Bottom} className={HANDLE_STYLE} />
      <Handle id="bottom-in" type="target" position={Position.Bottom} className={HANDLE_STYLE} />

      {/* Top row: Role + Status pill */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${ROLE_BADGE_CLASS[data.tone]}`}
        >
          {data.role === 'LOOP' && <Repeat className="h-2.5 w-2.5" />}
          {data.role === 'EXTERNAL' && <ExternalLink className="h-2.5 w-2.5" />}
          {data.role === 'REWRITE' && <Sparkles className="h-2.5 w-2.5" />}
          {data.role === 'ORIGIN' && <CheckCircle2 className="h-2.5 w-2.5" />}
          {data.role === 'FINAL' && data.tone === 'rose' && (
            <AlertOctagon className="h-2.5 w-2.5" />
          )}
          {data.role}
        </span>

        {data.statusCode !== null ? (
          <span
            className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${ROLE_BADGE_CLASS[data.tone]}`}
          >
            {data.statusCode}
          </span>
        ) : (
          <span
            className={`font-mono text-[10px] ${
              data.isDark ? 'text-zinc-500' : 'text-zinc-400'
            }`}
          >
            REQ
          </span>
        )}
      </div>

      {/* Host badge if external */}
      {data.host && (
        <div className="mt-2">
          <span className="inline-flex max-w-full items-center gap-1 truncate rounded border border-cyan-500/25 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-700 dark:text-cyan-300">
            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{data.host}</span>
          </span>
        </div>
      )}

      {/* URL path */}
      <div
        title={data.url}
        className={`mt-2 truncate rounded-md border px-2.5 py-1.5 font-mono text-[12px] font-medium leading-snug ${
          data.isDark
            ? 'border-[#27272A] bg-black text-[#FAFAFA]'
            : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#09090B]'
        }`}
      >
        {data.displayPath}
      </div>

      {/* Captured params & jump-to-line row */}
      {(visibleParams.length > 0 || data.matchedLine !== null) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {visibleParams.map(([k, v]) => (
              <span
                key={k}
                title={`${k} = ${v || '(empty)'}`}
                className="inline-flex max-w-[130px] items-center gap-0.5 truncate rounded border border-cyan-500/25 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-700 dark:text-cyan-300"
              >
                <span className="font-semibold">{k}:</span>
                <span className="truncate">{v || '∅'}</span>
              </span>
            ))}
            {extraParams > 0 && (
              <span className="rounded border border-cyan-500/20 bg-cyan-500/10 px-1 py-0.5 font-mono text-[9.5px] text-cyan-700 dark:text-cyan-300">
                +{extraParams}
              </span>
            )}
          </div>

          {data.matchedLine !== null && (
            <span
              className={`ml-auto shrink-0 font-mono text-[10px] transition-colors ${
                data.isDark
                  ? 'text-zinc-500 group-hover:text-indigo-400'
                  : 'text-zinc-400 group-hover:text-indigo-600'
              }`}
            >
              L{data.matchedLine}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function RouteEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  style,
  data,
}: EdgeProps<RouteFlowEdge>) {
  let edgePath = '';
  let labelX = 0;
  let labelY = 0;

  if (data?.isSelfLoop) {
    // Crisp curved self-loop arc looping cleanly below the node and back up
    const arcDrop = 62;
    const spread = 82;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX + spread} ${sourceY + arcDrop}, ${targetX - spread} ${sourceY + arcDrop}, ${targetX} ${targetY}`;
    labelX = (sourceX + targetX) / 2;
    labelY = sourceY + arcDrop - 14;
  } else if (data?.isLoopback) {
    // Curved loopback arc running neatly beneath all nodes back to loop start
    const span = Math.abs(sourceX - targetX);
    const drop = Math.min(130, Math.max(76, span * 0.16));
    const maxBottom = Math.max(sourceY, targetY) + drop;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX} ${maxBottom}, ${targetX} ${maxBottom}, ${targetX} ${targetY}`;
    labelX = (sourceX + targetX) / 2;
    labelY = Math.max(sourceY, targetY) + drop * 0.74;
  } else if (data?.isWrapEdge) {
    [edgePath, labelX, labelY] = getSmoothStepPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      borderRadius: 16,
    });
  } else {
    [edgePath, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      curvature: 0.25,
    });
  }

  const tone = data?.tone ?? 'amber';
  const strokeColor = STROKE_HEX[tone];

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          stroke: strokeColor,
          strokeWidth: data?.isLoopback ? 2.25 : 2,
          strokeDasharray: data?.isLoopback ? '6 4' : undefined,
        }}
      />
      {data && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            className={`nodrag nopan inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
              data.isDark
                ? 'border-[#27272A] bg-[#0A0A0B] text-[#FAFAFA]'
                : 'border-[#E5E7EB] bg-[#FFFFFF] text-[#09090B]'
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: strokeColor }}
            />
            <span>{data.label}</span>
            {data.line !== null && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onJumpToLine(data.line!);
                }}
                title={`Jump to line ${data.line}`}
                className={`ml-0.5 cursor-pointer rounded px-1 py-0 text-[9.5px] transition-colors ${
                  data.isDark
                    ? 'bg-zinc-800 text-zinc-300 hover:bg-indigo-500/25 hover:text-indigo-300'
                    : 'bg-zinc-100 text-zinc-600 hover:bg-indigo-500/15 hover:text-indigo-700'
                }`}
              >
                L{data.line}
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES: NodeTypes = {
  routeNode: RouteNode,
};

const EDGE_TYPES: EdgeTypes = {
  routeEdge: RouteEdge,
};

function buildGraph(
  trace: TraceResult,
  theme: 'dark' | 'light',
  onJumpToLine: (line: number) => void,
): { nodes: RouteFlowNode[]; edges: RouteFlowEdge[] } {
  const isDark = theme === 'dark';
  const rawNodes: Array<Omit<RouteFlowNode, 'position'>> = [];
  const rawEdges: Array<{
    id: string;
    sourceIndex: number;
    targetIndex: number;
    hop: TraceHop;
    isLoopback?: boolean;
    isSelfLoop?: boolean;
  }> = [];

  const initialParts = splitUrl(trace.initialUrl);
  rawNodes.push({
    id: 'node-0',
    type: 'routeNode',
    data: {
      url: trace.initialUrl,
      displayPath: initialParts.displayPath,
      host: initialParts.host,
      role: 'ENTRY',
      tone: 'indigo',
      statusCode: null,
      params: [],
      matchedLine: null,
      isDark,
      onJumpToLine,
    },
  });

  trace.hops.forEach((hop, idx) => {
    const isLoopHop = hop.kind === 'loop-detected';
    const edgeTone = getEdgeTone(hop);
    const sourceIndex = idx;

    if (isLoopHop) {
      const targetIndex =
        trace.loopStartStep !== undefined && trace.loopStartStep < rawNodes.length
          ? trace.loopStartStep
          : 0;

      // Mark the target node (where loop restarts) as LOOP so the cycle is unmistakably highlighted
      const targetNode = rawNodes[targetIndex];
      if (targetNode) {
        targetNode.data = {
          ...targetNode.data,
          role: 'LOOP',
          tone: 'rose',
        };
      }
      // Also tint the source node producing the loop edge
      const sourceNode = rawNodes[sourceIndex];
      if (sourceNode) {
        sourceNode.data = {
          ...sourceNode.data,
          tone: 'rose',
          matchedLine: sourceNode.data.matchedLine ?? hop.matchedRule?.line ?? null,
        };
      }

      rawEdges.push({
        id: `edge-loop-${idx}`,
        sourceIndex,
        targetIndex,
        hop,
        isLoopback: true,
        isSelfLoop: sourceIndex === targetIndex,
      });
      return;
    }

    const parts = splitUrl(hop.outputUrl);
    let role: RouteNodeRole = 'HOP';
    let tone: RouteNodeTone = edgeTone;

    if (hop.kind === 'external') {
      role = 'EXTERNAL';
      tone = 'cyan';
    } else if (hop.kind === 'rewrite') {
      role = 'REWRITE';
      tone = 'emerald';
    } else if (hop.kind === 'passthrough') {
      role = 'ORIGIN';
      tone = 'emerald';
    } else if (hop.kind === 'max-hops') {
      role = 'LOOP';
      tone = 'rose';
    } else if (hop.kind === 'status') {
      role = 'FINAL';
      tone = hop.statusCode >= 400 ? 'rose' : hop.statusCode >= 300 ? 'amber' : 'emerald';
    } else if (idx === trace.hops.length - 1) {
      role = 'FINAL';
    }

    const nextIndex = rawNodes.length;
    rawNodes.push({
      id: `node-${nextIndex}`,
      type: 'routeNode',
      data: {
        url: hop.outputUrl,
        displayPath: parts.displayPath,
        host: parts.host,
        role,
        tone,
        statusCode: hop.statusCode,
        params: Object.entries(hop.params),
        matchedLine: hop.matchedRule?.line ?? null,
        isDark,
        onJumpToLine,
      },
    });

    rawEdges.push({
      id: `edge-${idx}`,
      sourceIndex,
      targetIndex: nextIndex,
      hop,
    });
  });

  // Clean snake layout: up to 4 nodes on first row (L->R), wrapping if >4 hops
  const MAX_PER_ROW = 4;
  const NODE_STEP_X = 312;
  const ROW_STEP_Y = 186;

  const nodes: RouteFlowNode[] = rawNodes.map((n, index) => {
    const row = Math.floor(index / MAX_PER_ROW);
    const colInRow = index % MAX_PER_ROW;
    const isReversedRow = row % 2 === 1;
    const col = isReversedRow ? MAX_PER_ROW - 1 - colInRow : colInRow;
    return {
      ...n,
      position: {
        x: col * NODE_STEP_X,
        y: row * ROW_STEP_Y,
      },
    };
  });

  const edges: RouteFlowEdge[] = rawEdges.map((e) => {
    const srcRow = Math.floor(e.sourceIndex / MAX_PER_ROW);
    const tgtRow = Math.floor(e.targetIndex / MAX_PER_ROW);
    const srcReversed = srcRow % 2 === 1;
    const isWrapEdge = !e.isLoopback && srcRow !== tgtRow;

    let sourceHandle = srcReversed ? 'left-out' : 'right-out';
    let targetHandle = srcReversed ? 'right-in' : 'left-in';

    if (e.isLoopback) {
      sourceHandle = 'bottom-out';
      targetHandle = 'bottom-in';
    } else if (isWrapEdge) {
      sourceHandle = 'bottom-out';
      targetHandle = 'top-in';
    }

    const tone = getEdgeTone(e.hop);
    const strokeColor = STROKE_HEX[tone];
    const label = e.isLoopback
      ? `LOOP ${e.hop.statusCode}`
      : e.hop.kind === 'rewrite'
        ? `${e.hop.statusCode} RW`
        : e.hop.kind === 'passthrough'
          ? '200 OK'
          : e.hop.kind === 'max-hops'
            ? 'MAX HOPS'
            : String(e.hop.statusCode);

    return {
      id: e.id,
      source: nodes[e.sourceIndex].id,
      target: nodes[e.targetIndex].id,
      sourceHandle,
      targetHandle,
      type: 'routeEdge',
      animated: tone === 'amber' || tone === 'rose' || tone === 'cyan',
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: strokeColor,
        width: 18,
        height: 18,
      },
      data: {
        label,
        line: e.hop.matchedRule?.line ?? null,
        tone,
        isLoopback: e.isLoopback,
        isSelfLoop: e.isSelfLoop,
        isWrapEdge,
        isDark,
        onJumpToLine,
      },
    };
  });

  return { nodes, edges };
}

function AutoFitOnTraceChange({
  signature,
  hasLoopEdge,
  hasSelfLoop,
  containerRef,
}: {
  signature: string;
  hasLoopEdge: boolean;
  hasSelfLoop: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { fitView } = useReactFlow();
  const padding = hasSelfLoop ? 0.42 : hasLoopEdge ? 0.34 : 0.28;

  useEffect(() => {
    const runFit = () => {
      fitView({ padding, maxZoom: 1.15, duration: 220 });
    };
    const id = requestAnimationFrame(runFit);

    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(id);
    }

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        fitView({ padding, maxZoom: 1.15, duration: 0 });
      });
    });
    observer.observe(el);

    return () => {
      cancelAnimationFrame(id);
      observer.disconnect();
    };
  }, [fitView, signature, padding, containerRef]);

  return null;
}

function HopGraphInner({ trace, theme, onJumpToLine }: HopGraphProps) {
  const isDark = theme === 'dark';
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { nodes, edges } = useMemo(
    () => buildGraph(trace, theme, onJumpToLine),
    [trace, theme, onJumpToLine],
  );

  const hasLoopEdge = useMemo(
    () => edges.some((e) => Boolean(e.data?.isSelfLoop || e.data?.isLoopback)),
    [edges],
  );
  const hasSelfLoop = useMemo(
    () => edges.some((e) => Boolean(e.data?.isSelfLoop)),
    [edges],
  );

  const fitPadding = hasSelfLoop ? 0.42 : hasLoopEdge ? 0.34 : 0.24;
  const fitOptions = useMemo(
    () => ({ padding: fitPadding, maxZoom: 1.1 }),
    [fitPadding],
  );

  const fitSignature = useMemo(
    () =>
      `${trace.initialUrl}|${trace.finalUrl}|${trace.outcome}|${trace.hops.length}|${trace.loopStartStep ?? -1}`,
    [trace],
  );

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-[280px] w-full overflow-hidden bg-white dark:bg-black"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        fitView
        fitViewOptions={fitOptions}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
        colorMode={isDark ? 'dark' : 'light'}
        style={{ backgroundColor: isDark ? '#000000' : '#ffffff' }}
        className="bg-white dark:bg-black"
      >
        <AutoFitOnTraceChange
          signature={fitSignature}
          hasLoopEdge={hasLoopEdge}
          hasSelfLoop={hasSelfLoop}
          containerRef={containerRef}
        />
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.25}
          color={isDark ? 'rgba(255,255,255,0.10)' : 'rgba(9,9,11,0.09)'}
        />
        <Controls
          position="bottom-left"
          showInteractive={false}
          fitViewOptions={fitOptions}
          className={`!m-2.5 !flex !flex-row !overflow-hidden !rounded-lg !border ${
            isDark
              ? '!border-[#1F1F23] !bg-[#111113] [&_button]:!border-b-0 [&_button]:!border-r [&_button]:!border-[#1F1F23] [&_button:last-child]:!border-r-0 [&_button]:!bg-[#111113] [&_button]:!text-[#A1A1AA] [&_button:hover]:!bg-[#0A0A0B] [&_button:hover]:!text-[#FAFAFA]'
              : '!border-[#E5E7EB] !bg-[#FFFFFF] [&_button]:!border-b-0 [&_button]:!border-r [&_button]:!border-[#E5E7EB] [&_button:last-child]:!border-r-0 [&_button]:!bg-[#FFFFFF] [&_button]:!text-[#52525B] [&_button:hover]:!bg-[#F9FAFB] [&_button:hover]:!text-[#09090B]'
          }`}
        />
      </ReactFlow>

      {/* Top-right summary pill */}
      <div
        className={`pointer-events-none absolute right-3 top-3 flex items-center gap-2 rounded-full border px-2.5 py-1 font-mono text-[10px] ${
          isDark
            ? 'border-[#1F1F23] bg-[#0A0A0B] text-[#A1A1AA]'
            : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#52525B]'
        }`}
      >
        <span>
          {nodes.length} {nodes.length === 1 ? 'node' : 'nodes'}
        </span>
        <span className="opacity-40">·</span>
        <span>
          {trace.hops.length} {trace.hops.length === 1 ? 'step' : 'steps'}
        </span>
        <span className="opacity-40">·</span>
        <span className={isDark ? 'text-[#FAFAFA]' : 'text-[#09090B]'}>
          {trace.durationMs.toFixed(2)}ms
        </span>
      </div>

      {/* Minimal Legend Overlay */}
      <div
        className={`pointer-events-none absolute left-3 top-3 hidden flex-wrap items-center gap-3 rounded-full border px-3 py-1 text-[10.5px] font-medium sm:flex ${
          isDark
            ? 'border-[#1F1F23] bg-[#0A0A0B] text-[#A1A1AA]'
            : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#52525B]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--status-warn)]" />
          Redirect
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--status-ok)]" />
          Rewrite / OK
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--status-info)]" />
          External
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--status-err)]" />
          Loop / Error
        </span>
      </div>
    </div>
  );
}

export function HopGraph(props: HopGraphProps) {
  return (
    <ReactFlowProvider>
      <HopGraphInner {...props} />
    </ReactFlowProvider>
  );
}
