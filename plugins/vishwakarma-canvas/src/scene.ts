import { z } from 'zod';
import {
  CanvasUpdateSchema,
  SceneSnapshotSchema,
  createEmptySceneSnapshot,
  type CanvasUpdate,
  type SceneAnnotation,
  type SceneEdge,
  type SceneGroup,
  type SceneNode,
  type SceneNodeChanges,
  type SceneSnapshot,
} from '../../../web/src/types/scene.ts';

export { CanvasUpdateSchema, SceneSnapshotSchema, createEmptySceneSnapshot };
export type { CanvasUpdate, SceneSnapshot };

export const CanvasUpdatedEventDataSchema = z.object({
  turn: z.number().int().nonnegative(),
  callId: z.string().min(1),
  patch: CanvasUpdateSchema,
  snapshot: SceneSnapshotSchema,
});

export type CanvasUpdatedEventData = z.infer<typeof CanvasUpdatedEventDataSchema>;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function existingIds(snapshot: SceneSnapshot, ids: readonly string[]): string[] {
  return [...new Set(ids)].filter((id) => snapshot.nodes[id] !== undefined);
}

function removeNodeFromGroups(
  snapshot: SceneSnapshot,
  nodeId: string,
  excludeGroupId?: string,
): Set<string> {
  const emptiedGroupIds = new Set<string>();
  for (const [groupId, group] of Object.entries(snapshot.groups)) {
    if (groupId === excludeGroupId || !group.nodeIds.includes(nodeId)) continue;
    group.nodeIds = group.nodeIds.filter((id) => id !== nodeId);
    if (group.nodeIds.length === 0) {
      delete snapshot.groups[groupId];
      emptiedGroupIds.add(groupId);
    }
  }
  if (emptiedGroupIds.size > 0) {
    for (const group of Object.values(snapshot.groups)) {
      if (group.parentGroupId && emptiedGroupIds.has(group.parentGroupId)) {
        delete group.parentGroupId;
      }
    }
    snapshot.annotations = snapshot.annotations.filter(
      (annotation) => !emptiedGroupIds.has(annotation.targetId),
    );
  }
  return emptiedGroupIds;
}

function pruneInvalidParentGroups(snapshot: SceneSnapshot): void {
  for (const group of Object.values(snapshot.groups)) {
    if (group.parentGroupId && !snapshot.groups[group.parentGroupId]) {
      delete group.parentGroupId;
    }
  }
}

function generateAnnotationId(
  snapshot: SceneSnapshot,
  targetId: string,
  style: SceneAnnotation['style'],
): string {
  const existing = new Set(snapshot.annotations.map((ann) => ann.id));
  let counter = snapshot.annotations.length + 1;
  let candidate = `ann-${targetId}-${style}-${counter}`;
  while (existing.has(candidate)) {
    counter += 1;
    candidate = `ann-${targetId}-${style}-${counter}`;
  }
  return candidate;
}

function upsertNode(snapshot: SceneSnapshot, node: SceneNode): void {
  const prevGroupId = snapshot.nodes[node.id]?.groupId;
  const copy = clone(node);
  if (prevGroupId && prevGroupId !== copy.groupId) {
    removeNodeFromGroups(snapshot, copy.id, copy.groupId);
  }
  if (!snapshot.nodes[copy.id]) snapshot.nodeOrder.push(copy.id);
  snapshot.nodes[copy.id] = copy;
  if (copy.groupId) {
    const targetGroup = snapshot.groups[copy.groupId];
    if (targetGroup && !targetGroup.nodeIds.includes(copy.id)) {
      targetGroup.nodeIds.push(copy.id);
    }
  }
}

function updateNode(snapshot: SceneSnapshot, id: string, changes: SceneNodeChanges): void {
  const node = snapshot.nodes[id];
  if (!node) return;
  if (changes.label !== undefined) node.label = changes.label;
  if (changes.subtitle !== undefined) node.subtitle = changes.subtitle;
  if (changes.kind !== undefined) node.kind = changes.kind;
  if (changes.status !== undefined) node.status = changes.status;
  if (changes.visual !== undefined) node.visual = clone(changes.visual);
  if (changes.meta !== undefined) node.meta = clone(changes.meta);
  if (changes.groupId !== undefined && changes.groupId !== node.groupId) {
    removeNodeFromGroups(snapshot, id, changes.groupId);
    node.groupId = changes.groupId;
    const nextGroup = snapshot.groups[changes.groupId];
    if (nextGroup && !nextGroup.nodeIds.includes(id)) {
      nextGroup.nodeIds.push(id);
    }
  }
}

