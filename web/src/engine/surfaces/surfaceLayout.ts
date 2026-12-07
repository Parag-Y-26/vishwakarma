import type { PositionedNode, SceneLayout, SceneSnapshot } from '@/types/scene';
import type { EvaluatedDecisionOption } from './decisionEngine';
import type { EditorialLayoutResult } from './editorialEngine';
import type { EvaluatedSimulationNode } from './simulationEngine';
import type { StepperSpec } from './stepperEngine';
import type { EvaluatedTimelineTask, TimelineSceneResult } from './timelineEngine';
import type { WhiteboardSceneResult } from './whiteboardEngine';
import type { WireframeSceneResult } from './wireframeEngine';

export interface SurfaceLayoutInputs {
  snapshot: SceneSnapshot;
  simEvaluated: EvaluatedSimulationNode[];
  editorialLayout: EditorialLayoutResult | null;
  stepperSpec: StepperSpec | null;
  stepperIndex: number;
  decisionOptions: EvaluatedDecisionOption[];
  wireframeScene: WireframeSceneResult | null;
  timelineScene: TimelineSceneResult | null;
  timelineTasks: EvaluatedTimelineTask[];
  whiteboardScene: WhiteboardSceneResult | null;
}

const SIM_CARD_W = 216;
const SIM_CARD_H = 114;
const SIM_GAP_X = 92;
const SIM_GAP_Y = 64;
const SIM_PAD_X = 28;
const SIM_TOP_Y = 74;

function buildLayoutWithBoxes(
  bounds: { x?: number; y?: number; width: number; height: number },
  entries: PositionedNode[],
): SceneLayout {
  const nodes: Record<string, PositionedNode> = {
    __surface_bounds: {
      id: '__surface_bounds',
      x: bounds.x ?? 0,
      y: bounds.y ?? 0,
      width: bounds.width,
      height: bounds.height,
    },
  };
  for (const box of entries) {
    if (!nodes[box.id]) {
      nodes[box.id] = box;
    }
  }
  return { nodes, edges: [], groups: {} };
}

/**
 * Computes the `SceneLayout` for the active surface, exposing both overall surface
 * bounds (`__surface_bounds`) for `fitToContent` and per-entity boxes (`nodes[nodeId]`)
 * so `<FloatingActionBar>` anchors near clicked items on all 8 surfaces.
 */
export function computeSurfaceFitLayout(input: SurfaceLayoutInputs): SceneLayout {
  const { snapshot } = input;

  switch (snapshot.activeSurface) {
    case 'graph':
      return snapshot.layout;

    case 'simulation': {
      const cols = Math.min(3, Math.max(1, input.simEvaluated.length));
      const rows = Math.max(1, Math.ceil(input.simEvaluated.length / 3));
      const entries: PositionedNode[] = input.simEvaluated.map((item, idx) => ({
        id: item.nodeId,
        x: SIM_PAD_X + (idx % cols) * (SIM_CARD_W + SIM_GAP_X),
        y: SIM_TOP_Y + Math.floor(idx / cols) * (SIM_CARD_H + SIM_GAP_Y),
        width: SIM_CARD_W,
        height: SIM_CARD_H,
      }));
      const width = Math.max(520, SIM_PAD_X * 2 + cols * (SIM_CARD_W + SIM_GAP_X) - SIM_GAP_X);
      const height = Math.max(280, SIM_TOP_Y + rows * (SIM_CARD_H + SIM_GAP_Y) - SIM_GAP_Y + 36);
      return buildLayoutWithBoxes({ width, height }, entries);
    }

    case 'editorial': {
      if (!input.editorialLayout) return snapshot.layout;
      const entries: PositionedNode[] = [];
      for (const block of input.editorialLayout.blocks) {
        if (!block.linkedNodeId) continue;
        entries.push({
          id: block.linkedNodeId,
          x: 32,
          y: block.headingY - 16,
          width: Math.max(220, input.editorialLayout.diagramBox.x - 56),
          height: Math.max(36, block.lines.length * 21 + 20),
        });
      }
      for (const bar of input.editorialLayout.bars) {
        if (!bar.linkedNodeId || entries.some((e) => e.id === bar.linkedNodeId)) continue;
        entries.push({
          id: bar.linkedNodeId,
          x: input.editorialLayout.diagramBox.x,
          y: input.editorialLayout.diagramBox.y,
          width: input.editorialLayout.diagramBox.width,
          height: input.editorialLayout.diagramBox.height,
        });
      }
      return buildLayoutWithBoxes(
        { width: input.editorialLayout.width, height: input.editorialLayout.height },
        entries,
      );
    }

    case 'stepper': {
      const frame = input.stepperSpec?.frames[input.stepperIndex];
      const cells = frame?.cells ?? [];
      const codeLen = input.stepperSpec?.codeLines.length ?? 8;
      const entries: PositionedNode[] = cells.flatMap((cell, idx) =>
        cell.linkedNodeId
          ? [{ id: cell.linkedNodeId, x: 28 + idx * 102, y: 98, width: 92, height: 64 }]
          : [],
      );
      return buildLayoutWithBoxes(
        {
          width: Math.max(660, Math.max(5, cells.length) * 102 + 56),
          height: 250 + codeLen * 22,
        },
        entries,
      );
    }

    case 'decision': {
      const entries: PositionedNode[] = input.decisionOptions.map((opt) => ({
        id: opt.id,
        x: opt.plotX - 20,
        y: opt.plotY - 24,
        width: 40,
        height: 48,
      }));
      return buildLayoutWithBoxes({ width: 720, height: 440 }, entries);
    }

    case 'wireframe': {
      if (!input.wireframeScene) return snapshot.layout;
      const entries: PositionedNode[] = input.wireframeScene.blocks.flatMap((block) =>
        block.linkedNodeId
          ? [{
              id: block.linkedNodeId,
              x: block.x,
              y: block.y,
              width: block.width,
              height: block.height,
            }]
          : [],
      );
      return buildLayoutWithBoxes(
        {
          x: -20,
          y: -34,
          width: input.wireframeScene.frameWidth + 40,
          height: input.wireframeScene.frameHeight + 60,
        },
        entries,
      );
    }

    case 'timeline': {
      if (!input.timelineScene) return snapshot.layout;
      const entries: PositionedNode[] = input.timelineTasks.flatMap((task) =>
        task.linkedNodeId
          ? [{
              id: task.linkedNodeId,
              x: task.barX,
              y: task.rowY,
              width: task.barWidth,
              height: 28,
            }]
          : [],
      );
      return buildLayoutWithBoxes(
        {
          width: input.timelineScene.chartWidth + 24,
          height: input.timelineScene.chartHeight + 24,
        },
        entries,
      );
    }

    case 'whiteboard': {
      if (!input.whiteboardScene) return snapshot.layout;
      const entries: PositionedNode[] = input.whiteboardScene.cards.map((card) => ({
        id: card.id,
        x: card.x,
        y: card.y,
        width: card.width,
        height: card.height,
      }));
      return buildLayoutWithBoxes(
        { width: input.whiteboardScene.width, height: input.whiteboardScene.height },
        entries,
      );
    }
  }
}
