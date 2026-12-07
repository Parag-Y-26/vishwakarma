'use client';

import { produce, type Draft } from 'immer';
import { create } from 'zustand';
import type { z } from 'zod';
import {
  ManualCanvasEditSchema,
  compactManualEdits,
  type ManualCanvasEdit,
} from '@/lib/canvasSync';
import {
  CanvasUpdateSchema,
  createEmptySceneSnapshot,
  type AnnotationStyle,
  type CanvasUpdate,
  type MeasuredText,
  type NodeVisual,
  type SceneAnnotation,
  type SceneEdge,
  type SceneGroup,
  type SceneLayout,
  type SceneNode,
  type SceneNodeChanges,
  type SceneSnapshot,
  type SurfaceType,
} from '@/types/scene';

/**
 * Discriminated union of live Cordis lifecycle and deliverable events streamed from `dsh`.
 */
export type CordisStreamEvent =
  | {
      type: 'tool_start';
      toolName: string;
      callId?: string;
      timestamp?: number;
    }
  | {
      type: 'tool_end';
      toolName: string;
      callId?: string;
      ok?: boolean;
      error?: string;
      timestamp?: number;
    }
  | {
      type: 'subagent_spawn';
      agentId: string;
      role?: string;
      targetId?: string;
      timestamp?: number;
    }
  | {
      type: 'subagent_done';
      agentId: string;
      summary?: string;
      timestamp?: number;
    }
  | {
      type: 'deliverable_patch';
      patch: CanvasUpdate | unknown;
      deliverableId?: string;
      timestamp?: number;
    };

/**
 * Live AI execution telemetry surfaced in canvas HUD indicators.
 */
export interface SceneTelemetry {
  activeTool: string | null;
  activeSubagents: string[];
  lastEventAt: number | null;
}

/**
 * Result returned by `applyCanvasUpdate` after Zod validation and patch reduction.
 */
export type ApplyCanvasUpdateResult =
  | { ok: true; diffSummary: string }
  | { ok: false; error: string };

/**
 * Canonical reactive state held by `useSceneStore`.
 */
export interface SceneStoreState {
  snapshot: SceneSnapshot;
  history: SceneSnapshot[];
  activeTurnIndex: number;
  lastError: string | null;
  telemetry: SceneTelemetry;
  focusRequestCount: number;
  pendingManualEdits: ManualCanvasEdit[];
}

/**
 * Actions mutating or querying `useSceneStore`.
 */
export interface SceneStoreActions {
  applyCanvasUpdate: (rawUpdate: unknown) => ApplyCanvasUpdateResult;
  setMeasuredAndLayout: (measured: Record<string, MeasuredText>, layout: SceneLayout) => void;
  ingestCordisEvent: (event: CordisStreamEvent) => ApplyCanvasUpdateResult | undefined;
  clearTelemetry: () => void;
  scrubToTurn: (turnIndex: number) => void;
  restoreHistory: (history: readonly SceneSnapshot[], turnIndex: number) => void;
  selectNode: (nodeId: string | null, additive?: boolean) => void;
  hoverNode: (nodeId: string | null) => void;
  focusNodes: (nodeIds: string[]) => void;
  recordManualEdit: (rawEdit: ManualCanvasEdit) => boolean;
  clearManualEdits: () => void;
  renameNode: (nodeId: string, nextLabel: string) => ApplyCanvasUpdateResult;
  deleteNode: (nodeId: string) => ApplyCanvasUpdateResult;
  setNodeVisuals: (updates: Record<string, NodeVisual | undefined>) => void;
  resetScene: (surface?: SurfaceType) => void;
}

export type SceneStore = SceneStoreState & SceneStoreActions;

/**
 * Scene graph portion of `SceneSnapshot` excluding recursive `payload.config` JSON values
 * so Immer's `Draft<T>` stays non-recursive under strict TypeScript.
 */
type PatchableSnapshot = Omit<SceneSnapshot, 'payload'>;
type MutableSceneTarget = PatchableSnapshot | Draft<PatchableSnapshot>;

