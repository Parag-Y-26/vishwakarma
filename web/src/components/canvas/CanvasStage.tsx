'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  StepForward,
} from 'lucide-react';
import { motion } from 'motion/react';
import { PHASE1_DEMO_STEPS } from '@/engine/demoPatches';
import { solveSceneLayout } from '@/engine/layoutSolver';
import {
  ensureFontsLoaded,
  measureEdgePill,
  measureSceneNodes,
} from '@/engine/pretextMeasurer';
import { useSceneStore } from '@/store/sceneStore';
import type {
  PositionedGroup,
  PositionedNode,
  SceneAnnotation,
  SceneLayout,
  SceneSnapshot,
} from '@/types/scene';
import { SvgViewport, type SvgViewportHandle } from '@/components/canvas/SvgViewport';
import { SvgEdgeLayer } from '@/components/canvas/primitives/SvgEdgeLayer';
import { SvgNodeCard } from '@/components/canvas/primitives/SvgNodeCard';

export interface CanvasStageProps {
  dshConnected?: boolean;
}

const MORPH_STEP_INTERVAL_MS = 1450;
const ZOOM_STEP_FACTOR = 1.25;
const ANNOTATION_AMBER = '#C05800';
const MAX_ANNOTATION_NOTE_CHARS = 54;

/**
 * Computes a deterministic structural key over nodes, edges, groups, and active surface
 * so layout re-solves only when geometry-affecting inputs change.
 */
export function computeGeometrySignature(snapshot: SceneSnapshot): string {
  const nodeEntries = snapshot.nodeOrder.flatMap((id) => {
    const node = snapshot.nodes[id];
    if (!node) return [];
    return [[id, node.label, node.subtitle ?? '', node.kind, node.groupId ?? '']];
  });

  const edgeEntries = snapshot.edgeOrder.flatMap((id) => {
    const edge = snapshot.edges[id];
    if (!edge) return [];
    return [
      [
        id,
        edge.source,
        edge.target,
        edge.label ?? '',
        edge.status ?? '',
        edge.dashed ? 1 : 0,
      ],
    ];
  });

  const groupEntries = Object.keys(snapshot.groups)
    .sort()
    .map((id) => {
      const group = snapshot.groups[id];
      return [
        group.id,
        group.label,
        group.nodeIds,
        group.parentGroupId ?? '',
        group.status ?? '',
      ];
    });

  return JSON.stringify({
    surface: snapshot.activeSurface,
    nodes: nodeEntries,
    edges: edgeEntries,
    groups: groupEntries,
  });
}

/**
 * Checks that every active node in `nodeOrder` has both Pretext metrics and ELK layout coordinates.
 */
export function hasCompleteMeasuredAndLayout(snapshot: SceneSnapshot): boolean {
  for (const nodeId of snapshot.nodeOrder) {
    if (!snapshot.nodes[nodeId]) continue;
    if (!snapshot.measured[nodeId] || !snapshot.layout.nodes[nodeId]) {
      return false;
    }
  }
  return true;
}

function isValidBox(box: PositionedNode | PositionedGroup | undefined): box is PositionedNode | PositionedGroup {
  return (
    box !== undefined &&
    Number.isFinite(box.x) &&
    Number.isFinite(box.y) &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height) &&
    box.width > 0 &&
    box.height > 0
  );
}

