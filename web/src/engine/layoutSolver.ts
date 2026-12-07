import ELK, {
  type ELK as ElkInstance,
  type ElkEdgeSection,
  type ElkExtendedEdge,
  type ElkNode,
  type LayoutOptions,
} from 'elkjs/lib/elk.bundled.js';
import { curveBasis, line } from 'd3';
import { measureEdgePill } from '@/engine/pretextMeasurer';
import { resolveEdgeLabelPositions } from '@/engine/spatialOverlap';
import type {
  MeasuredText,
  Point,
  PositionedGroup,
  PositionedNode,
  RoutedEdge,
  SceneEdge,
  SceneGroup,
  SceneLayout,
  SceneNode,
} from '@/types/scene';

/**
 * Configuration options controlling ELK layered layout geometry.
 */
export interface SolveLayoutOptions {
  direction?: 'RIGHT' | 'DOWN';
  nodeSpacing?: number;
  layerSpacing?: number;
  groupPadding?: number;
}

/**
 * Semantic scene inputs consumed by the deterministic layout solver.
 */
export interface SolveLayoutInput {
  nodes: Record<string, SceneNode>;
  nodeOrder: string[];
  edges: Record<string, SceneEdge>;
  edgeOrder: string[];
  groups: Record<string, SceneGroup>;
  measured: Record<string, MeasuredText>;
}

const DEFAULT_NODE_WIDTH = 180;
const DEFAULT_NODE_HEIGHT = 68;
const DEFAULT_DIRECTION: 'RIGHT' | 'DOWN' = 'RIGHT';
const DEFAULT_NODE_SPACING = 52;
const DEFAULT_LAYER_SPACING = 92;
const DEFAULT_GROUP_PADDING = 24;
const GROUP_LABEL_HEADROOM = 28;
const EDGE_PILL_MIN_WIDTH = 36;
const ROOT_ELK_ID = '__root__';
const NODE_ELK_PREFIX = 'node:';
const GROUP_ELK_PREFIX = 'group:';
const EDGE_ELK_PREFIX = 'edge:';

let cachedElkInstance: ElkInstance | null = null;

function getElkInstance(): ElkInstance {
  if (cachedElkInstance === null) {
    cachedElkInstance = new ELK();
  }
  return cachedElkInstance;
}

const edgeCurveGenerator = line<[number, number]>()
  .x((point) => point[0])
  .y((point) => point[1])
  .curve(curveBasis);

function toFiniteNonNegative(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, value);
}

function toFiniteNumber(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return value;
}

function resolveNodeDimensions(
  nodeId: string,
  measured: Record<string, MeasuredText>,
): { width: number; height: number } {
  const entry = measured[nodeId];
  if (!entry) {
    return { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT };
  }
  const width =
    Number.isFinite(entry.width) && entry.width > 0 ? entry.width : DEFAULT_NODE_WIDTH;
  const height =
    Number.isFinite(entry.height) && entry.height > 0 ? entry.height : DEFAULT_NODE_HEIGHT;
  return { width, height };
}

