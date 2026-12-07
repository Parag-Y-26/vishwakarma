import { measureEdgePill, measureTextBlock } from '@/engine/pretextMeasurer';
import type {
  Point,
  PositionedGroup,
  PositionedNode,
  RoutedEdge,
  SceneAnnotation,
  SceneLayout,
} from '@/types/scene';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SpatialOverlapKind =
  | 'node-node'
  | 'edge-label-edge-label'
  | 'edge-label-node'
  | 'edge-label-group-header'
  | 'annotation-node'
  | 'annotation-annotation'
  | 'annotation-group-header';

export interface SpatialOverlapIssue {
  kind: SpatialOverlapKind;
  ids: [string, string];
  overlapArea: number;
}

export interface SpatialOverlapReport {
  issues: SpatialOverlapIssue[];
  totalOverlaps: number;
  crowdingScore: number;
}

const EDGE_PILL_MIN_WIDTH = 36;
const EDGE_PILL_HEIGHT = 22;
const GROUP_PILL_MIN_WIDTH = 52;
const GROUP_PILL_HEIGHT = 22;
const GROUP_PILL_PADDING_X = 12;
const GROUP_PILL_FONT = '600 11px Inter, system-ui, -apple-system, sans-serif';
const MAX_ANNOTATION_NOTE_CHARS = 54;

export function rectOverlapArea(a: Rect, b: Rect, padding = 0): number {
  const ax1 = a.x - padding;
  const ay1 = a.y - padding;
  const ax2 = a.x + a.width + padding;
  const ay2 = a.y + a.height + padding;

  const bx1 = b.x - padding;
  const by1 = b.y - padding;
  const bx2 = b.x + b.width + padding;
  const by2 = b.y + b.height + padding;

  const ox = Math.min(ax2, bx2) - Math.max(ax1, bx1);
  if (ox <= 0) return 0;
  const oy = Math.min(ay2, by2) - Math.max(ay1, by1);
  if (oy <= 0) return 0;
  return ox * oy;
}

function measureGroupHeaderRect(group: PositionedGroup): Rect | null {
  const label = group.label.trim();
  if (!label) return null;
  const measured = measureTextBlock(label, {
    font: GROUP_PILL_FONT,
    lineHeight: GROUP_PILL_HEIGHT,
    maxWidth: Number.POSITIVE_INFINITY,
    whiteSpace: 'normal',
  });
  const width = Math.max(GROUP_PILL_MIN_WIDTH, Math.ceil(measured.width) + GROUP_PILL_PADDING_X * 2);
  return {
    x: group.x + 16,
    y: group.y - GROUP_PILL_HEIGHT / 2,
    width,
    height: GROUP_PILL_HEIGHT,
  };
}

function measureEdgeLabelRect(center: Point, label: string): Rect {
  const measured = measureEdgePill(label);
  const width = Math.max(EDGE_PILL_MIN_WIDTH, Math.ceil(measured.width));
  const height = Math.max(EDGE_PILL_HEIGHT, Math.ceil(measured.height));
  return {
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
  };
}

