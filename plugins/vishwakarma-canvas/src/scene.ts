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

function upsertNode(snapshot: SceneSnapshot, node: SceneNode): void {
  const copy = clone(node);
  if (!snapshot.nodes[copy.id]) snapshot.nodeOrder.push(copy.id);
  snapshot.nodes[copy.id] = copy;
}

function updateNode(snapshot: SceneSnapshot, id: string, changes: SceneNodeChanges): void {
  const node = snapshot.nodes[id];
  if (!node) return;
  if (changes.label !== undefined) node.label = changes.label;
  if (changes.subtitle !== undefined) node.subtitle = changes.subtitle;
  if (changes.kind !== undefined) node.kind = changes.kind;
  if (changes.status !== undefined) node.status = changes.status;
  if (changes.groupId !== undefined) node.groupId = changes.groupId;
  if (changes.meta !== undefined) node.meta = clone(changes.meta);
}

function removeNode(snapshot: SceneSnapshot, id: string): void {
  if (!snapshot.nodes[id]) return;
  delete snapshot.nodes[id];
  snapshot.nodeOrder = snapshot.nodeOrder.filter((nodeId) => nodeId !== id);
  for (const [edgeId, edge] of Object.entries(snapshot.edges)) {
    if (edge.source === id || edge.target === id) delete snapshot.edges[edgeId];
  }
  snapshot.edgeOrder = snapshot.edgeOrder.filter((edgeId) => snapshot.edges[edgeId] !== undefined);
  const removedTargets = new Set<string>([id]);
  for (const [groupId, group] of Object.entries(snapshot.groups)) {
    group.nodeIds = group.nodeIds.filter((nodeId) => nodeId !== id);
    if (group.nodeIds.length === 0) {
      delete snapshot.groups[groupId];
      removedTargets.add(groupId);
    }
  }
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
  for (const [otherId, other] of Object.entries(snapshot.groups)) {
    if (otherId === group.id) continue;
    other.nodeIds = other.nodeIds.filter((id) => !nodeIds.includes(id));
    if (other.nodeIds.length === 0) delete snapshot.groups[otherId];
  }
  snapshot.groups[group.id] = { ...clone(group), nodeIds };
  for (const id of nodeIds) {
    const node = snapshot.nodes[id];
    if (node) node.groupId = group.id;
  }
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
    if (node && carry.has(id)) upsertNode(snapshot, node);
  }
  for (const id of previous.edgeOrder) {
    const edge = previous.edges[id];
    if (edge) upsertEdge(snapshot, edge);
  }
  for (const group of Object.values(previous.groups)) upsertGroup(snapshot, group);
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
        const id = op.id ?? `ann-${op.targetId}-${op.style}-${next.annotations.length + 1}`;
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

/** Render bounded canonical Scene Graph JSON for the next model request. */
export function renderCanonicalSceneSummary(snapshot: SceneSnapshot, maxChars = 1000): string {
  if (!Number.isSafeInteger(maxChars) || maxChars < 2) throw new RangeError('maxChars must be at least 2');
  const summary = {
    s: snapshot.activeSurface,
    n: snapshot.nodeOrder.flatMap((id) => {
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
  };

  let json = JSON.stringify(summary);
  const collections: { length: number; pop: () => unknown }[] = [summary.n, summary.e, summary.g, summary.a];
  while (json.length > maxChars && collections.some((entries) => entries.length > 0)) {
    const largest = collections.reduce((left, right) => left.length >= right.length ? left : right);
    largest.pop();
    json = JSON.stringify(summary);
  }
  if (json.length <= maxChars) return json;

  const minimal = JSON.stringify({ s: snapshot.activeSurface });
  return minimal.length <= maxChars ? minimal : '{}';
}