function deduplicateValidIds(order: string[], validMap: Record<string, unknown>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of order) {
    if (!seen.has(id) && Object.prototype.hasOwnProperty.call(validMap, id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

interface ResolvedHierarchy {
  nodeGroupMap: Map<string, string>;
  activeGroupIds: Set<string>;
  parentGroupMap: Map<string, string | null>;
  childNodesByGroup: Map<string, string[]>;
  childGroupsByParent: Map<string, string[]>;
  rootNodeIds: string[];
  rootGroupIds: string[];
}

function resolveGroupParent(
  groupId: string,
  groups: Record<string, SceneGroup>,
): string | null {
  const group = groups[groupId];
  if (!group?.parentGroupId) {
    return null;
  }

  // Walk ancestor chain to prevent self-references, missing parents, or cycles.
  const visited = new Set<string>([groupId]);
  let cursor: string | undefined = group.parentGroupId;
  while (cursor) {
    if (visited.has(cursor) || !Object.prototype.hasOwnProperty.call(groups, cursor)) {
      return null;
    }
    visited.add(cursor);
    cursor = groups[cursor]?.parentGroupId;
  }

  return Object.prototype.hasOwnProperty.call(groups, group.parentGroupId)
    ? group.parentGroupId
    : null;
}

function buildHierarchy(
  validNodeIds: string[],
  nodes: Record<string, SceneNode>,
  groups: Record<string, SceneGroup>,
): ResolvedHierarchy {
  const validNodeSet = new Set(validNodeIds);
  const nodeGroupMap = new Map<string, string>();

  // Assign from explicit SceneGroup.nodeIds first, keeping only valid nodes and valid groups.
  for (const [groupId, group] of Object.entries(groups)) {
    for (const memberId of group.nodeIds) {
      if (validNodeSet.has(memberId) && !nodeGroupMap.has(memberId)) {
        nodeGroupMap.set(memberId, groupId);
      }
    }
  }

  // Respect valid node.groupId when present and known in groups; ignore unknown groupIds.
  for (const nodeId of validNodeIds) {
    const groupId = nodes[nodeId]?.groupId;
    if (groupId && Object.prototype.hasOwnProperty.call(groups, groupId)) {
      const targetGroup = groups[groupId];
      if (!nodeGroupMap.has(nodeId) || targetGroup.nodeIds.includes(nodeId)) {
        nodeGroupMap.set(nodeId, groupId);
      }
    }
  }

  const directNodesByGroup = new Map<string, string[]>();
  const rootNodeIds: string[] = [];

  for (const nodeId of validNodeIds) {
    const groupId = nodeGroupMap.get(nodeId);
    if (groupId) {
      const list = directNodesByGroup.get(groupId) ?? [];
      list.push(nodeId);
      directNodesByGroup.set(groupId, list);
    } else {
      rootNodeIds.push(nodeId);
    }
  }

  const parentGroupMap = new Map<string, string | null>();
  for (const groupId of Object.keys(groups)) {
    parentGroupMap.set(groupId, resolveGroupParent(groupId, groups));
  }

  // Mark every group that directly or transitively holds at least one valid node.
  const activeGroupIds = new Set<string>();
  for (const groupId of directNodesByGroup.keys()) {
    let cursor: string | null | undefined = groupId;
    while (cursor) {
      if (activeGroupIds.has(cursor)) {
        break;
      }
      activeGroupIds.add(cursor);
      cursor = parentGroupMap.get(cursor) ?? null;
    }
  }

  const childGroupsByParent = new Map<string, string[]>();
  const rootGroupIds: string[] = [];
  for (const groupId of Object.keys(groups)) {
    if (!activeGroupIds.has(groupId)) {
      continue;
    }
    const parentId = parentGroupMap.get(groupId) ?? null;
    if (parentId && activeGroupIds.has(parentId)) {
      const list = childGroupsByParent.get(parentId) ?? [];
      list.push(groupId);
      childGroupsByParent.set(parentId, list);
    } else {
      rootGroupIds.push(groupId);
    }
  }

  return {
    nodeGroupMap,
    activeGroupIds,
    parentGroupMap,
    childNodesByGroup: directNodesByGroup,
    childGroupsByParent,
    rootNodeIds,
    rootGroupIds,
  };
}

function buildElkGroupSubtree(
  groupId: string,
  hierarchy: ResolvedHierarchy,
  measured: Record<string, MeasuredText>,
  groupPaddingString: string,
): ElkNode {
  const childGroups = (hierarchy.childGroupsByParent.get(groupId) ?? []).map((childGroupId) =>
    buildElkGroupSubtree(childGroupId, hierarchy, measured, groupPaddingString),
  );

  const childNodes: ElkNode[] = (hierarchy.childNodesByGroup.get(groupId) ?? []).map((nodeId) => {
    const dims = resolveNodeDimensions(nodeId, measured);
    return {
      id: `${NODE_ELK_PREFIX}${nodeId}`,
      width: dims.width,
      height: dims.height,
    };
  });

  return {
    id: `${GROUP_ELK_PREFIX}${groupId}`,
    layoutOptions: {
      'elk.padding': groupPaddingString,
    },
    children: [...childGroups, ...childNodes],
  };
}

interface CollectedEdgeEntry {
  elkEdge: ElkExtendedEdge;
  fallbackContainerId: string;
}

interface FlattenedElkResult {
  nodePositions: Map<string, { x: number; y: number; width: number; height: number }>;
  groupPositions: Map<string, { x: number; y: number; width: number; height: number }>;
  containerOrigins: Map<string, Point>;
  collectedEdges: CollectedEdgeEntry[];
}

function flattenElkSubtree(
  elkNode: ElkNode,
  parentAbsX: number,
  parentAbsY: number,
  out: FlattenedElkResult,
): void {
  const localX = toFiniteNumber(elkNode.x, 0);
  const localY = toFiniteNumber(elkNode.y, 0);
  const absX = parentAbsX + localX;
  const absY = parentAbsY + localY;

  out.containerOrigins.set(elkNode.id, { x: absX, y: absY });

  if (elkNode.id.startsWith(NODE_ELK_PREFIX)) {
    const nodeId = elkNode.id.slice(NODE_ELK_PREFIX.length);
    out.nodePositions.set(nodeId, {
      x: absX,
      y: absY,
      width: toFiniteNonNegative(elkNode.width, DEFAULT_NODE_WIDTH),
      height: toFiniteNonNegative(elkNode.height, DEFAULT_NODE_HEIGHT),
    });
  } else if (elkNode.id.startsWith(GROUP_ELK_PREFIX)) {
    const groupId = elkNode.id.slice(GROUP_ELK_PREFIX.length);
    out.groupPositions.set(groupId, {
      x: absX,
      y: absY,
      width: toFiniteNonNegative(elkNode.width, 0),
      height: toFiniteNonNegative(elkNode.height, 0),
    });
  }

  if (elkNode.edges) {
    for (const elkEdge of elkNode.edges) {
      out.collectedEdges.push({ elkEdge, fallbackContainerId: elkNode.id });
    }
  }

  if (elkNode.children) {
    for (const child of elkNode.children) {
      flattenElkSubtree(child, absX, absY, out);
    }
  }
}

function appendUniquePoint(points: Point[], next: Point): void {
  const prev = points[points.length - 1];
  if (prev && Math.abs(prev.x - next.x) < 1e-6 && Math.abs(prev.y - next.y) < 1e-6) {
    return;
  }
  points.push(next);
}

function extractPointsFromSections(
  sections: ElkEdgeSection[] | undefined,
  origin: Point,
): Point[] {
  if (!sections || sections.length === 0) {
    return [];
  }

  const points: Point[] = [];
  for (const section of sections) {
    appendUniquePoint(points, {
      x: origin.x + toFiniteNumber(section.startPoint.x, 0),
      y: origin.y + toFiniteNumber(section.startPoint.y, 0),
    });
    if (section.bendPoints) {
      for (const bend of section.bendPoints) {
        appendUniquePoint(points, {
          x: origin.x + toFiniteNumber(bend.x, 0),
          y: origin.y + toFiniteNumber(bend.y, 0),
        });
      }
    }
    appendUniquePoint(points, {
      x: origin.x + toFiniteNumber(section.endPoint.x, 0),
      y: origin.y + toFiniteNumber(section.endPoint.y, 0),
    });
  }
  return points;
}

function buildFallbackEdgePoints(
  source: PositionedNode | undefined,
  target: PositionedNode | undefined,
  direction: 'RIGHT' | 'DOWN',
): Point[] {
  if (!source || !target) {
    return [];
  }

  if (source.id === target.id) {
    const topY = source.y;
    const leftX = source.x + source.width * 0.35;
    const rightX = source.x + source.width * 0.65;
    const loopTopY = topY - 28;
    return [
      { x: leftX, y: topY },
      { x: leftX, y: loopTopY },
      { x: rightX, y: loopTopY },
      { x: rightX, y: topY },
    ];
  }

  if (direction === 'DOWN') {
    const start: Point = { x: source.x + source.width / 2, y: source.y + source.height };
    const end: Point = { x: target.x + target.width / 2, y: target.y };
    const midY = (start.y + end.y) / 2;
    return [start, { x: start.x, y: midY }, { x: end.x, y: midY }, end];
  }

  const start: Point = { x: source.x + source.width, y: source.y + source.height / 2 };
  const end: Point = { x: target.x, y: target.y + target.height / 2 };
  const midX = (start.x + end.x) / 2;
  return [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
}

function buildSvgEdgePath(points: Point[]): string {
  if (points.length === 0) {
    return '';
  }
  if (points.length === 1) {
    const p = points[0];
    return `M${p.x},${p.y}`;
  }
  const tuples: [number, number][] = points.map((p) => [p.x, p.y]);
  return edgeCurveGenerator(tuples) ?? '';
}

function evalCubicBezierPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

interface PolylineSegment {
  from: Point;
  to: Point;
  length: number;
}

function computePolylineMidpoint(points: Point[]): Point | undefined {
  if (points.length === 0) {
    return undefined;
  }
  if (points.length === 1) {
    return { x: points[0].x, y: points[0].y };
  }

  const segments: PolylineSegment[] = [];
  let totalLength = 0;

  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1];
    const to = points[i];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length > 0) {
      segments.push({ from, to, length });
      totalLength += length;
    }
  }

  if (segments.length === 0 || totalLength <= 1e-6) {
    return { x: points[0].x, y: points[0].y };
  }

  const targetDistance = totalLength / 2;
  let traversed = 0;
  for (const segment of segments) {
    if (traversed + segment.length >= targetDistance) {
      const ratio = (targetDistance - traversed) / segment.length;
      return {
        x: segment.from.x + (segment.to.x - segment.from.x) * ratio,
        y: segment.from.y + (segment.to.y - segment.from.y) * ratio,
      };
    }
    traversed += segment.length;
  }

  const last = segments[segments.length - 1].to;
  return { x: last.x, y: last.y };
}

/**
 * Samples `M`, `L`, and `C` commands from a D3 SVG path string to place `labelPosition`
 * accurately on the rendered curve's arc-length midpoint without requiring DOM APIs.
 */
function computeSvgPathMidpoint(path: string, fallbackPoints: Point[]): Point | undefined {
  if (!path) {
    return computePolylineMidpoint(fallbackPoints);
  }

  const sampledPoints: Point[] = [];
  const commandPattern = /([MLC])([^MLC]*)/g;
  const numberPattern = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
  let current: Point = { x: 0, y: 0 };

  for (const match of path.matchAll(commandPattern)) {
    const cmd = match[1];
    const rawArgs = match[2].match(numberPattern);
    if (!rawArgs) {
      continue;
    }
    const nums = rawArgs.map(Number);

    if (cmd === 'M' && nums.length >= 2) {
      current = { x: nums[0], y: nums[1] };
      sampledPoints.push(current);
    } else if (cmd === 'L') {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        current = { x: nums[i], y: nums[i + 1] };
        sampledPoints.push(current);
      }
    } else if (cmd === 'C') {
      const subdivisions = 16;
      for (let i = 0; i + 5 < nums.length; i += 6) {
        const p0 = current;
        const p1: Point = { x: nums[i], y: nums[i + 1] };
        const p2: Point = { x: nums[i + 2], y: nums[i + 3] };
        const p3: Point = { x: nums[i + 4], y: nums[i + 5] };
        for (let step = 1; step <= subdivisions; step += 1) {
          sampledPoints.push(evalCubicBezierPoint(p0, p1, p2, p3, step / subdivisions));
        }
        current = p3;
      }
    }
  }

  return sampledPoints.length >= 2
    ? computePolylineMidpoint(sampledPoints)
    : computePolylineMidpoint(fallbackPoints);
}

