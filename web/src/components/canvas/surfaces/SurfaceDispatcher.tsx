'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildDecisionSpec, evaluateDecisionMatrix } from '@/engine/surfaces/decisionEngine';
import { buildEditorialLayout } from '@/engine/surfaces/editorialEngine';
import { buildSimulationSpec, evaluateSimulation } from '@/engine/surfaces/simulationEngine';
import { buildStepperSpec } from '@/engine/surfaces/stepperEngine';
import {
  buildTimelineSpec,
  evaluateTimelineWithRisk,
  nextMilestoneStatus,
} from '@/engine/surfaces/timelineEngine';
import {
  buildWhiteboardScene,
  type WhiteboardInkStroke,
} from '@/engine/surfaces/whiteboardEngine';
import {
  buildWireframeScene,
  type WireframeLayoutVariant,
  type WireframeViewport,
} from '@/engine/surfaces/wireframeEngine';
import { InkAnnotationLayer } from '@/components/canvas/primitives/InkAnnotationLayer';
import { SvgEdgeLayer } from '@/components/canvas/primitives/SvgEdgeLayer';
import { SvgNodeCard } from '@/components/canvas/primitives/SvgNodeCard';
import { DecisionHudControls, DecisionSvgLayer } from '@/components/canvas/surfaces/DecisionSurface';
import { EditorialSvgLayer } from '@/components/canvas/surfaces/EditorialSurface';
import { SimulationHudControls, SimulationSvgLayer } from '@/components/canvas/surfaces/SimulationSurface';
import { StepperHudControls, StepperSvgLayer } from '@/components/canvas/surfaces/StepperSurface';
import { TimelineHudControls, TimelineSvgLayer } from '@/components/canvas/surfaces/TimelineSurface';
import { WhiteboardHudControls, WhiteboardSvgLayer } from '@/components/canvas/surfaces/WhiteboardSurface';
import { WireframeHudControls, WireframeSvgLayer } from '@/components/canvas/surfaces/WireframeSurface';
import type { NodeStatus, SceneLayout, SceneSnapshot } from '@/types/scene';

const DECISION_PLOT_BOX = { x: 48, y: 74, width: 420, height: 320 } as const;

function makeSurfaceFitLayout(width: number, height: number, x = 0, y = 0): SceneLayout {
  return {
    nodes: {
      __surface_bounds: { id: '__surface_bounds', x, y, width, height },
    },
    edges: [],
    groups: {},
  };
}

/**
 * Manages surface-local interactive controls (simulation sliders, stepper playback,
 * decision weights, wireframe swaps, timeline risk toggles, and whiteboard ink) cleanly
 * per scene turn without mutating snapshot history.
 */