interface PatchCounters {
  nodesAdded: number;
  nodesUpdated: number;
  nodesRemoved: number;
  edgesAdded: number;
  groupsUpdated: number;
  annotationsAdded: number;
  focusedCount: number | null;
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function produceSnapshotPatch(
  snapshot: SceneSnapshot,
  recipe: (draft: Draft<PatchableSnapshot>) => void,
): SceneSnapshot {
  const { payload, ...rest } = snapshot;
  const nextRest = produce(rest, recipe);
  return payload !== undefined ? { ...nextRest, payload } : nextRest;
}

function formatZodError(error: z.ZodError): string {
  const details = error.issues
    .slice(0, 3)
    .map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      return `${path}${issue.message}`;
    })
    .join('; ');
  return `Invalid CanvasUpdate: ${details || error.message}`;
}

function dedupeExistingNodeIds(
  snapshot: MutableSceneTarget,
  nodeIds: readonly string[],
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const id of nodeIds) {
    if (snapshot.nodes[id] && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

function pruneAnnotationsForRemovedTargets(
  snapshot: MutableSceneTarget,
  removedTargets: ReadonlySet<string>,
): void {
  if (removedTargets.size === 0) return;
  snapshot.annotations = snapshot.annotations.filter((ann) => !removedTargets.has(ann.targetId));
}

function removeNodeFromGroups(
  snapshot: MutableSceneTarget,
  nodeId: string,
  excludeGroupId?: string,
): Set<string> {
  const emptiedGroupIds = new Set<string>();

  for (const [groupId, group] of Object.entries(snapshot.groups)) {
    if (groupId === excludeGroupId) continue;
    if (!group.nodeIds.includes(nodeId)) continue;

    group.nodeIds = group.nodeIds.filter((id) => id !== nodeId);
    if (group.nodeIds.length === 0) {
      delete snapshot.groups[groupId];
      emptiedGroupIds.add(groupId);
      if (snapshot.layout.groups) {
        delete snapshot.layout.groups[groupId];
      }
    }
  }

  if (emptiedGroupIds.size > 0) {
    for (const group of Object.values(snapshot.groups)) {
      if (group.parentGroupId && emptiedGroupIds.has(group.parentGroupId)) {
        delete group.parentGroupId;
      }
    }
    pruneAnnotationsForRemovedTargets(snapshot, emptiedGroupIds);
  }

  return emptiedGroupIds;
}

function upsertNode(snapshot: MutableSceneTarget, rawNode: SceneNode): boolean {
  const existed = Boolean(snapshot.nodes[rawNode.id]);
  const prevGroupId = snapshot.nodes[rawNode.id]?.groupId;
  const nextNode = cloneValue(rawNode);

  if (prevGroupId && prevGroupId !== nextNode.groupId) {
    removeNodeFromGroups(snapshot, nextNode.id, nextNode.groupId);
  }

  snapshot.nodes[nextNode.id] = nextNode;
  if (!existed) {
    snapshot.nodeOrder.push(nextNode.id);
  }

  if (nextNode.groupId) {
    const targetGroup = snapshot.groups[nextNode.groupId];
    if (targetGroup && !targetGroup.nodeIds.includes(nextNode.id)) {
      targetGroup.nodeIds.push(nextNode.id);
    }
  }

  return !existed;
}

function applyNodeChanges(
  snapshot: MutableSceneTarget,
  nodeId: string,
  changes: SceneNodeChanges,
): boolean {
  const existing = snapshot.nodes[nodeId];
  if (!existing) return false;

  if (changes.label !== undefined) {
    existing.label = changes.label;
  }
  if (changes.subtitle !== undefined) {
    existing.subtitle = changes.subtitle;
  }
  if (changes.kind !== undefined) {
    existing.kind = changes.kind;
  }
  if (changes.status !== undefined) {
    existing.status = changes.status;
  }
  if (changes.visual !== undefined) {
    existing.visual = cloneValue(changes.visual);
  }
  if (changes.meta !== undefined) {
    existing.meta = cloneValue(changes.meta);
  }
  if (changes.groupId !== undefined && changes.groupId !== existing.groupId) {
    removeNodeFromGroups(snapshot, nodeId, changes.groupId);
    existing.groupId = changes.groupId;
    const nextGroup = snapshot.groups[changes.groupId];
    if (nextGroup && !nextGroup.nodeIds.includes(nodeId)) {
      nextGroup.nodeIds.push(nodeId);
    }
  }

  return true;
}

function removeNodeCascade(snapshot: MutableSceneTarget, nodeId: string): boolean {
  if (!snapshot.nodes[nodeId]) return false;

  delete snapshot.nodes[nodeId];
  snapshot.nodeOrder = snapshot.nodeOrder.filter((id) => id !== nodeId);

  const removedEdgeIds = new Set<string>();
  for (const [edgeId, edge] of Object.entries(snapshot.edges)) {
    if (edge.source === nodeId || edge.target === nodeId) {
      delete snapshot.edges[edgeId];
      removedEdgeIds.add(edgeId);
    }
  }
  if (removedEdgeIds.size > 0) {
    snapshot.edgeOrder = snapshot.edgeOrder.filter((id) => !removedEdgeIds.has(id));
  }

  const emptiedGroupIds = removeNodeFromGroups(snapshot, nodeId);
  const removedTargets = new Set<string>([nodeId, ...emptiedGroupIds]);
  pruneAnnotationsForRemovedTargets(snapshot, removedTargets);

  snapshot.selection.selectedNodeIds = snapshot.selection.selectedNodeIds.filter(
    (id) => id !== nodeId,
  );
  if (snapshot.selection.hoveredNodeId === nodeId) {
    snapshot.selection.hoveredNodeId = null;
  }
  snapshot.selection.focusedNodeIds = snapshot.selection.focusedNodeIds.filter(
    (id) => id !== nodeId,
  );

  delete snapshot.measured[nodeId];
  delete snapshot.layout.nodes[nodeId];
  snapshot.layout.edges = snapshot.layout.edges.filter(
    (edge) => edge.source !== nodeId && edge.target !== nodeId,
  );

  return true;
}

function upsertEdge(snapshot: MutableSceneTarget, rawEdge: SceneEdge): boolean {
  if (!snapshot.nodes[rawEdge.source] || !snapshot.nodes[rawEdge.target]) {
    return false;
  }

  const existed = Boolean(snapshot.edges[rawEdge.id]);
  snapshot.edges[rawEdge.id] = cloneValue(rawEdge);
  if (!existed) {
    snapshot.edgeOrder.push(rawEdge.id);
  }
  return true;
}

function upsertGroup(snapshot: MutableSceneTarget, rawGroup: SceneGroup): boolean {
  const validNodeIds = dedupeExistingNodeIds(snapshot, rawGroup.nodeIds);
  if (validNodeIds.length === 0) return false;

  for (const nodeId of validNodeIds) {
    removeNodeFromGroups(snapshot, nodeId, rawGroup.id);
    const node = snapshot.nodes[nodeId];
    if (node) {
      node.groupId = rawGroup.id;
    }
  }

  const existing = snapshot.groups[rawGroup.id];
  const nextGroup: SceneGroup = {
    id: rawGroup.id,
    label: rawGroup.label,
    nodeIds: validNodeIds,
  };
  const parentGroupId = rawGroup.parentGroupId ?? existing?.parentGroupId;
  if (parentGroupId && parentGroupId !== rawGroup.id) {
    nextGroup.parentGroupId = parentGroupId;
  }
  const status = rawGroup.status ?? existing?.status;
  if (status) {
    nextGroup.status = status;
  }

  snapshot.groups[rawGroup.id] = nextGroup;
  return true;
}

function pruneInvalidParentGroups(snapshot: MutableSceneTarget): void {
  for (const group of Object.values(snapshot.groups)) {
    if (group.parentGroupId && !snapshot.groups[group.parentGroupId]) {
      delete group.parentGroupId;
    }
  }
}

function generateAnnotationId(
  snapshot: MutableSceneTarget,
  targetId: string,
  style: AnnotationStyle,
): string {
  const existingIds = new Set(snapshot.annotations.map((ann) => ann.id));
  let counter = snapshot.annotations.length + 1;
  let candidate = `ann-${targetId}-${style}-${counter}`;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `ann-${targetId}-${style}-${counter}`;
  }
  return candidate;
}

function upsertAnnotation(
  snapshot: MutableSceneTarget,
  input: {
    id?: string;
    targetId: string;
    style: AnnotationStyle;
    note?: string;
    color?: string;
  },
): boolean {
  const targetExists = Boolean(snapshot.nodes[input.targetId] || snapshot.groups[input.targetId]);
  if (!targetExists) return false;

  const id = input.id ?? generateAnnotationId(snapshot, input.targetId, input.style);
  const annotation: SceneAnnotation = {
    id,
    targetId: input.targetId,
    style: input.style,
  };
  if (input.note !== undefined) {
    annotation.note = input.note;
  }
  if (input.color !== undefined) {
    annotation.color = input.color;
  }

  const existingIndex = snapshot.annotations.findIndex((ann) => ann.id === id);
  if (existingIndex >= 0) {
    snapshot.annotations[existingIndex] = annotation;
  } else {
    snapshot.annotations.push(annotation);
  }

  return true;
}

function pluralize(count: number, noun: string): string {
  return count === 1 ? noun : `${noun}s`;
}

function formatPatchSummary(counters: PatchCounters): string {
  const parts: string[] = [];
  if (counters.nodesAdded > 0) {
    parts.push(`+${counters.nodesAdded} ${pluralize(counters.nodesAdded, 'node')}`);
  }
  if (counters.nodesUpdated > 0) {
    parts.push(`~${counters.nodesUpdated} updated`);
  }
  if (counters.nodesRemoved > 0) {
    parts.push(`-${counters.nodesRemoved} removed`);
  }
  if (counters.edgesAdded > 0) {
    parts.push(`+${counters.edgesAdded} ${pluralize(counters.edgesAdded, 'edge')}`);
  }
  if (counters.groupsUpdated > 0) {
    parts.push(`${counters.groupsUpdated} ${pluralize(counters.groupsUpdated, 'group')}`);
  }
  if (counters.annotationsAdded > 0) {
    parts.push(
      `+${counters.annotationsAdded} ${pluralize(counters.annotationsAdded, 'annotation')}`,
    );
  }
  if (counters.focusedCount !== null) {
    parts.push(`focused ${counters.focusedCount}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'No changes';
}

function applySwitchSurface(
  prev: SceneSnapshot,
  update: Extract<CanvasUpdate, { action: 'switch_surface' }>,
): { nextSnapshot: SceneSnapshot; diffSummary: string } {
  const next = createEmptySceneSnapshot(update.surface);
  next.version = prev.version;
  next.turn = prev.turn + 1;
  next.surfaceReason = update.reason;

  let carriedCount = 0;
  const carrySet = new Set(update.carryOverIds ?? []);

  if (carrySet.size > 0) {
    for (const nodeId of prev.nodeOrder) {
      if (!carrySet.has(nodeId)) continue;
      const prevNode = prev.nodes[nodeId];
      if (!prevNode) continue;
      const clonedNode = cloneValue(prevNode);
      delete clonedNode.groupId;
      next.nodes[nodeId] = clonedNode;
      next.nodeOrder.push(nodeId);
      carriedCount += 1;
    }

    for (const edgeId of prev.edgeOrder) {
      const prevEdge = prev.edges[edgeId];
      if (!prevEdge) continue;
      upsertEdge(next, prevEdge);
    }

    for (const group of Object.values(prev.groups)) {
      upsertGroup(next, group);
    }

    pruneInvalidParentGroups(next);

    for (const ann of prev.annotations) {
      upsertAnnotation(next, ann);
    }

    next.selection.selectedNodeIds = dedupeExistingNodeIds(next, prev.selection.selectedNodeIds);
    next.selection.hoveredNodeId =
      prev.selection.hoveredNodeId && next.nodes[prev.selection.hoveredNodeId]
        ? prev.selection.hoveredNodeId
        : null;
    next.selection.focusedNodeIds = dedupeExistingNodeIds(next, prev.selection.focusedNodeIds);
  }

  let payloadNodesAdded = 0;
  let payloadEdgesAdded = 0;

  if (update.payload) {
    next.payload = cloneValue(update.payload);

    if (update.payload.nodes) {
      for (const node of update.payload.nodes) {
        if (upsertNode(next, node)) {
          payloadNodesAdded += 1;
        }
      }
    }
    if (update.payload.edges) {
      for (const edge of update.payload.edges) {
        if (upsertEdge(next, edge)) {
          payloadEdgesAdded += 1;
        }
      }
    }
    if (update.payload.groups) {
      for (const group of update.payload.groups) {
        upsertGroup(next, group);
      }
      pruneInvalidParentGroups(next);
    }
    if (update.payload.annotations) {
      for (const ann of update.payload.annotations) {
        upsertAnnotation(next, ann);
      }
    }
    if (update.payload.focusIds) {
      next.selection.focusedNodeIds = dedupeExistingNodeIds(next, update.payload.focusIds);
    }
  }

  const summaryParts = [`Switched to ${update.surface}`];
  if (carriedCount > 0) {
    summaryParts.push(`carried ${carriedCount} ${pluralize(carriedCount, 'node')}`);
  }
  if (payloadNodesAdded > 0) {
    summaryParts.push(`+${payloadNodesAdded} ${pluralize(payloadNodesAdded, 'node')}`);
  }
  if (payloadEdgesAdded > 0) {
    summaryParts.push(`+${payloadEdgesAdded} ${pluralize(payloadEdgesAdded, 'edge')}`);
  }

  return {
    nextSnapshot: next,
    diffSummary: summaryParts.join(' · '),
  };
}

function applyPatchSceneOps(
  snapshot: MutableSceneTarget,
  update: Extract<CanvasUpdate, { action: 'patch_scene' }>,
): string {
  const counters: PatchCounters = {
    nodesAdded: 0,
    nodesUpdated: 0,
    nodesRemoved: 0,
    edgesAdded: 0,
    groupsUpdated: 0,
    annotationsAdded: 0,
    focusedCount: null,
  };

  for (const op of update.ops) {
    switch (op.op) {
      case 'add_node': {
        if (upsertNode(snapshot, op.node)) {
          counters.nodesAdded += 1;
        } else {
          counters.nodesUpdated += 1;
        }
        break;
      }
      case 'update_node': {
        if (applyNodeChanges(snapshot, op.id, op.changes)) {
          counters.nodesUpdated += 1;
        }
        break;
      }
      case 'remove_node': {
        if (removeNodeCascade(snapshot, op.id)) {
          counters.nodesRemoved += 1;
        }
        break;
      }
      case 'add_edge': {
        if (upsertEdge(snapshot, op.edge)) {
          counters.edgesAdded += 1;
        }
        break;
      }
      case 'group_nodes': {
        if (
          upsertGroup(snapshot, {
            id: op.groupId,
            label: op.label,
            nodeIds: op.nodeIds,
          })
        ) {
          counters.groupsUpdated += 1;
        }
        break;
      }
      case 'add_annotation': {
        if (upsertAnnotation(snapshot, op)) {
          counters.annotationsAdded += 1;
        }
        break;
      }
      case 'focus': {
        const validIds = dedupeExistingNodeIds(snapshot, op.nodeIds);
        snapshot.selection.focusedNodeIds = validIds;
        counters.focusedCount = validIds.length;
        break;
      }
    }
  }

  snapshot.turn += 1;
  return formatPatchSummary(counters);
}

function createInitialStoreState(surface: SurfaceType = 'graph'): SceneStoreState {
  const initial = createEmptySceneSnapshot(surface);
  return {
    snapshot: initial,
    history: [cloneValue(initial)],
    activeTurnIndex: 0,
    lastError: null,
    telemetry: {
      activeTool: null,
      activeSubagents: [],
      lastEventAt: null,
    },
    focusRequestCount: 0,
    pendingManualEdits: [],
  };
}

/**
 * Creates a standalone Zustand + Immer scene store instance.
 */
export function createSceneStore(initialSurface: SurfaceType = 'graph') {
  return create<SceneStore>()((set, get) => ({
    ...createInitialStoreState(initialSurface),

    applyCanvasUpdate: (rawUpdate) => {
      const parsed = CanvasUpdateSchema.safeParse(rawUpdate);
      if (!parsed.success) {
        const error = formatZodError(parsed.error);
        set({ lastError: error });
        return { ok: false, error };
      }

      const update = parsed.data;
      let diffSummary = '';

      set((state) => {
        let nextSnapshot: SceneSnapshot;

        if (update.action === 'switch_surface') {
          const result = applySwitchSurface(state.snapshot, update);
          nextSnapshot = result.nextSnapshot;
          diffSummary = result.diffSummary;
        } else {
          nextSnapshot = produceSnapshotPatch(state.snapshot, (draft) => {
            diffSummary = applyPatchSceneOps(draft, update);
          });
        }

        const baseHistory =
          state.activeTurnIndex < state.history.length - 1
            ? state.history.slice(0, state.activeTurnIndex + 1)
            : state.history;
        const nextHistory = [...baseHistory, cloneValue(nextSnapshot)];

        return {
          snapshot: nextSnapshot,
          history: nextHistory,
          activeTurnIndex: nextHistory.length - 1,
          lastError: null,
          focusRequestCount:
            nextSnapshot.selection.focusedNodeIds.length > 0
              ? state.focusRequestCount + 1
              : state.focusRequestCount,
        };
      });

      return { ok: true, diffSummary };
    },

    setMeasuredAndLayout: (measured, layout) => {
      set((state) => {
        const nextSnapshot = produceSnapshotPatch(state.snapshot, (draft) => {
          draft.measured = cloneValue(measured);
          draft.layout = cloneValue(layout);
        });

        const nextHistory = [...state.history];
        const activeEntry = nextHistory[state.activeTurnIndex];
        if (activeEntry) {
          nextHistory[state.activeTurnIndex] = produceSnapshotPatch(activeEntry, (draft) => {
            draft.measured = cloneValue(measured);
            draft.layout = cloneValue(layout);
          });
        }

        return {
          snapshot: nextSnapshot,
          history: nextHistory,
        };
      });
    },

    ingestCordisEvent: (event) => {
      const eventTime =
        typeof event.timestamp === 'number' && Number.isFinite(event.timestamp)
          ? event.timestamp
          : Date.now();

      if (event.type === 'deliverable_patch') {
        set((state) => ({
          telemetry: produce(state.telemetry, (draft) => {
            draft.lastEventAt = eventTime;
          }),
        }));
        return get().applyCanvasUpdate(event.patch);
      }

      set((state) => {
        let nextError = state.lastError;
        const nextTelemetry = produce(state.telemetry, (draft) => {
          draft.lastEventAt = eventTime;
          switch (event.type) {
            case 'tool_start': {
              draft.activeTool = event.toolName;
              break;
            }
            case 'tool_end': {
              if (draft.activeTool === event.toolName) {
                draft.activeTool = null;
              }
              if (event.ok === false && event.error) {
                nextError = event.error;
              }
              break;
            }
            case 'subagent_spawn': {
              if (!draft.activeSubagents.includes(event.agentId)) {
                draft.activeSubagents.push(event.agentId);
              }
              break;
            }
            case 'subagent_done': {
              draft.activeSubagents = draft.activeSubagents.filter((id) => id !== event.agentId);
              break;
            }
          }
        });

        return {
          telemetry: nextTelemetry,
          lastError: nextError,
        };
      });
      return undefined;
    },

    clearTelemetry: () => {
      set((state) => {
        if (state.telemetry.activeTool === null && state.telemetry.activeSubagents.length === 0) {
          return state;
        }
        return {
          telemetry: {
            ...state.telemetry,
            activeTool: null,
            activeSubagents: [],
          },
        };
      });
    },

    scrubToTurn: (turnIndex) => {
      set((state) => {
        if (!Number.isInteger(turnIndex) || turnIndex < 0 || turnIndex >= state.history.length) {
          return state;
        }
        const target = state.history[turnIndex];
        if (!target) return state;

        return {
          snapshot: cloneValue(target),
          activeTurnIndex: turnIndex,
          lastError: null,
        };
      });
    },

    restoreHistory: (history, turnIndex) => {
      if (history.length === 0) return;
      const clampedTurn = Number.isInteger(turnIndex)
        ? Math.max(0, Math.min(turnIndex, history.length - 1))
        : history.length - 1;
      const clonedHistory = cloneValue([...history]);
      const target = clonedHistory[clampedTurn];
      if (!target) return;

      set({
        snapshot: cloneValue(target),
        history: clonedHistory,
        activeTurnIndex: clampedTurn,
        lastError: null,
      });
    },

    selectNode: (nodeId, additive = false) => {
      set((state) => {
        if (nodeId !== null && !state.snapshot.nodes[nodeId]) {
          return state;
        }

        const nextSnapshot = produceSnapshotPatch(state.snapshot, (draft) => {
          if (nodeId === null) {
            draft.selection.selectedNodeIds = [];
            return;
          }
          if (!additive) {
            draft.selection.selectedNodeIds = [nodeId];
            return;
          }
          const exists = draft.selection.selectedNodeIds.includes(nodeId);
          draft.selection.selectedNodeIds = exists
            ? draft.selection.selectedNodeIds.filter((id) => id !== nodeId)
            : [...draft.selection.selectedNodeIds, nodeId];
        });

        return { snapshot: nextSnapshot };
      });
    },

    hoverNode: (nodeId) => {
      set((state) => {
        if (nodeId !== null && !state.snapshot.nodes[nodeId]) {
          return state;
        }
        if (state.snapshot.selection.hoveredNodeId === nodeId) {
          return state;
        }

        const nextSnapshot = produceSnapshotPatch(state.snapshot, (draft) => {
          draft.selection.hoveredNodeId = nodeId;
        });

        return { snapshot: nextSnapshot };
      });
    },

    focusNodes: (nodeIds) => {
      set((state) => {
        const nextSnapshot = produceSnapshotPatch(state.snapshot, (draft) => {
          draft.selection.focusedNodeIds = dedupeExistingNodeIds(draft, nodeIds);
        });
        return {
          snapshot: nextSnapshot,
          focusRequestCount:
            nextSnapshot.selection.focusedNodeIds.length > 0
              ? state.focusRequestCount + 1
              : state.focusRequestCount,
        };
      });
    },

    recordManualEdit: (rawEdit) => {
      const parsed = ManualCanvasEditSchema.safeParse(rawEdit);
      if (!parsed.success) return false;
      set((state) => ({
        pendingManualEdits: compactManualEdits([...state.pendingManualEdits, parsed.data]),
      }));
      return true;
    },

    clearManualEdits: () => {
      set({ pendingManualEdits: [] });
    },

    renameNode: (nodeId, nextLabel) => {
      const node = get().snapshot.nodes[nodeId];
      if (!node) {
        return { ok: false, error: `Cannot rename unknown node "${nodeId}"` };
      }
      const trimmed = nextLabel.trim();
      if (trimmed.length === 0) {
        return { ok: false, error: 'Node label cannot be empty' };
      }
      if (trimmed === node.label) {
        return { ok: true, diffSummary: 'No label change' };
      }

      const previousLabel = node.label;
      const result = get().applyCanvasUpdate({
        action: 'patch_scene',
        ops: [
          {
            op: 'update_node',
            id: nodeId,
            changes: { label: trimmed },
          },
        ],
      });

      if (result.ok) {
        get().recordManualEdit({
          kind: 'rename_node',
          nodeId,
          previousLabel,
          nextLabel: trimmed,
          timestamp: Date.now(),
        });
      }
      return result;
    },

    deleteNode: (nodeId) => {
      const node = get().snapshot.nodes[nodeId];
      if (!node) {
        return { ok: false, error: `Cannot delete unknown node "${nodeId}"` };
      }
      const label = node.label;
      const result = get().applyCanvasUpdate({
        action: 'patch_scene',
        ops: [{ op: 'remove_node', id: nodeId }],
      });

      if (result.ok) {
        get().recordManualEdit({
          kind: 'delete_node',
          nodeId,
          label,
          timestamp: Date.now(),
        });
      }
      return result;
    },

    setNodeVisuals: (updates) => {
      set((state) => {
        let changed = false;
        const nextNodes = { ...state.snapshot.nodes };
        for (const [nodeId, visual] of Object.entries(updates)) {
          const existing = nextNodes[nodeId];
          if (!existing) continue;
          const prev = existing.visual;
          if (JSON.stringify(prev) === JSON.stringify(visual)) continue;
          changed = true;
          if (visual) {
            nextNodes[nodeId] = { ...existing, visual };
          } else {
            const copy = { ...existing };
            delete copy.visual;
            nextNodes[nodeId] = copy;
          }
        }
        if (!changed) return state;
        return {
          snapshot: {
            ...state.snapshot,
            nodes: nextNodes,
            measured: {},
          },
        };
      });
    },

    resetScene: (surface = 'graph') => {
      set(createInitialStoreState(surface));
    },
  }));
}

/**
 * Primary shared client store hook for the Vishwakarma living SVG canvas.
 */
export const useSceneStore = createSceneStore('graph');