/**
 * Solves deterministic node, compound group, and smooth routed edge coordinates
 * from Pretext-measured bounding boxes using `elkjs` and `d3.line` (`curveBasis`).
 */
export async function solveSceneLayout(
  input: SolveLayoutInput,
  options?: SolveLayoutOptions,
): Promise<SceneLayout> {
  const validNodeIds = deduplicateValidIds(input.nodeOrder, input.nodes);
  if (validNodeIds.length === 0) {
    return { nodes: {}, edges: [], groups: {} };
  }

  const direction = options?.direction ?? DEFAULT_DIRECTION;
  const nodeSpacing = toFiniteNonNegative(options?.nodeSpacing, DEFAULT_NODE_SPACING);
  const layerSpacing = toFiniteNonNegative(options?.layerSpacing, DEFAULT_LAYER_SPACING);
  const groupPadding = toFiniteNonNegative(options?.groupPadding, DEFAULT_GROUP_PADDING);
  const groupTopPadding = groupPadding + GROUP_LABEL_HEADROOM;
  const groupPaddingString = `[top=${groupTopPadding},left=${groupPadding},bottom=${groupPadding},right=${groupPadding}]`;

  const validNodeSet = new Set(validNodeIds);
  const validEdgeIds = deduplicateValidIds(input.edgeOrder, input.edges).filter((edgeId) => {
    const edge = input.edges[edgeId];
    return edge !== undefined && validNodeSet.has(edge.source) && validNodeSet.has(edge.target);
  });

  const hierarchy = buildHierarchy(validNodeIds, input.nodes, input.groups);

  const rootGroupChildren = hierarchy.rootGroupIds.map((groupId) =>
    buildElkGroupSubtree(groupId, hierarchy, input.measured, groupPaddingString),
  );

  const rootNodeChildren: ElkNode[] = hierarchy.rootNodeIds.map((nodeId) => {
    const dims = resolveNodeDimensions(nodeId, input.measured);
    return {
      id: `${NODE_ELK_PREFIX}${nodeId}`,
      width: dims.width,
      height: dims.height,
    };
  });

  const elkEdges: ElkExtendedEdge[] = validEdgeIds.map((edgeId) => {
    const edge = input.edges[edgeId];
    const trimmedLabel = edge.label?.trim() ?? '';
    const pill = trimmedLabel.length > 0 ? measureEdgePill(trimmedLabel) : null;
    return {
      id: `${EDGE_ELK_PREFIX}${edgeId}`,
      sources: [`${NODE_ELK_PREFIX}${edge.source}`],
      targets: [`${NODE_ELK_PREFIX}${edge.target}`],
      ...(pill !== null
        ? {
            labels: [
              {
                text: trimmedLabel,
                width: Math.max(EDGE_PILL_MIN_WIDTH, pill.width),
                height: pill.height,
                layoutOptions: {
                  'elk.edgeLabels.inline': 'true',
                },
              },
            ],
          }
        : {}),
    };
  });

  const layoutOptions: LayoutOptions = {
    'elk.algorithm': 'layered',
    'elk.direction': direction,
    'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.spacing.nodeNode': String(nodeSpacing),
    'elk.layered.spacing.nodeNodeBetweenLayers': String(layerSpacing),
    'elk.spacing.edgeNode': String(Math.max(20, Math.round(nodeSpacing * 0.55))),
    'elk.layered.spacing.edgeNodeBetweenLayers': String(Math.max(24, Math.round(layerSpacing * 0.4))),
    'elk.edgeLabels.placement': 'CENTER',
    'elk.padding': '[top=16,left=16,bottom=16,right=16]',
  };

  const elkGraph: ElkNode = {
    id: ROOT_ELK_ID,
    layoutOptions,
    children: [...rootGroupChildren, ...rootNodeChildren],
    edges: elkEdges,
  };

  const laidOut = await getElkInstance().layout(elkGraph);

  const flattened: FlattenedElkResult = {
    nodePositions: new Map(),
    groupPositions: new Map(),
    containerOrigins: new Map(),
    collectedEdges: [],
  };
  flattenElkSubtree(laidOut, 0, 0, flattened);

  const positionedNodes: Record<string, PositionedNode> = {};
  for (const nodeId of validNodeIds) {
    const box = flattened.nodePositions.get(nodeId);
    const dims = resolveNodeDimensions(nodeId, input.measured);
    const resolvedGroupId = hierarchy.nodeGroupMap.get(nodeId);
    positionedNodes[nodeId] = {
      id: nodeId,
      x: box ? box.x : 0,
      y: box ? box.y : 0,
      width: box ? box.width : dims.width,
      height: box ? box.height : dims.height,
      ...(resolvedGroupId ? { groupId: resolvedGroupId } : {}),
    };
  }

  const positionedGroups: Record<string, PositionedGroup> = {};
  for (const groupId of hierarchy.activeGroupIds) {
    const sceneGroup = input.groups[groupId];
    const box = flattened.groupPositions.get(groupId);
    if (!sceneGroup || !box) {
      continue;
    }
    positionedGroups[groupId] = {
      id: groupId,
      label: sceneGroup.label,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    };
  }

  const elkEdgeById = new Map<string, CollectedEdgeEntry>();
  for (const entry of flattened.collectedEdges) {
    if (entry.elkEdge.id.startsWith(EDGE_ELK_PREFIX)) {
      const originalEdgeId = entry.elkEdge.id.slice(EDGE_ELK_PREFIX.length);
      elkEdgeById.set(originalEdgeId, entry);
    }
  }

  const routedEdges: RoutedEdge[] = validEdgeIds.map((edgeId) => {
    const sceneEdge = input.edges[edgeId];
    const collected = elkEdgeById.get(edgeId);
    let points: Point[] = [];

    if (collected) {
      const containerKey = collected.elkEdge.container ?? collected.fallbackContainerId;
      const origin = flattened.containerOrigins.get(containerKey) ?? { x: 0, y: 0 };
      points = extractPointsFromSections(collected.elkEdge.sections, origin);
    }

    if (points.length < 2) {
      points = buildFallbackEdgePoints(
        positionedNodes[sceneEdge.source],
        positionedNodes[sceneEdge.target],
        direction,
      );
    }

    const path = buildSvgEdgePath(points);
    const labelPosition = computeSvgPathMidpoint(path, points);

    return {
      id: edgeId,
      source: sceneEdge.source,
      target: sceneEdge.target,
      ...(sceneEdge.label !== undefined ? { label: sceneEdge.label } : {}),
      points,
      path,
      ...(labelPosition ? { labelPosition } : {}),
      ...(sceneEdge.status !== undefined ? { status: sceneEdge.status } : {}),
      ...(sceneEdge.dashed !== undefined ? { dashed: sceneEdge.dashed } : {}),
    };
  });

  const resolvedEdges = resolveEdgeLabelPositions(routedEdges, positionedNodes, positionedGroups);

  return {
    nodes: positionedNodes,
    edges: resolvedEdges,
    groups: positionedGroups,
  };
}