function removeNode(snapshot: SceneSnapshot, id: string): void {
  if (!snapshot.nodes[id]) return;
  delete snapshot.nodes[id];
  snapshot.nodeOrder = snapshot.nodeOrder.filter((nodeId) => nodeId !== id);
  for (const [edgeId, edge] of Object.entries(snapshot.edges)) {
    if (edge.source === id || edge.target === id) delete snapshot.edges[edgeId];
  }
  snapshot.edgeOrder = snapshot.edgeOrder.filter((edgeId) => snapshot.edges[edgeId] !== undefined);
  const emptied = removeNodeFromGroups(snapshot, id);
  const removedTargets = new Set<string>([id, ...emptied]);
  snapshot.annotations = snapshot.annotations.filter(
    (annotation) => !removedTargets.has(annotation.targetId),
  );
  snapshot.selection.selectedNodeIds = snapshot.selection.selectedNodeIds.filter(
    (nodeId) => nodeId !== id,
  );
  snapshot.selection.focusedNodeIds = snapshot.selection.focusedNodeIds.filter(
    (nodeId) => nodeId !== id,
  );
  if (snapshot.selection.hoveredNodeId === id) snapshot.selection.hoveredNodeId = null;
}

function upsertEdge(snapshot: SceneSnapshot, edge: SceneEdge): void {
  if (!snapshot.nodes[edge.source] || !snapshot.nodes[edge.target]) return;
  const copy = clone(edge);
  if (!snapshot.edges[copy.id]) snapshot.edgeOrder.push(copy.id);
  snapshot.edges[copy.id] = copy;
}

function upsertGroup(snapshot: SceneSnapshot, group: SceneGroup): void {
  const nodeIds = existingIds(snapshot, group.nodeIds);
  if (nodeIds.length === 0) return;
  for (const id of nodeIds) {
    removeNodeFromGroups(snapshot, id, group.id);
    const node = snapshot.nodes[id];
    if (node) node.groupId = group.id;
  }
  const existing = snapshot.groups[group.id];
  const nextGroup: SceneGroup = {
    id: group.id,
    label: group.label,
    nodeIds,
  };
  const parentGroupId = group.parentGroupId ?? existing?.parentGroupId;
  if (parentGroupId && parentGroupId !== group.id) {
    nextGroup.parentGroupId = parentGroupId;
  }
  const status = group.status ?? existing?.status;
  if (status) {
    nextGroup.status = status;
  }
  snapshot.groups[group.id] = nextGroup;
}

function upsertAnnotation(snapshot: SceneSnapshot, annotation: SceneAnnotation): void {
  if (!snapshot.nodes[annotation.targetId] && !snapshot.groups[annotation.targetId]) return;
  const index = snapshot.annotations.findIndex((entry) => entry.id === annotation.id);
  if (index < 0) snapshot.annotations.push(clone(annotation));
  else snapshot.annotations[index] = clone(annotation);
}

function clearGeometry(snapshot: SceneSnapshot): void {
  snapshot.measured = {};
  snapshot.layout = { nodes: {}, edges: [], groups: {} };
}