function formatAnnotationNote(note: string | undefined): string {
  const trimmed = note?.trim() ?? '';
  if (trimmed.length <= MAX_ANNOTATION_NOTE_CHARS) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_ANNOTATION_NOTE_CHARS - 1)}…`;
}

function samplePolylineAtRatio(points: Point[], ratio: number): { point: Point; tangent: Point } | null {
  if (points.length === 0) return null;
  if (points.length === 1) {
    return { point: { ...points[0] }, tangent: { x: 1, y: 0 } };
  }

  let totalLength = 0;
  const segments: Array<{ from: Point; to: Point; length: number }> = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    segments.push({ from, to, length });
    totalLength += length;
  }

  if (totalLength === 0) {
    return { point: { ...points[0] }, tangent: { x: 1, y: 0 } };
  }

  const clampedRatio = Math.max(0.08, Math.min(0.92, ratio));
  const targetDistance = totalLength * clampedRatio;
  let traversed = 0;

  for (const seg of segments) {
    if (traversed + seg.length >= targetDistance && seg.length > 0) {
      const local = (targetDistance - traversed) / seg.length;
      return {
        point: {
          x: seg.from.x + (seg.to.x - seg.from.x) * local,
          y: seg.from.y + (seg.to.y - seg.from.y) * local,
        },
        tangent: {
          x: (seg.to.x - seg.from.x) / seg.length,
          y: (seg.to.y - seg.from.y) / seg.length,
        },
      };
    }
    traversed += seg.length;
  }

  const last = segments[segments.length - 1];
  const len = last.length || 1;
  return {
    point: { ...last.to },
    tangent: {
      x: (last.to.x - last.from.x) / len,
      y: (last.to.y - last.from.y) / len,
    },
  };
}

/**
 * Resolves spatial collisions among edge label pills, node cards, and group header pills.
 * Samples candidate positions along each edge and perpendicular offsets, selecting the
 * minimum-overlap slot closest to the natural arc midpoint.
 */
export function resolveEdgeLabelPositions(
  edges: RoutedEdge[],
  nodes: Record<string, PositionedNode>,
  groups: Record<string, PositionedGroup>,
): RoutedEdge[] {
  const nodeObstacles: Rect[] = Object.values(nodes).map((n) => ({
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.height,
  }));

  const groupHeaderObstacles: Rect[] = Object.values(groups)
    .map(measureGroupHeaderRect)
    .filter((rect): rect is Rect => rect !== null);

  const placedLabelRects: Rect[] = [];

  const ratios = [0.5, 0.38, 0.62, 0.28, 0.72];
  const normalOffsets = [0, -26, 26, -48, 48, -72, 72];

  return edges.map((edge) => {
    const trimmedLabel = edge.label?.trim();
    if (!trimmedLabel || !edge.labelPosition) {
      return edge;
    }

    const baseCenter = edge.labelPosition;
    const candidates: Array<{ center: Point; distancePenalty: number }> = [
      { center: baseCenter, distancePenalty: 0 },
    ];

    for (const ratio of ratios) {
      const sample = samplePolylineAtRatio(edge.points, ratio);
      const anchor = sample?.point ?? baseCenter;
      const nx = sample ? -sample.tangent.y : 0;
      const ny = sample ? sample.tangent.x : 1;

      for (const offset of normalOffsets) {
        if (ratio === 0.5 && offset === 0) continue;
        const center: Point = {
          x: anchor.x + nx * offset,
          y: anchor.y + ny * offset,
        };
        const distancePenalty =
          Math.abs(ratio - 0.5) * 40 + Math.abs(offset) * 0.6;
        candidates.push({ center, distancePenalty });
      }
    }

    let bestCenter = baseCenter;
    let bestRect = measureEdgeLabelRect(baseCenter, trimmedLabel);
    let bestCost = Number.POSITIVE_INFINITY;

    for (const candidate of candidates) {
      const rect = measureEdgeLabelRect(candidate.center, trimmedLabel);
      let overlapCost = 0;

      for (const obs of nodeObstacles) {
        const area = rectOverlapArea(rect, obs, 6);
        if (area > 0) overlapCost += area * 12;
      }
      for (const obs of groupHeaderObstacles) {
        const area = rectOverlapArea(rect, obs, 4);
        if (area > 0) overlapCost += area * 10;
      }
      for (const placed of placedLabelRects) {
        const area = rectOverlapArea(rect, placed, 5);
        if (area > 0) overlapCost += area * 14;
      }

      const totalCost = overlapCost + candidate.distancePenalty;
      if (totalCost < bestCost) {
        bestCost = totalCost;
        bestCenter = candidate.center;
        bestRect = rect;
        if (overlapCost === 0 && candidate.distancePenalty === 0) {
          break;
        }
      }
    }

    placedLabelRects.push(bestRect);

    if (bestCenter.x === baseCenter.x && bestCenter.y === baseCenter.y) {
      return edge;
    }
    return {
      ...edge,
      labelPosition: {
        x: Math.round(bestCenter.x * 10) / 10,
        y: Math.round(bestCenter.y * 10) / 10,
      },
    };
  });
}

/**
 * Computes collision-free center coordinates for annotation callout pills so they
 * never stack onto neighboring nodes, group headers, edge labels, or each other.
 */
export function resolveAnnotationNotePositions(
  annotations: SceneAnnotation[],
  layout: SceneLayout,
): Record<string, Point> {
  const result: Record<string, Point> = {};
  if (annotations.length === 0) return result;

  const nodeObstacles: Rect[] = Object.values(layout.nodes).map((n) => ({
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.height,
  }));

  const groupHeaderObstacles: Rect[] = Object.values(layout.groups ?? {})
    .map(measureGroupHeaderRect)
    .filter((rect): rect is Rect => rect !== null);

  const edgeLabelObstacles: Rect[] = layout.edges
    .filter((e) => e.label?.trim() && e.labelPosition)
    .map((e) => measureEdgeLabelRect(e.labelPosition!, e.label!.trim()));

  const placedAnnotationRects: Rect[] = [];

  for (const ann of annotations) {
    const targetBox = layout.nodes[ann.targetId] ?? layout.groups?.[ann.targetId];
    const displayNote = formatAnnotationNote(ann.note);
    if (!targetBox || !displayNote) continue;

    const pillMeasure = measureEdgePill(displayNote);
    const pillW = pillMeasure.width;
    const pillH = pillMeasure.height;
    const cx = targetBox.x + targetBox.width / 2;

    const defaultBelow: Point = { x: cx, y: targetBox.y + targetBox.height + 24 };
    const defaultAbove: Point = { x: cx, y: targetBox.y - 34 };
    const preferred = ann.style === 'arrow' ? defaultAbove : defaultBelow;
    const alternate = ann.style === 'arrow' ? defaultBelow : defaultAbove;

    const candidates: Array<{ center: Point; penalty: number }> = [
      { center: preferred, penalty: 0 },
      { center: alternate, penalty: 8 },
      { center: { x: cx, y: targetBox.y + targetBox.height + 50 }, penalty: 18 },
      { center: { x: cx, y: targetBox.y - 58 }, penalty: 20 },
      { center: { x: targetBox.x + targetBox.width + pillW / 2 + 18, y: targetBox.y + targetBox.height / 2 }, penalty: 24 },
      { center: { x: targetBox.x - pillW / 2 - 18, y: targetBox.y + targetBox.height / 2 }, penalty: 28 },
    ];

    let bestCenter = preferred;
    let bestRect: Rect = {
      x: preferred.x - pillW / 2,
      y: preferred.y - pillH / 2,
      width: pillW,
      height: pillH,
    };
    let bestCost = Number.POSITIVE_INFINITY;

    for (const candidate of candidates) {
      const rect: Rect = {
        x: candidate.center.x - pillW / 2,
        y: candidate.center.y - pillH / 2,
        width: pillW,
        height: pillH,
      };
      let overlapCost = 0;

      for (const obs of nodeObstacles) {
        overlapCost += rectOverlapArea(rect, obs, 5) * 12;
      }
      for (const obs of groupHeaderObstacles) {
        overlapCost += rectOverlapArea(rect, obs, 5) * 12;
      }
      for (const obs of edgeLabelObstacles) {
        overlapCost += rectOverlapArea(rect, obs, 4) * 10;
      }
      for (const placed of placedAnnotationRects) {
        overlapCost += rectOverlapArea(rect, placed, 5) * 14;
      }

      const cost = overlapCost + candidate.penalty;
      if (cost < bestCost) {
        bestCost = cost;
        bestCenter = candidate.center;
        bestRect = rect;
        if (overlapCost === 0 && candidate.penalty === 0) break;
      }
    }

    placedAnnotationRects.push(bestRect);
    result[ann.id] = bestCenter;
  }

  return result;
}

/**
 * Audits a solved SceneLayout + annotations for any remaining spatial overlaps.
 */
export function computeSpatialOverlapReport(
  layout: SceneLayout,
  annotations: SceneAnnotation[] = [],
): SpatialOverlapReport {
  const issues: SpatialOverlapIssue[] = [];
  const nodeList = Object.values(layout.nodes);

  // 1. Node-node overlaps
  for (let i = 0; i < nodeList.length; i += 1) {
    for (let j = i + 1; j < nodeList.length; j += 1) {
      const area = rectOverlapArea(nodeList[i], nodeList[j]);
      if (area > 0) {
        issues.push({
          kind: 'node-node',
          ids: [nodeList[i].id, nodeList[j].id],
          overlapArea: Math.round(area),
        });
      }
    }
  }

  // 2. Group header rects
  const groupHeaders: Array<{ id: string; rect: Rect }> = [];
  for (const group of Object.values(layout.groups ?? {})) {
    const rect = measureGroupHeaderRect(group);
    if (rect) groupHeaders.push({ id: group.id, rect });
  }

  // 3. Edge label rects
  const edgeLabels: Array<{ id: string; rect: Rect }> = [];
  for (const edge of layout.edges) {
    const trimmed = edge.label?.trim();
    if (!trimmed || !edge.labelPosition) continue;
    edgeLabels.push({ id: edge.id, rect: measureEdgeLabelRect(edge.labelPosition, trimmed) });
  }

  for (let i = 0; i < edgeLabels.length; i += 1) {
    const a = edgeLabels[i];
    for (let j = i + 1; j < edgeLabels.length; j += 1) {
      const area = rectOverlapArea(a.rect, edgeLabels[j].rect);
      if (area > 0) {
        issues.push({
          kind: 'edge-label-edge-label',
          ids: [a.id, edgeLabels[j].id],
          overlapArea: Math.round(area),
        });
      }
    }
    for (const node of nodeList) {
      const area = rectOverlapArea(a.rect, node);
      if (area > 0) {
        issues.push({
          kind: 'edge-label-node',
          ids: [a.id, node.id],
          overlapArea: Math.round(area),
        });
      }
    }
    for (const header of groupHeaders) {
      const area = rectOverlapArea(a.rect, header.rect);
      if (area > 0) {
        issues.push({
          kind: 'edge-label-group-header',
          ids: [a.id, header.id],
          overlapArea: Math.round(area),
        });
      }
    }
  }

  // 4. Annotation callout pills (using resolved positions)
  const annPositions = resolveAnnotationNotePositions(annotations, layout);
  const annRects: Array<{ id: string; rect: Rect }> = [];
  for (const ann of annotations) {
    const pos = annPositions[ann.id];
    const displayNote = formatAnnotationNote(ann.note);
    if (!pos || !displayNote) continue;
    const pill = measureEdgePill(displayNote);
    annRects.push({
      id: ann.id,
      rect: {
        x: pos.x - pill.width / 2,
        y: pos.y - pill.height / 2,
        width: pill.width,
        height: pill.height,
      },
    });
  }

  for (let i = 0; i < annRects.length; i += 1) {
    const a = annRects[i];
    for (let j = i + 1; j < annRects.length; j += 1) {
      const area = rectOverlapArea(a.rect, annRects[j].rect);
      if (area > 0) {
        issues.push({
          kind: 'annotation-annotation',
          ids: [a.id, annRects[j].id],
          overlapArea: Math.round(area),
        });
      }
    }
    for (const node of nodeList) {
      const area = rectOverlapArea(a.rect, node);
      if (area > 0) {
        issues.push({
          kind: 'annotation-node',
          ids: [a.id, node.id],
          overlapArea: Math.round(area),
        });
      }
    }
    for (const header of groupHeaders) {
      const area = rectOverlapArea(a.rect, header.rect);
      if (area > 0) {
        issues.push({
          kind: 'annotation-group-header',
          ids: [a.id, header.id],
          overlapArea: Math.round(area),
        });
      }
    }
  }

  const totalOverlaps = issues.length;
  const crowdingScore = Math.min(100, totalOverlaps * 15);
  return { issues, totalOverlaps, crowdingScore };
}