export function useSurfaceController(snapshot: SceneSnapshot) {
  const [simOverrides, setSimOverrides] = useState<Record<string, number>>({});
  const [stepperIndex, setStepperIndex] = useState(0);
  const [stepperPlaying, setStepperPlaying] = useState(false);
  const [decisionWeights, setDecisionWeights] = useState<Record<string, number>>({});
  const [wfViewport, setWfViewport] = useState<WireframeViewport | undefined>(undefined);
  const [wfVariant, setWfVariant] = useState<WireframeLayoutVariant | undefined>(undefined);
  const [timelineStatuses, setTimelineStatuses] = useState<Record<string, NodeStatus>>({});
  const [wbStep, setWbStep] = useState(0);
  const [wbDrawMode, setWbDrawMode] = useState(false);
  const [wbInkColor, setWbInkColor] = useState('#C05800');
  const [wbStrokes, setWbStrokes] = useState<WhiteboardInkStroke[]>([]);

  // Reset surface-local overrides when the underlying turn/surface resets cleanly
  useEffect(() => {
    setSimOverrides({});
    setDecisionWeights({});
    setWfViewport(undefined);
    setWfVariant(undefined);
    setTimelineStatuses({});
    setStepperPlaying(false);
    setStepperIndex(0);
    setWbStep(0);
  }, [snapshot.turn, snapshot.activeSurface]);

  const simSpec = useMemo(
    () => (snapshot.activeSurface === 'simulation' ? buildSimulationSpec(snapshot) : null),
    [snapshot],
  );
  const simEvaluated = useMemo(
    () => (simSpec ? evaluateSimulation(simSpec, simOverrides) : []),
    [simSpec, simOverrides],
  );

  const editorialLayout = useMemo(
    () => (snapshot.activeSurface === 'editorial' ? buildEditorialLayout(snapshot) : null),
    [snapshot],
  );

  const stepperSpec = useMemo(
    () => (snapshot.activeSurface === 'stepper' ? buildStepperSpec(snapshot) : null),
    [snapshot],
  );

  useEffect(() => {
    if (!stepperSpec) return;
    setStepperIndex(stepperSpec.initialFrame);
  }, [stepperSpec]);

  useEffect(() => {
    if (!stepperPlaying || !stepperSpec || stepperSpec.frames.length <= 1) return;
    const timer = window.setInterval(() => {
      setStepperIndex((prev) => (prev + 1) % stepperSpec.frames.length);
    }, 1250);
    return () => window.clearInterval(timer);
  }, [stepperPlaying, stepperSpec]);

  const decisionSpec = useMemo(
    () => (snapshot.activeSurface === 'decision' ? buildDecisionSpec(snapshot) : null),
    [snapshot],
  );
  const decisionEval = useMemo(
    () =>
      decisionSpec
        ? evaluateDecisionMatrix({
            spec: decisionSpec,
            weightsOverride: decisionWeights,
            plotBox: DECISION_PLOT_BOX,
          })
        : null,
    [decisionSpec, decisionWeights],
  );

  const wireframeScene = useMemo(
    () =>
      snapshot.activeSurface === 'wireframe'
        ? buildWireframeScene({
            snapshot,
            viewportOverride: wfViewport,
            variantOverride: wfVariant,
          })
        : null,
    [snapshot, wfViewport, wfVariant],
  );

  const timelineScene = useMemo(
    () => (snapshot.activeSurface === 'timeline' ? buildTimelineSpec(snapshot) : null),
    [snapshot],
  );
  const timelineTasks = useMemo(
    () => (timelineScene ? evaluateTimelineWithRisk(timelineScene, timelineStatuses) : []),
    [timelineScene, timelineStatuses],
  );

  const whiteboardScene = useMemo(
    () => (snapshot.activeSurface === 'whiteboard' ? buildWhiteboardScene(snapshot) : null),
    [snapshot],
  );

  const fitLayout: SceneLayout = useMemo(() => {
    switch (snapshot.activeSurface) {
      case 'graph':
        return snapshot.layout;
      case 'simulation': {
        const count = simEvaluated.length;
        const rows = Math.max(1, Math.ceil(count / 3));
        const cols = Math.min(3, Math.max(1, count));
        return makeSurfaceFitLayout(
          Math.max(520, cols * 240 + 32),
          Math.max(280, rows * 138 + 90),
        );
      }
      case 'editorial':
        return editorialLayout
          ? makeSurfaceFitLayout(editorialLayout.width, editorialLayout.height)
          : snapshot.layout;
      case 'stepper': {
        const cellsCount = stepperSpec?.frames[0]?.cells.length ?? 5;
        const codeLen = stepperSpec?.codeLines.length ?? 8;
        return makeSurfaceFitLayout(
          Math.max(660, cellsCount * 102 + 56),
          250 + codeLen * 22,
        );
      }
      case 'decision':
        return makeSurfaceFitLayout(720, 440);
      case 'wireframe':
        return wireframeScene
          ? makeSurfaceFitLayout(wireframeScene.frameWidth + 40, wireframeScene.frameHeight + 60, -20, -34)
          : snapshot.layout;
      case 'timeline':
        return timelineScene
          ? makeSurfaceFitLayout(timelineScene.chartWidth + 24, timelineScene.chartHeight + 24)
          : snapshot.layout;
      case 'whiteboard':
        return whiteboardScene
          ? makeSurfaceFitLayout(whiteboardScene.width, whiteboardScene.height)
          : snapshot.layout;
    }
  }, [
    snapshot.activeSurface,
    snapshot.layout,
    simEvaluated.length,
    editorialLayout,
    stepperSpec,
    wireframeScene,
    timelineScene,
    whiteboardScene,
  ]);

  return {
    fitLayout,
    simSpec,
    simOverrides,
    simEvaluated,
    setSimOverrides,
    editorialLayout,
    stepperSpec,
    stepperIndex,
    stepperPlaying,
    setStepperIndex,
    setStepperPlaying,
    decisionSpec,
    decisionWeights,
    decisionEval,
    setDecisionWeights,
    wireframeScene,
    wfViewport,
    wfVariant,
    setWfViewport,
    setWfVariant,
    timelineScene,
    timelineTasks,
    timelineStatuses,
    setTimelineStatuses,
    whiteboardScene,
    wbStep,
    wbDrawMode,
    wbInkColor,
    wbStrokes,
    setWbStep,
    setWbDrawMode,
    setWbInkColor,
    setWbStrokes,
  };
}

