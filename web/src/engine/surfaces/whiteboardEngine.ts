import { getStroke } from 'perfect-freehand';
import { getSvgPathFromStroke } from '@/lib/inkStrokes';
import type { SceneSnapshot } from '@/types/scene';
import {
  asArray,
  asRecord,
  asString,
  buildRoughRectPaths,
  orderedNodes,
  type RoughSvgPath,
} from './shared';

export interface WhiteboardInkStroke {
  id: string;
  color: string;
  points: [number, number, number][];
}

export interface WhiteboardTutorStep {
  title: string;
  callout: string;
  focusNodeId?: string;
}

export interface WhiteboardNoteCard {
  id: string;
  label: string;
  subtitle?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sketchPaths: RoughSvgPath[];
}

export interface WhiteboardSceneResult {
  title: string;
  steps: WhiteboardTutorStep[];
  cards: WhiteboardNoteCard[];
  width: number;
  height: number;
}

/**
 * Converts user pointer coordinates into a smooth tapered `perfect-freehand` SVG path.
 */
export function buildWhiteboardFreehandPath(points: readonly [number, number, number][]): string {
  if (points.length === 0) return '';
  const outline = getStroke(points as [number, number, number][], {
    size: 4.5,
    thinning: 0.45,
    smoothing: 0.65,
    streamline: 0.55,
    simulatePressure: false,
    last: true,
  });
  return getSvgPathFromStroke(outline, true);
}

/**
 * Prepares `roughjs` sketchy concept boxes and step-by-step tutoring callouts for `whiteboard`.
 */
export function buildWhiteboardScene(snapshot: SceneSnapshot): WhiteboardSceneResult {
  const config = asRecord(snapshot.payload?.config);
  const title =
    asString(config?.title) ||
    snapshot.payload?.title ||
    'Interactive Sketch & Tutor Whiteboard';

  const sceneNodes = orderedNodes(snapshot);
  const steps: WhiteboardTutorStep[] = [];

  for (const [idx, raw] of asArray(config?.steps).entries()) {
    const rec = asRecord(raw);
    if (!rec) continue;
    steps.push({
      title: asString(rec.title, `Concept ${idx + 1}`),
      callout: asString(rec.callout, ''),
      focusNodeId: asString(rec.nodeId) || undefined,
    });
  }

  if (steps.length === 0) {
    if (sceneNodes.length > 0) {
      sceneNodes.slice(0, 5).forEach((node, idx) => {
        steps.push({
          title: `${idx + 1}. ${node.label}`,
          callout: node.subtitle
            ? `${node.label}: ${node.subtitle} (${node.kind})`
            : `Walk through ${node.label}'s responsibilities and failure boundaries.`,
          focusNodeId: node.id,
        });
      });
    } else {
      steps.push({
        title: '1. Sketch & Annotate',
        callout: 'Drag anywhere on the cream canvas to draw freehand amber or espresso ink strokes.',
      });
    }
  }

  const cardWidth = 198;
  const cardHeight = 76;
  const cols = 3;
  const startX = 32;
  const startY = 82;
  const gapX = 28;
  const gapY = 28;

  const sourceCards =
    sceneNodes.length > 0
      ? sceneNodes.slice(0, 9)
      : [
          { id: 'wb-1', label: 'Core Idea', subtitle: 'Draw freehand links', kind: 'concept', status: 'active' as const },
          { id: 'wb-2', label: 'Key Trade-off', subtitle: 'Drag to circle bottlenecks', kind: 'note', status: 'normal' as const },
        ];

  const cards: WhiteboardNoteCard[] = sourceCards.map((node, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = startX + col * (cardWidth + gapX);
    const y = startY + row * (cardHeight + gapY);
    return {
      id: node.id,
      label: node.label,
      subtitle: node.subtitle,
      x,
      y,
      width: cardWidth,
      height: cardHeight,
      sketchPaths: buildRoughRectPaths({
        x,
        y,
        width: cardWidth,
        height: cardHeight,
        seedKey: `wb-${node.id}`,
        stroke: node.status === 'warning' || node.status === 'active' ? '#C05800' : '#713600',
        strokeWidth: 1.7,
        roughness: 1.25,
      }),
    };
  });

  const rows = Math.max(1, Math.ceil(cards.length / cols));
  return {
    title,
    steps,
    cards,
    width: Math.max(720, startX * 2 + Math.min(cols, cards.length) * (cardWidth + gapX) - gapX),
    height: Math.max(360, startY + rows * (cardHeight + gapY) + 48),
  };
}
