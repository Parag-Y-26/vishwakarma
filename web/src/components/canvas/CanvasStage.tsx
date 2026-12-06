'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Layers,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  StepForward,
  Wand2,
} from 'lucide-react';
import { PHASE1_DEMO_STEPS } from '@/engine/demoPatches';
import { solveSceneLayout } from '@/engine/layoutSolver';
import {
  ensureFontsLoaded,
  measureSceneNodes,
} from '@/engine/pretextMeasurer';
import { useSceneStore } from '@/store/sceneStore';
import {
  AUTO_DECLUTTER_NODE_THRESHOLD,
  countUngroupedNodes,
} from '@/lib/canvasSubagents';
import {
  computeFloatingBarPosition,
  type CanvasViewportTransform,
  type NodeActionKind,
} from '@/lib/nodeChips';
import type {
  SceneLayout,
  SceneNode,
  SceneSnapshot,
  SurfaceType,
} from '@/types/scene';
import { FloatingActionBar } from '@/components/canvas/FloatingActionBar';
import { SvgViewport, type SvgViewportHandle } from '@/components/canvas/SvgViewport';
import {
  SurfaceHudOverlay,
  SurfaceSvgBody,
  useSurfaceController,
} from '@/components/canvas/surfaces/SurfaceDispatcher';

export interface CanvasStageProps {
  dshConnected?: boolean;
  actionsDisabled?: boolean;
  onNodeAction?: (action: NodeActionKind, node: SceneNode) => void;
  onRunSubagentPass?: (mode: 'critique' | 'declutter' | 'parallel') => void;
}

const MORPH_STEP_INTERVAL_MS = 1450;
const ZOOM_STEP_FACTOR = 1.25;
const ALL_SURFACES: readonly SurfaceType[] = [
  'graph',
  'simulation',
  'editorial',
  'stepper',
  'decision',
  'wireframe',
  'timeline',
  'whiteboard',
];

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

/**
 * Pure-SVG Living Canvas Stage orchestrating the 4-stage pipeline:
 * `ensureFontsLoaded` -> `measureSceneNodes` (Pretext) -> `solveSceneLayout` (ELK + d3)
 * -> `setMeasuredAndLayout` + `motion` 60fps spring primitives + `d3-zoom` camera fly-to.
 */