function carryScene(snapshot: SceneSnapshot, previous: SceneSnapshot, ids: readonly string[]): void {
  const carry = new Set(ids);
  for (const id of previous.nodeOrder) {
    const node = previous.nodes[id];
    if (node && carry.has(id)) {
      const cloned = clone(node);
      delete cloned.groupId;
      upsertNode(snapshot, cloned);
    }
  }
  for (const id of previous.edgeOrder) {
    const edge = previous.edges[id];
    if (edge) upsertEdge(snapshot, edge);
  }
  for (const group of Object.values(previous.groups)) upsertGroup(snapshot, group);
  pruneInvalidParentGroups(snapshot);
  for (const annotation of previous.annotations) upsertAnnotation(snapshot, annotation);
  snapshot.selection = clone(previous.selection);
  snapshot.selection.selectedNodeIds = existingIds(snapshot, previous.selection.selectedNodeIds);
  snapshot.selection.focusedNodeIds = existingIds(snapshot, previous.selection.focusedNodeIds);
  if (snapshot.selection.hoveredNodeId && !snapshot.nodes[snapshot.selection.hoveredNodeId]) {
    snapshot.selection.hoveredNodeId = null;
  }
}

function applyPayload(snapshot: SceneSnapshot, update: Extract<CanvasUpdate, { action: 'switch_surface' }>): void {
  const payload = update.payload;
  if (!payload) return;
  snapshot.payload = clone(payload);
  for (const node of payload.nodes ?? []) upsertNode(snapshot, node);
  for (const edge of payload.edges ?? []) upsertEdge(snapshot, edge);
  for (const group of payload.groups ?? []) upsertGroup(snapshot, group);
  pruneInvalidParentGroups(snapshot);
  for (const annotation of payload.annotations ?? []) upsertAnnotation(snapshot, annotation);
  if (payload.focusIds) snapshot.selection.focusedNodeIds = existingIds(snapshot, payload.focusIds);
}

/** Apply one validated semantic update to a detached canonical scene snapshot. */
export function reduceCanvasUpdate(previous: SceneSnapshot, update: CanvasUpdate): SceneSnapshot {
  const snapshot = createEmptySceneSnapshot(update.action === 'switch_surface' ? update.surface : previous.activeSurface);
  snapshot.version = previous.version;
  snapshot.turn = previous.turn + 1;

  if (update.action === 'switch_surface') {
    snapshot.surfaceReason = update.reason;
    if (update.carryOverIds) carryScene(snapshot, previous, update.carryOverIds);
    applyPayload(snapshot, update);
    clearGeometry(snapshot);
    return snapshot;
  }

  const next = clone(previous);
  next.turn = previous.turn + 1;
  for (const op of update.ops) {
    switch (op.op) {
      case 'add_node':
        upsertNode(next, op.node);
        break;
      case 'update_node':
        updateNode(next, op.id, op.changes);
        break;
      case 'remove_node':
        removeNode(next, op.id);
        break;
      case 'add_edge':
        upsertEdge(next, op.edge);
        break;
      case 'group_nodes':
        upsertGroup(next, { id: op.groupId, label: op.label, nodeIds: op.nodeIds });
        break;
      case 'add_annotation': {
        const id = op.id ?? generateAnnotationId(next, op.targetId, op.style);
        upsertAnnotation(next, { ...op, id });
        break;
      }
      case 'focus':
        next.selection.focusedNodeIds = existingIds(next, op.nodeIds);
        break;
    }
  }
  clearGeometry(next);
  return next;
}

function boundedLabel(value: string): string {
  return value.length <= 80 ? value : `${value.slice(0, 79)}…`;
}

export interface SceneSpatialHealth {
  orphanGroupIds?: string[];
  parallelEdgePairs?: number;
  crowdedHubs?: string[];
  ungroupedCount?: number;
}

/**
 * Computes lightweight spatial overlap & crowding diagnostics from the canonical Scene Graph
 * so the agent understands layout risks (orphan groupIds, parallel edge pills, crowded hubs).
 */