export type SurfaceControllerState = ReturnType<typeof useSurfaceController>;

export interface SurfaceBodyProps {
  snapshot: SceneSnapshot;
  controller: SurfaceControllerState;
  selectedSet: Set<string>;
  focusedSet: Set<string>;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
}

/**
 * Dispatches the active scene into its pure-SVG surface renderer inside `<SvgViewport>`.
 */
export function SurfaceSvgBody({
  snapshot,
  controller,
  selectedSet,
  focusedSet,
  onSelectNode,
  onHoverNode,
}: SurfaceBodyProps) {
  const hoveredId = snapshot.selection.hoveredNodeId;

  switch (snapshot.activeSurface) {
    case 'graph':
      return (
        <>
          <SvgEdgeLayer
            edges={snapshot.layout.edges}
            groups={snapshot.layout.groups}
            selectedNodeIds={snapshot.selection.selectedNodeIds}
            hoveredNodeId={hoveredId}
          />
          <g data-layer="nodes">
            {snapshot.nodeOrder.map((nodeId) => {
              const node = snapshot.nodes[nodeId];
              const positioned = snapshot.layout.nodes[nodeId];
              const measured = snapshot.measured[nodeId];
              if (!node || !positioned || !measured) return null;
              return (
                <SvgNodeCard
                  key={node.id}
                  node={node}
                  positioned={positioned}
                  measured={measured}
                  selected={selectedSet.has(node.id)}
                  hovered={hoveredId === node.id}
                  focused={focusedSet.has(node.id)}
                  onSelect={onSelectNode}
                  onHoverChange={onHoverNode}
                />
              );
            })}
          </g>
          <InkAnnotationLayer annotations={snapshot.annotations} layout={snapshot.layout} />
        </>
      );

    case 'simulation':
      return controller.simSpec ? (
        <SimulationSvgLayer
          spec={controller.simSpec}
          evaluated={controller.simEvaluated}
          selectedNodeIds={snapshot.selection.selectedNodeIds}
          hoveredNodeId={hoveredId}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
        />
      ) : null;

    case 'editorial':
      return controller.editorialLayout ? (
        <EditorialSvgLayer
          layout={controller.editorialLayout}
          selectedNodeIds={snapshot.selection.selectedNodeIds}
          hoveredNodeId={hoveredId}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
        />
      ) : null;

    case 'stepper': {
      const frame = controller.stepperSpec?.frames[controller.stepperIndex];
      return controller.stepperSpec && frame ? (
        <StepperSvgLayer
          spec={controller.stepperSpec}
          frame={frame}
          selectedNodeIds={snapshot.selection.selectedNodeIds}
          hoveredNodeId={hoveredId}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
        />
      ) : null;
    }

    case 'decision':
      return controller.decisionSpec && controller.decisionEval ? (
        <DecisionSvgLayer
          spec={controller.decisionSpec}
          options={controller.decisionEval.options}
          plotBox={DECISION_PLOT_BOX}
          selectedNodeIds={snapshot.selection.selectedNodeIds}
          hoveredNodeId={hoveredId}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
        />
      ) : null;

    case 'wireframe':
      return controller.wireframeScene ? (
        <WireframeSvgLayer
          scene={controller.wireframeScene}
          selectedNodeIds={snapshot.selection.selectedNodeIds}
          hoveredNodeId={hoveredId}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
        />
      ) : null;

    case 'timeline':
      return controller.timelineScene ? (
        <TimelineSvgLayer
          scene={controller.timelineScene}
          tasks={controller.timelineTasks}
          selectedNodeIds={snapshot.selection.selectedNodeIds}
          hoveredNodeId={hoveredId}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
          onToggleTaskStatus={(taskId, current) => {
            controller.setTimelineStatuses((prev) => ({
              ...prev,
              [taskId]: nextMilestoneStatus(current),
            }));
          }}
        />
      ) : null;

    case 'whiteboard':
      return controller.whiteboardScene ? (
        <WhiteboardSvgLayer
          scene={controller.whiteboardScene}
          annotations={snapshot.annotations}
          layout={snapshot.layout}
          strokes={controller.wbStrokes}
          drawMode={controller.wbDrawMode}
          inkColor={controller.wbInkColor}
          activeStepIndex={controller.wbStep}
          selectedNodeIds={snapshot.selection.selectedNodeIds}
          hoveredNodeId={hoveredId}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
          onAddStroke={(stroke) => controller.setWbStrokes((prev) => [...prev, stroke])}
        />
      ) : null;
  }
}