export function CanvasStage({
  dshConnected = false,
  actionsDisabled = false,
  onNodeAction,
  onRunSubagentPass,
}: CanvasStageProps) {
  const snapshot = useSceneStore((s) => s.snapshot);
  const history = useSceneStore((s) => s.history);
  const activeTurnIndex = useSceneStore((s) => s.activeTurnIndex);
  const focusRequestCount = useSceneStore((s) => s.focusRequestCount);
  const telemetry = useSceneStore((s) => s.telemetry);
  const lastError = useSceneStore((s) => s.lastError);
  const applyCanvasUpdate = useSceneStore((s) => s.applyCanvasUpdate);
  const setMeasuredAndLayout = useSceneStore((s) => s.setMeasuredAndLayout);
  const scrubToTurn = useSceneStore((s) => s.scrubToTurn);
  const selectNode = useSceneStore((s) => s.selectNode);
  const hoverNode = useSceneStore((s) => s.hoverNode);
  const resetScene = useSceneStore((s) => s.resetScene);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<SvgViewportHandle | null>(null);
  const hasAutoBootstrappedRef = useRef(false);
  const hasClearedDemoForDshRef = useRef(false);
  const hasInitialFitRef = useRef(false);
  const lastSurfaceFitRef = useRef<SurfaceType>('graph');
  const lastFocusedKeyRef = useRef('');
  const pipelineVersionRef = useRef(0);
  const solvedTurnsRef = useRef<Map<number, string>>(new Map());
  const lastResolvedSignatureRef = useRef<string | null>(null);

  const surfaceController = useSurfaceController(snapshot);

  const [viewportTransform, setViewportTransform] = useState<CanvasViewportTransform>({
    x: 0,
    y: 0,
    k: 1,
  });
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [isPlayingMorph, setIsPlayingMorph] = useState(false);
  const [isLayoutPending, setIsLayoutPending] = useState(false);
  const [pipelineError, setPipelineError] = useState<string | null>(null);

  const zoomScale = viewportTransform.k;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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

  // 3. Fit initial layout, re-fit on surface change, or smoothly flyTo focused nodes.
  const focusedKey = `${snapshot.selection.focusedNodeIds.join('|')}:${focusRequestCount}`;
  const isCurrentLayoutResolved =
    snapshot.activeSurface !== 'graph' ||
    (snapshot.nodeOrder.length > 0 &&
      !isLayoutPending &&
      solvedTurnsRef.current.get(activeTurnIndex) === geometrySignature &&
      hasCompleteMeasuredAndLayout(snapshot));

  useEffect(() => {
    if (!isCurrentLayoutResolved) return;
    if (Object.keys(surfaceController.fitLayout.nodes).length === 0) return;

    const rafId = requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;

      if (!hasInitialFitRef.current || lastSurfaceFitRef.current !== snapshot.activeSurface) {
        hasInitialFitRef.current = true;
        lastSurfaceFitRef.current = snapshot.activeSurface;
        lastFocusedKeyRef.current = focusedKey;
        viewport.fitToContent(surfaceController.fitLayout);
        return;
      }

      if (
        snapshot.activeSurface === 'graph' &&
        snapshot.selection.focusedNodeIds.length > 0 &&
        focusedKey !== lastFocusedKeyRef.current
      ) {
        const hasValidTarget = snapshot.selection.focusedNodeIds.some(
          (id) => snapshot.layout.nodes[id] !== undefined,
        );
        if (hasValidTarget) {
          lastFocusedKeyRef.current = focusedKey;
          viewport.flyTo(snapshot.selection.focusedNodeIds, snapshot.layout);
        }
      } else if (snapshot.selection.focusedNodeIds.length === 0) {
        lastFocusedKeyRef.current = focusedKey;
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [
    isCurrentLayoutResolved,
    focusedKey,
    snapshot.activeSurface,
    snapshot.layout,
    surfaceController.fitLayout,
    snapshot.selection.focusedNodeIds,
  ]);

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
  const primarySelectedId =
    snapshot.selection.selectedNodeIds[snapshot.selection.selectedNodeIds.length - 1] ?? null;
  const selectedNode = primarySelectedId ? snapshot.nodes[primarySelectedId] : undefined;
  const selectedPositioned =
    snapshot.activeSurface === 'graph' && primarySelectedId
      ? snapshot.layout.nodes[primarySelectedId]
      : undefined;
  const floatingBarPosition =
    selectedNode && selectedPositioned
      ? computeFloatingBarPosition({
          node: selectedPositioned,
          transform: viewportTransform,
          container: stageSize,
        })
      : null;

  return (
    <div ref={stageRef} className="relative flex-1 w-full h-full min-h-[540px] select-none">
      {/* Pure-SVG Viewport (100% standalone exportable across all 8 surfaces, zero foreignObject) */}
      <div className="absolute inset-0">
        <SvgViewport
          ref={viewportRef}
          svgId="vishwakarma-canvas-svg"
          layout={surfaceController.fitLayout}
          onBackgroundClick={() => selectNode(null)}
          onTransformChange={setViewportTransform}
        >
          <SurfaceSvgBody
            snapshot={snapshot}
            controller={surfaceController}
            selectedSet={selectedSet}
            focusedSet={focusedSet}
            onSelectNode={selectNode}
            onHoverNode={hoverNode}
          />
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

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          {/* Interactive 8-Surface Carry-Over Switcher */}
          <div
            className="hidden md:flex items-center gap-1 px-2 py-1 m3-pill shadow-sm"
            style={{
              background: 'rgba(255, 255, 255, 0.94)',
              border: '1px solid rgba(113, 54, 0, 0.16)',
              backdropFilter: 'blur(8px)',
            }}
            role="group"
            aria-label="Canvas surface selector"
          >
            {ALL_SURFACES.map((surface) => {
              const active = snapshot.activeSurface === surface;
              return (
                <button
                  key={surface}
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => {
                    if (active) return;
                    applyCanvasUpdate({
                      action: 'switch_surface',
                      surface,
                      reason: `Switched view to ${surface}`,
                      carryOverIds: snapshot.nodeOrder,
                    });
                  }}
                  className="px-2 py-0.5 text-[10.5px] font-medium m3-pill capitalize transition-colors"
                  style={
                    active
                      ? { background: 'var(--espresso)', color: 'var(--cream)' }
                      : { background: 'transparent', color: 'var(--cocoa)' }
                  }
                >
                  {surface}
                </button>
              );
            })}
          </div>

          {snapshot.nodeOrder.length > 0 && onRunSubagentPass && (
            <div
              className="flex items-center gap-1 px-2 py-1 m3-pill shadow-sm"
              style={{
                background: 'rgba(255, 255, 255, 0.94)',
                border: '1px solid rgba(113, 54, 0, 0.16)',
                backdropFilter: 'blur(8px)',
              }}
            >
              <button
                type="button"
                disabled={actionsDisabled}
                onClick={() => onRunSubagentPass('critique')}
                className="px-2.5 py-0.5 text-[11px] font-medium m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-85 disabled:opacity-50"
                style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                title="Run Critique Subagent to draw burnt-amber warning circles"
              >
                <Wand2 className="w-3 h-3" />
                <span>Critique</span>
              </button>
              {(() => {
                const ungroupedCount = countUngroupedNodes(snapshot);
                const needsDeclutter = ungroupedCount > AUTO_DECLUTTER_NODE_THRESHOLD;
                if (!needsDeclutter && snapshot.nodeOrder.length < 4) return null;
                return (
                  <button
                    type="button"
                    disabled={actionsDisabled}
                    onClick={() => onRunSubagentPass(needsDeclutter ? 'parallel' : 'declutter')}
                    className="px-2.5 py-0.5 text-[11px] font-medium m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-85 disabled:opacity-50"
                    style={
                      needsDeclutter
                        ? { background: '#C05800', color: '#FDFBD4' }
                        : { background: 'var(--tonal)', color: 'var(--espresso)' }
                    }
                    title={
                      needsDeclutter
                        ? `${ungroupedCount} ungrouped nodes (>12) — run parallel Declutter + Critique subagents`
                        : 'Cluster related nodes into semantic groups'
                    }
                  >
                    <Layers className="w-3 h-3" />
                    <span>{needsDeclutter ? `Declutter (${ungroupedCount})` : 'Declutter'}</span>
                  </button>
                );
              })()}
            </div>
          )}

          {activeStepMeta && (
            <div
              className="hidden xl:flex items-center gap-2 px-3 py-1.5 m3-pill text-xs"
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

      {/* Anchored Material 3 Node Action Bar (Explain · Expand · Critique · Ask) */}
      {selectedNode && onNodeAction && (
        <FloatingActionBar
          node={selectedNode}
          position={floatingBarPosition}
          hasSurfaceHud={
            snapshot.activeSurface !== 'graph' && snapshot.activeSurface !== 'editorial'
          }
          disabled={actionsDisabled}
          onAction={onNodeAction}
          onClearSelection={() => selectNode(null)}
        />
      )}

      {/* Surface-specific interactive controls kept outside <svg> */}
      <div className="pointer-events-none absolute bottom-16 left-3 right-3 z-10 flex justify-center">
        <SurfaceHudOverlay snapshot={snapshot} controller={surfaceController} />
      </div>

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
            onClick={() => viewportRef.current?.fitToContent(surfaceController.fitLayout)}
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