function formatAnnotationNote(note: string | undefined): string {
  const trimmed = note?.trim() ?? '';
  if (trimmed.length <= MAX_ANNOTATION_NOTE_CHARS) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_ANNOTATION_NOTE_CHARS - 1)}…`;
}

function SvgAnnotationLayer({
  annotations,
  layout,
}: {
  annotations: SceneAnnotation[];
  layout: SceneLayout;
}) {
  if (annotations.length === 0) {
    return null;
  }

  return (
    <g data-layer="annotations" pointerEvents="none" style={{ userSelect: 'none' }}>
      {annotations.map((ann) => {
        const targetBox = layout.nodes[ann.targetId] ?? layout.groups?.[ann.targetId];
        if (!isValidBox(targetBox)) {
          return null;
        }

        const strokeColor = ann.color?.trim() ? ann.color.trim() : ANNOTATION_AMBER;
        const cx = targetBox.x + targetBox.width / 2;
        const cy = targetBox.y + targetBox.height / 2;
        const displayNote = formatAnnotationNote(ann.note);
        const pillMeasure = displayNote ? measureEdgePill(displayNote) : null;
        const notePillY =
          ann.style === 'arrow'
            ? targetBox.y - 34
            : targetBox.y + targetBox.height + 24;

        return (
          <g key={ann.id} data-annotation-id={ann.id} data-annotation-style={ann.style}>
            {ann.style === 'circle' && (
              <>
                <motion.ellipse
                  cx={cx}
                  cy={cy}
                  rx={targetBox.width / 2 + 13}
                  ry={targetBox.height / 2 + 11}
                  transform={`rotate(-1.5 ${cx} ${cy})`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={5}
                  strokeOpacity={0.16}
                  initial={{ opacity: 0.45 }}
                  animate={{ opacity: [0.45, 0.9, 0.45] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                />
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={targetBox.width / 2 + 11}
                  ry={targetBox.height / 2 + 9}
                  transform={`rotate(-1.5 ${cx} ${cy})`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={2}
                  strokeDasharray="7 4"
                  strokeLinecap="round"
                />
                <circle
                  cx={targetBox.x + targetBox.width + 6}
                  cy={targetBox.y + 4}
                  r={8}
                  fill={strokeColor}
                />
                <text
                  x={targetBox.x + targetBox.width + 6}
                  y={targetBox.y + 7.5}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                  fill="#FDFBD4"
                >
                  !
                </text>
              </>
            )}

            {ann.style === 'underline' && (
              <motion.path
                d={`M ${targetBox.x + 6} ${targetBox.y + targetBox.height + 7} Q ${cx} ${targetBox.y + targetBox.height + 13} ${targetBox.x + targetBox.width - 6} ${targetBox.y + targetBox.height + 7}`}
                fill="none"
                stroke={strokeColor}
                strokeWidth={2.4}
                strokeLinecap="round"
                initial={{ opacity: 0.65 }}
                animate={{ opacity: [0.65, 1, 0.65] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              />
            )}

            {ann.style === 'arrow' && (
              <g>
                <path
                  d={`M ${targetBox.x - 24} ${targetBox.y - 22} Q ${targetBox.x - 6} ${targetBox.y - 18} ${targetBox.x + 8} ${targetBox.y - 4}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                <path
                  d={`M ${targetBox.x + 2} ${targetBox.y - 8} L ${targetBox.x + 10} ${targetBox.y - 2} L ${targetBox.x + 9} ${targetBox.y - 11} Z`}
                  fill={strokeColor}
                />
              </g>
            )}

            {displayNote && pillMeasure && (
              <g>
                <rect
                  x={cx - pillMeasure.width / 2}
                  y={notePillY - pillMeasure.height / 2}
                  width={pillMeasure.width}
                  height={pillMeasure.height}
                  rx={pillMeasure.height / 2}
                  fill="#FDFBD4"
                  stroke={strokeColor}
                  strokeWidth={1.2}
                />
                <text
                  x={cx}
                  y={notePillY + 3.4}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={500}
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                  fill={strokeColor}
                  textRendering="geometricPrecision"
                >
                  {displayNote}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

/**
 * Pure-SVG Living Canvas Stage orchestrating the 4-stage pipeline:
 * `ensureFontsLoaded` -> `measureSceneNodes` (Pretext) -> `solveSceneLayout` (ELK + d3)
 * -> `setMeasuredAndLayout` + `motion` 60fps spring primitives + `d3-zoom` camera fly-to.
 */
export function CanvasStage({ dshConnected = false }: CanvasStageProps) {
  const snapshot = useSceneStore((s) => s.snapshot);
  const history = useSceneStore((s) => s.history);
  const activeTurnIndex = useSceneStore((s) => s.activeTurnIndex);
  const telemetry = useSceneStore((s) => s.telemetry);
  const lastError = useSceneStore((s) => s.lastError);
  const applyCanvasUpdate = useSceneStore((s) => s.applyCanvasUpdate);
  const setMeasuredAndLayout = useSceneStore((s) => s.setMeasuredAndLayout);
  const scrubToTurn = useSceneStore((s) => s.scrubToTurn);
  const selectNode = useSceneStore((s) => s.selectNode);
  const hoverNode = useSceneStore((s) => s.hoverNode);
  const resetScene = useSceneStore((s) => s.resetScene);

  const viewportRef = useRef<SvgViewportHandle | null>(null);
  const hasAutoBootstrappedRef = useRef(false);
  const hasClearedDemoForDshRef = useRef(false);
  const hasInitialFitRef = useRef(false);
  const lastFocusedKeyRef = useRef('');
  const pipelineVersionRef = useRef(0);
  const solvedTurnsRef = useRef<Map<number, string>>(new Map());
  const lastResolvedSignatureRef = useRef<string | null>(null);

  const [zoomScale, setZoomScale] = useState(1);
  const [isPlayingMorph, setIsPlayingMorph] = useState(false);
  const [isLayoutPending, setIsLayoutPending] = useState(false);
  const [pipelineError, setPipelineError] = useState<string | null>(null);

  const geometrySignature = useMemo(() => computeGeometrySignature(snapshot), [snapshot]);
  const needsLayout =
    snapshot.nodeOrder.length > 0 && !hasCompleteMeasuredAndLayout(snapshot);

  // 1. Auto-load Step 1 of PHASE1_DEMO_STEPS on initial mount when the scene is empty.
  useEffect(() => {
    if (hasAutoBootstrappedRef.current) return;
    hasAutoBootstrappedRef.current = true;
    const current = useSceneStore.getState();
    if (!dshConnected && current.snapshot.nodeOrder.length === 0 && current.history.length <= 1) {
      current.applyCanvasUpdate(PHASE1_DEMO_STEPS[0].update);
    }
  }, [dshConnected]);

  useEffect(() => {
    if (!dshConnected || hasClearedDemoForDshRef.current) return;
    hasClearedDemoForDshRef.current = true;
    hasInitialFitRef.current = false;
    solvedTurnsRef.current.clear();
    lastResolvedSignatureRef.current = null;
    resetScene('graph');
  }, [dshConnected, resetScene]);

  // 2. Run the 4-stage measurement-before-layout pipeline with async cancellation guards.
  useEffect(() => {
    const currentSnapshot = useSceneStore.getState().snapshot;

    if (currentSnapshot.nodeOrder.length === 0) {
      solvedTurnsRef.current.clear();
      lastResolvedSignatureRef.current = null;
      setIsLayoutPending(false);
      if (
        Object.keys(currentSnapshot.layout.nodes).length > 0 ||
        currentSnapshot.layout.edges.length > 0
      ) {
        setMeasuredAndLayout({}, { nodes: {}, edges: [], groups: {} });
      }
      return;
    }

    const complete = hasCompleteMeasuredAndLayout(currentSnapshot);
    if (
      complete &&
      (solvedTurnsRef.current.get(activeTurnIndex) === geometrySignature ||
        lastResolvedSignatureRef.current === geometrySignature)
    ) {
      solvedTurnsRef.current.set(activeTurnIndex, geometrySignature);
      setIsLayoutPending(false);
      return;
    }

    const runVersion = ++pipelineVersionRef.current;
    let cancelled = false;
    setIsLayoutPending(true);
    setPipelineError(null);

    const targetNodes = currentSnapshot.nodes;
    const targetNodeOrder = currentSnapshot.nodeOrder;
    const targetEdges = currentSnapshot.edges;
    const targetEdgeOrder = currentSnapshot.edgeOrder;
    const targetGroups = currentSnapshot.groups;

    void (async () => {
      try {
        await ensureFontsLoaded();
        if (cancelled || runVersion !== pipelineVersionRef.current) return;

        const measured = measureSceneNodes(targetNodes);
        const layout = await solveSceneLayout({
          nodes: targetNodes,
          nodeOrder: targetNodeOrder,
          edges: targetEdges,
          edgeOrder: targetEdgeOrder,
          groups: targetGroups,
          measured,
        });
        if (cancelled || runVersion !== pipelineVersionRef.current) return;

        solvedTurnsRef.current.set(activeTurnIndex, geometrySignature);
        lastResolvedSignatureRef.current = geometrySignature;
        setMeasuredAndLayout(measured, layout);
        setIsLayoutPending(false);
      } catch (err) {
        if (cancelled || runVersion !== pipelineVersionRef.current) return;
        setIsLayoutPending(false);
        setPipelineError(
          err instanceof Error ? err.message : 'Failed to compute SVG scene layout.',
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [geometrySignature, activeTurnIndex, needsLayout, setMeasuredAndLayout]);

  // 3. Fit initial layout or smoothly flyTo focused nodes after layout settles.
  const focusedKey = snapshot.selection.focusedNodeIds.join('|');
  const isCurrentLayoutResolved =
    snapshot.nodeOrder.length > 0 &&
    !isLayoutPending &&
    solvedTurnsRef.current.get(activeTurnIndex) === geometrySignature &&
    hasCompleteMeasuredAndLayout(snapshot);

  useEffect(() => {
    if (!isCurrentLayoutResolved) return;
    if (Object.keys(snapshot.layout.nodes).length === 0) return;

    const rafId = requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;

      if (!hasInitialFitRef.current) {
        hasInitialFitRef.current = true;
        lastFocusedKeyRef.current = focusedKey;
        viewport.fitToContent(snapshot.layout);
        return;
      }

      if (snapshot.selection.focusedNodeIds.length > 0 && focusedKey !== lastFocusedKeyRef.current) {
        const hasValidTarget = snapshot.selection.focusedNodeIds.some(
          (id) => snapshot.layout.nodes[id] !== undefined,
        );
        if (hasValidTarget) {
          lastFocusedKeyRef.current = focusedKey;
          viewport.flyTo(snapshot.selection.focusedNodeIds, snapshot.layout);
        }
      } else if (snapshot.selection.focusedNodeIds.length === 0) {
        lastFocusedKeyRef.current = '';
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [isCurrentLayoutResolved, focusedKey, snapshot.layout, snapshot.selection.focusedNodeIds]);

  const advanceOneDemoStep = useCallback((): boolean => {
    if (dshConnected) return false;
    if (activeTurnIndex < history.length - 1) {
      scrubToTurn(activeTurnIndex + 1);
      return true;
    }
    if (activeTurnIndex < PHASE1_DEMO_STEPS.length) {
      const result = applyCanvasUpdate(PHASE1_DEMO_STEPS[activeTurnIndex].update);
      return result.ok;
    }
    return false;
  }, [activeTurnIndex, history.length, scrubToTurn, applyCanvasUpdate, dshConnected]);

  // 4. Play Morph timer advancing smoothly across turns / PHASE1_DEMO_STEPS.
  useEffect(() => {
    if (!isPlayingMorph) return;

    const timer = setTimeout(() => {
      const advanced = advanceOneDemoStep();
      if (!advanced) {
        setIsPlayingMorph(false);
      }
    }, MORPH_STEP_INTERVAL_MS);

    return () => clearTimeout(timer);
  }, [isPlayingMorph, advanceOneDemoStep]);

  const handleTogglePlayMorph = () => {
    if (dshConnected) return;
    if (isPlayingMorph) {
      setIsPlayingMorph(false);
      return;
    }
    const atEnd =
      activeTurnIndex >= PHASE1_DEMO_STEPS.length && activeTurnIndex >= history.length - 1;
    if (atEnd) {
      if (history.length > 1) {
        scrubToTurn(1);
      } else {
        applyCanvasUpdate(PHASE1_DEMO_STEPS[0].update);
      }
    }
    setIsPlayingMorph(true);
  };

  const handleNextPatch = () => {
    setIsPlayingMorph(false);
    advanceOneDemoStep();
  };

  const handleReset = () => {
    setIsPlayingMorph(false);
    setPipelineError(null);
    hasInitialFitRef.current = false;
    lastFocusedKeyRef.current = '';
    solvedTurnsRef.current.clear();
    lastResolvedSignatureRef.current = null;
    resetScene('graph');
    if (!dshConnected) applyCanvasUpdate(PHASE1_DEMO_STEPS[0].update);
  };

  const handleSelectTurnPill = (turnIdx: number) => {
    setIsPlayingMorph(false);
    if (turnIdx < history.length) {
      scrubToTurn(turnIdx);
      return;
    }
    const startIdx = Math.max(0, history.length - 1);
    const endIdx = Math.min(turnIdx, PHASE1_DEMO_STEPS.length);
    for (let i = startIdx; i < endIdx; i += 1) {
      applyCanvasUpdate(PHASE1_DEMO_STEPS[i].update);
    }
  };

  const selectedSet = useMemo(
    () => new Set(snapshot.selection.selectedNodeIds),
    [snapshot.selection.selectedNodeIds],
  );
  const focusedSet = useMemo(
    () => new Set(snapshot.selection.focusedNodeIds),
    [snapshot.selection.focusedNodeIds],
  );

  const totalStepPills = dshConnected
    ? Math.max(0, history.length - 1)
    : Math.max(history.length - 1, PHASE1_DEMO_STEPS.length);
  const canAdvanceNext = !dshConnected && (
    activeTurnIndex < history.length - 1 || activeTurnIndex < PHASE1_DEMO_STEPS.length
  );
  const activeStepMeta = !dshConnected &&
    activeTurnIndex >= 1 && activeTurnIndex <= PHASE1_DEMO_STEPS.length
      ? PHASE1_DEMO_STEPS[activeTurnIndex - 1]
      : undefined;
  const activeErrorMessage = pipelineError ?? lastError;

  return (
    <div className="relative flex-1 w-full h-full min-h-[540px] select-none">
      {/* Pure-SVG Viewport (100% standalone exportable, zero foreignObject) */}
      <div className="absolute inset-0">
        <SvgViewport
          ref={viewportRef}
          svgId="vishwakarma-canvas-svg"
          layout={snapshot.layout}
          onBackgroundClick={() => selectNode(null)}
          onZoomChange={setZoomScale}
        >
          <SvgEdgeLayer
            edges={snapshot.layout.edges}
            groups={snapshot.layout.groups}
            selectedNodeIds={snapshot.selection.selectedNodeIds}
            hoveredNodeId={snapshot.selection.hoveredNodeId}
          />

          <g data-layer="nodes">
            {snapshot.nodeOrder.map((nodeId) => {
              const node = snapshot.nodes[nodeId];
              const positioned = snapshot.layout.nodes[nodeId];
              const measured = snapshot.measured[nodeId];
              if (!node || !positioned || !measured) {
                return null;
              }
              return (
                <SvgNodeCard
                  key={node.id}
                  node={node}
                  positioned={positioned}
                  measured={measured}
                  selected={selectedSet.has(node.id)}
                  hovered={snapshot.selection.hoveredNodeId === node.id}
                  focused={focusedSet.has(node.id)}
                  onSelect={selectNode}
                  onHoverChange={hoverNode}
                />
              );
            })}
          </g>

          <SvgAnnotationLayer annotations={snapshot.annotations} layout={snapshot.layout} />
        </SvgViewport>
      </div>

      {/* Top Floating Chocolate Truffle HUD: Phase 1 Demo Morph Controls */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
        {!dshConnected && (
        <div
          className="pointer-events-auto flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 m3-pill shadow-sm"
          style={{
            background: 'rgba(255, 255, 255, 0.94)',
            border: '1px solid rgba(113, 54, 0, 0.16)',
            backdropFilter: 'blur(8px)',
          }}
        >
          <button
            type="button"
            onClick={handleTogglePlayMorph}
            className="px-2.5 py-1 text-xs font-semibold m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-90"
            style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
          >
            {isPlayingMorph ? (
              <>
                <Pause className="w-3 h-3" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3" />
                <span>Play Morph</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleNextPatch}
            disabled={!canAdvanceNext}
            className="px-2.5 py-1 text-xs font-medium m3-pill inline-flex items-center gap-1 transition-opacity disabled:opacity-40 hover:opacity-85"
            style={{
              background: 'var(--tonal)',
              color: 'var(--espresso)',
            }}
          >
            <StepForward className="w-3 h-3 text-cocoa" />
            <span>Next Patch</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="px-2.5 py-1 text-xs font-medium m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-85"
            style={{
              background: '#FFFFFF',
              color: 'var(--cocoa)',
              border: '1px solid rgba(113, 54, 0, 0.16)',
            }}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>

          <span
            className="h-4 w-px mx-0.5"
            style={{ background: 'rgba(113, 54, 0, 0.16)' }}
            aria-hidden="true"
          />

          <div className="flex items-center gap-1" role="group" aria-label="Turn history pills">
            {Array.from({ length: totalStepPills }, (_, idx) => {
              const turnIdx = idx + 1;
              const isRecorded = turnIdx < history.length;
              const isActive = turnIdx === activeTurnIndex;
              const stepInfo = PHASE1_DEMO_STEPS[idx];
              const titleText = stepInfo
                ? isRecorded
                  ? stepInfo.title
                  : `Apply ${stepInfo.title}`
                : `Turn ${turnIdx}`;

              return (
                <button
                  key={`turn-pill-${turnIdx}`}
                  type="button"
                  onClick={() => handleSelectTurnPill(turnIdx)}
                  title={titleText}
                  className="px-2.5 py-1 text-[11px] font-mono font-semibold m3-pill transition-colors"
                  style={
                    isActive
                      ? { background: 'var(--amber)', color: 'var(--cream)' }
                      : isRecorded
                        ? { background: 'var(--amber-soft)', color: 'var(--amber)' }
                        : {
                            background: 'transparent',
                            color: 'var(--cocoa)',
                            border: '1px dashed rgba(113, 54, 0, 0.28)',
                          }
                  }
                >
                  T{turnIdx}
                </button>
              );
            })}
          </div>
        </div>
        )}

        {activeStepMeta && (
          <div
            className="pointer-events-auto hidden xl:flex items-center gap-2 px-3 py-1.5 m3-pill text-xs"
            style={{
              background: 'rgba(253, 251, 212, 0.92)',
              border: '1px solid rgba(113, 54, 0, 0.14)',
              color: 'var(--espresso)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: 'var(--amber)' }}
            />
            <span className="font-medium truncate max-w-[260px]">{activeStepMeta.title}</span>
          </div>
        )}
      </div>

      {/* Live dsh Empty Canvas Hint */}
      {dshConnected && snapshot.nodeOrder.length === 0 && !isLayoutPending && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
          <div
            className="px-4 py-2.5 m3-card text-center max-w-sm shadow-sm"
            style={{
              background: 'rgba(255, 255, 255, 0.92)',
              border: '1px solid rgba(113, 54, 0, 0.14)',
              backdropFilter: 'blur(6px)',
            }}
          >
            <p className="text-xs font-semibold text-espresso">
              Connected to DeepSeek Harness
            </p>
            <p className="text-[11px] text-cocoa mt-0.5">
              Ask in chat to draft a living canvas, or upload an image for Unlimited-SVG.
            </p>
          </div>
        </div>
      )}

      {/* Non-fatal Error Banner */}
      {activeErrorMessage && (
        <div
          role="alert"
          className="absolute top-16 left-3 z-10 flex items-center gap-2 px-3 py-1.5 m3-pill text-xs font-medium"
          style={{
            background: '#FFFFFF',
            color: 'var(--amber)',
            border: '1.5px solid var(--amber)',
          }}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{activeErrorMessage}</span>
        </div>
      )}

      {/* Bottom Floating Chocolate Truffle HUD Strip */}
      <div
        className="absolute bottom-3 left-3 right-3 z-10 px-3.5 py-2 m3-pill flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm"
        style={{
          background: 'rgba(253, 251, 212, 0.92)',
          border: '1px solid rgba(113, 54, 0, 0.14)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-medium text-espresso">
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: dshConnected ? 'var(--espresso)' : 'var(--amber)' }}
            />
            <span className="font-mono text-[11px]">
              dsh: {dshConnected ? 'connected' : 'standby'}
            </span>
          </span>

          <span
            className="h-3.5 w-px"
            style={{ background: 'rgba(113, 54, 0, 0.18)' }}
            aria-hidden="true"
          />

          <span className="font-mono text-[11px] text-cocoa">
            {snapshot.nodeOrder.length} {snapshot.nodeOrder.length === 1 ? 'node' : 'nodes'} ·{' '}
            {snapshot.edgeOrder.length} {snapshot.edgeOrder.length === 1 ? 'edge' : 'edges'}
          </span>

          {telemetry.activeTool && (
            <span
              className="px-2 py-0.5 text-[10.5px] font-mono font-medium m3-pill"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              tool: {telemetry.activeTool}
            </span>
          )}

          {telemetry.activeSubagents.length > 0 && (
            <span
              className="px-2 py-0.5 text-[10.5px] font-mono font-medium m3-pill"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              subagents: {telemetry.activeSubagents.length}
            </span>
          )}

          {isLayoutPending && (
            <span className="font-mono text-[11px] text-amberInk">solving…</span>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => viewportRef.current?.zoomBy(1 / ZOOM_STEP_FACTOR)}
            aria-label="Zoom out"
            className="w-7 h-7 m3-pill flex items-center justify-center transition-colors hover:opacity-80"
            style={{ background: '#FFFFFF', color: 'var(--espresso)', border: '1px solid rgba(113, 54, 0, 0.14)' }}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => viewportRef.current?.resetZoom()}
            aria-label="Reset zoom to 100%"
            title="Reset zoom to 100%"
            className="px-2.5 h-7 m3-pill font-mono text-[11px] font-semibold transition-colors hover:opacity-80"
            style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
          >
            {Math.round(zoomScale * 100)}%
          </button>

          <button
            type="button"
            onClick={() => viewportRef.current?.zoomBy(ZOOM_STEP_FACTOR)}
            aria-label="Zoom in"
            className="w-7 h-7 m3-pill flex items-center justify-center transition-colors hover:opacity-80"
            style={{ background: '#FFFFFF', color: 'var(--espresso)', border: '1px solid rgba(113, 54, 0, 0.14)' }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => viewportRef.current?.fitToContent()}
            className="px-2.5 h-7 m3-pill text-[11px] font-semibold inline-flex items-center gap-1 transition-opacity hover:opacity-90"
            style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default CanvasStage;