/**
 * Renders surface-specific interactive controls outside `#vishwakarma-canvas-svg` so exports stay pure SVG.
 */
export function SurfaceHudOverlay({
  snapshot,
  controller,
}: {
  snapshot: SceneSnapshot;
  controller: SurfaceControllerState;
}) {
  switch (snapshot.activeSurface) {
    case 'simulation':
      return controller.simSpec ? (
        <SimulationHudControls
          spec={controller.simSpec}
          values={controller.simOverrides}
          onChangeValue={(id, val) =>
            controller.setSimOverrides((prev) => ({ ...prev, [id]: val }))
          }
          onReset={() => controller.setSimOverrides({})}
        />
      ) : null;

    case 'stepper':
      return controller.stepperSpec ? (
        <StepperHudControls
          spec={controller.stepperSpec}
          frameIndex={controller.stepperIndex}
          isPlaying={controller.stepperPlaying}
          onTogglePlay={() => controller.setStepperPlaying((p) => !p)}
          onStep={(delta) => {
            controller.setStepperPlaying(false);
            const total = controller.stepperSpec?.frames.length ?? 1;
            controller.setStepperIndex((prev) => Math.max(0, Math.min(total - 1, prev + delta)));
          }}
        />
      ) : null;

    case 'decision':
      return controller.decisionSpec ? (
        <DecisionHudControls
          spec={controller.decisionSpec}
          weights={controller.decisionWeights}
          onChangeWeight={(id, w) =>
            controller.setDecisionWeights((prev) => ({ ...prev, [id]: w }))
          }
        />
      ) : null;

    case 'wireframe':
      return controller.wireframeScene ? (
        <WireframeHudControls
          viewport={controller.wireframeScene.viewport}
          variant={controller.wireframeScene.layoutVariant}
          onChangeViewport={controller.setWfViewport}
          onChangeVariant={controller.setWfVariant}
        />
      ) : null;

    case 'timeline': {
      const riskCount = controller.timelineTasks.filter((t) => t.atDownstreamRisk).length;
      return (
        <TimelineHudControls
          downstreamRiskCount={riskCount}
          hasOverrides={Object.keys(controller.timelineStatuses).length > 0}
          onResetStatuses={() => controller.setTimelineStatuses({})}
        />
      );
    }

    case 'whiteboard':
      return controller.whiteboardScene ? (
        <WhiteboardHudControls
          scene={controller.whiteboardScene}
          activeStepIndex={controller.wbStep}
          drawMode={controller.wbDrawMode}
          inkColor={controller.wbInkColor}
          strokeCount={controller.wbStrokes.length}
          onChangeStep={controller.setWbStep}
          onToggleDrawMode={() => controller.setWbDrawMode((d) => !d)}
          onChangeInkColor={controller.setWbInkColor}
          onClearStrokes={() => controller.setWbStrokes([])}
        />
      ) : null;

    default:
      return null;
  }
}