export function analyzeSceneSpatialHealth(snapshot: SceneSnapshot): SceneSpatialHealth | undefined {
  const validGroupIds = new Set(Object.keys(snapshot.groups));
  const orphanGroupIds = new Set<string>();
  let ungroupedCount = 0;

  for (const nodeId of snapshot.nodeOrder) {
    const node = snapshot.nodes[nodeId];
    if (!node) continue;
    if (node.groupId && !validGroupIds.has(node.groupId)) {
      orphanGroupIds.add(node.groupId);
    }
    if (!node.groupId || !validGroupIds.has(node.groupId)) {
      ungroupedCount += 1;
    }
  }

  const pairCounts = new Map<string, number>();
  const degree = new Map<string, number>();
  for (const edgeId of snapshot.edgeOrder) {
    const edge = snapshot.edges[edgeId];
    if (!edge) continue;
    const key = [edge.source, edge.target].sort().join('::');
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  let parallelEdgePairs = 0;
  for (const count of pairCounts.values()) {
    if (count > 1) parallelEdgePairs += 1;
  }

  const crowdedHubs = Array.from(degree.entries())
    .filter(([, count]) => count >= 5)
    .map(([id]) => id)
    .slice(0, 4);

  const health: SceneSpatialHealth = {};
  if (orphanGroupIds.size > 0) health.orphanGroupIds = Array.from(orphanGroupIds).slice(0, 4);
  if (parallelEdgePairs > 0) health.parallelEdgePairs = parallelEdgePairs;
  if (crowdedHubs.length > 0) health.crowdedHubs = crowdedHubs;
  if (snapshot.nodeOrder.length >= 12 && ungroupedCount >= 8) {
    health.ungroupedCount = ungroupedCount;
  }

  return Object.keys(health).length > 0 ? health : undefined;
}

/**
 * Render bounded canonical Scene Graph JSON for the next model request.
 * Prioritizes focused nodes and their 1-hop neighbors when truncating under `maxChars`,
 * and prunes dangling edges referencing dropped nodes.
 */
export function renderCanonicalSceneSummary(snapshot: SceneSnapshot, maxChars = 1000): string {
  if (!Number.isSafeInteger(maxChars) || maxChars < 2) throw new RangeError('maxChars must be at least 2');

  const focusedSet = new Set(snapshot.selection.focusedNodeIds);
  const neighborSet = new Set<string>();
  for (const edgeId of snapshot.edgeOrder) {
    const edge = snapshot.edges[edgeId];
    if (!edge) continue;
    if (focusedSet.has(edge.source)) neighborSet.add(edge.target);
    if (focusedSet.has(edge.target)) neighborSet.add(edge.source);
  }

  const prioritizedNodeIds = [
    ...snapshot.nodeOrder.filter((id) => focusedSet.has(id)),
    ...snapshot.nodeOrder.filter((id) => !focusedSet.has(id) && neighborSet.has(id)),
    ...snapshot.nodeOrder.filter((id) => !focusedSet.has(id) && !neighborSet.has(id)),
  ];

  const spatialHealth = analyzeSceneSpatialHealth(snapshot);
  const summary = {
    s: snapshot.activeSurface,
    n: prioritizedNodeIds.flatMap((id) => {
      const node = snapshot.nodes[id];
      return node ? [{ id, l: boundedLabel(node.label), k: node.kind, st: node.status }] : [];
    }),
    e: snapshot.edgeOrder.flatMap((id) => {
      const edge = snapshot.edges[id];
      return edge ? [{ s: edge.source, t: edge.target, ...(edge.label ? { l: boundedLabel(edge.label) } : {}) }] : [];
    }),
    g: Object.values(snapshot.groups).map((group) => ({ id: group.id, n: group.nodeIds })),
    a: snapshot.annotations.map((annotation) => ({ t: annotation.targetId, s: annotation.style })),
    f: snapshot.selection.focusedNodeIds,
    ...(spatialHealth ? { sp: spatialHealth } : {}),
  };

  let json = JSON.stringify(summary);
  const collections: { length: number; pop: () => unknown }[] = [summary.n, summary.e, summary.g, summary.a];
  while (json.length > maxChars && collections.some((entries) => entries.length > 0)) {
    const largest = collections.reduce((left, right) => left.length >= right.length ? left : right);
    largest.pop();
    if (largest === summary.n) {
      const keptIds = new Set(summary.n.map((entry) => entry.id));
      summary.e = summary.e.filter((edge) => keptIds.has(edge.s) && keptIds.has(edge.t));
    }
    json = JSON.stringify(summary);
  }
  if (json.length <= maxChars) return json;

  const minimal = JSON.stringify({ s: snapshot.activeSurface });
  return minimal.length <= maxChars ? minimal : '{}';
}
