import type { CanvasUpdate, SceneSnapshot } from '@/types/scene';

export const AUTO_DECLUTTER_NODE_THRESHOLD = 12;

export interface ClusterProposal {
  groupId: string;
  label: string;
  nodeIds: string[];
}

export interface CritiqueFinding {
  nodeId: string;
  note: string;
  markWarning: boolean;
}

function capitalizeWord(word: string): string {
  if (word.length === 0) return '';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function clusterLabelForKey(key: string): string {
  const friendly: Record<string, string> = {
    gateway: 'Edge & Ingress',
    ingress: 'Edge & Ingress',
    api: 'API Layer',
    service: 'Core Services',
    worker: 'Async Workers',
    queue: 'Messaging & Queues',
    cache: 'Caching Tier',
    database: 'Data & Storage',
    db: 'Data & Storage',
    storage: 'Data & Storage',
    auth: 'Identity & Auth',
    security: 'Identity & Auth',
    default: 'General Components',
  };
  const normalized = key.trim().toLowerCase();
  if (friendly[normalized]) return friendly[normalized];
  const words = normalized.split(/[-_\s]+/).filter(Boolean).map(capitalizeWord);
  return words.length > 0 ? `${words.join(' ')} Group` : 'Component Group';
}

/**
 * Counts active nodes that do not belong to any `SceneGroup`.
 */
export function countUngroupedNodes(
  snapshot: Pick<SceneSnapshot, 'nodes' | 'nodeOrder' | 'groups'>,
): number {
  const grouped = new Set<string>();
  for (const group of Object.values(snapshot.groups)) {
    for (const id of group.nodeIds) grouped.add(id);
  }
  let count = 0;
  for (const id of snapshot.nodeOrder) {
    const node = snapshot.nodes[id];
    if (node && !node.groupId && !grouped.has(id)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Deterministically clusters ungrouped nodes by semantic `kind` (or prefix/chunks)
 * whenever diagrams exceed the declutter threshold (>12 nodes).
 */
export function buildDeclutterClusters(
  snapshot: Pick<SceneSnapshot, 'nodes' | 'nodeOrder' | 'groups'>,
): ClusterProposal[] {
  const grouped = new Set<string>();
  for (const group of Object.values(snapshot.groups)) {
    for (const id of group.nodeIds) grouped.add(id);
  }

  const buckets = new Map<string, string[]>();
  const ungroupedIds: string[] = [];

  for (const id of snapshot.nodeOrder) {
    const node = snapshot.nodes[id];
    if (!node || node.groupId || grouped.has(id)) continue;
    ungroupedIds.push(id);

    const kindKey =
      node.kind && node.kind.trim().toLowerCase() !== 'default'
        ? node.kind.trim().toLowerCase()
        : (id.split('-')[0] || 'general').toLowerCase();
    const list = buckets.get(kindKey) ?? [];
    list.push(id);
    buckets.set(kindKey, list);
  }

  if (ungroupedIds.length < 2) {
    return [];
  }

  const proposals: ClusterProposal[] = [];
  const leftovers: string[] = [];

  for (const [key, ids] of buckets.entries()) {
    if (ids.length >= 2 && ids.length <= 6) {
      proposals.push({
        groupId: `grp-${key.replace(/[^a-z0-9]+/g, '-').slice(0, 20)}`,
        label: clusterLabelForKey(key),
        nodeIds: ids,
      });
    } else if (ids.length > 6) {
      for (let i = 0; i < ids.length; i += 4) {
        const chunk = ids.slice(i, i + 4);
        if (chunk.length >= 2) {
          const part = Math.floor(i / 4) + 1;
          proposals.push({
            groupId: `grp-${key.replace(/[^a-z0-9]+/g, '-').slice(0, 16)}-${part}`,
            label: `${clusterLabelForKey(key)} (${part})`,
            nodeIds: chunk,
          });
        } else {
          leftovers.push(...chunk);
        }
      }
    } else {
      leftovers.push(...ids);
    }
  }

  if (leftovers.length >= 2) {
    for (let i = 0; i < leftovers.length; i += 4) {
      const chunk = leftovers.slice(i, i + 4);
      if (chunk.length >= 2) {
        const idx = proposals.length + 1;
        proposals.push({
          groupId: `grp-cluster-${idx}`,
          label: `Module Cluster ${idx}`,
          nodeIds: chunk,
        });
      }
    }
  }

  return proposals;
}

/**
 * Inspects scene topology and statuses to flag hotspots, single points of failure,
 * and active warnings for burnt-amber `perfect-freehand` Critique annotations.
 */
export function analyzeCritiqueFindings(
  snapshot: Pick<SceneSnapshot, 'nodes' | 'nodeOrder' | 'edges' | 'edgeOrder' | 'annotations'>,
): CritiqueFinding[] {
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();

  for (const edgeId of snapshot.edgeOrder) {
    const edge = snapshot.edges[edgeId];
    if (!edge) continue;
    outDegree.set(edge.source, (outDegree.get(edge.source) ?? 0) + 1);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const annotatedIds = new Set(snapshot.annotations.map((ann) => ann.targetId));
  const findings: CritiqueFinding[] = [];

  for (const nodeId of snapshot.nodeOrder) {
    const node = snapshot.nodes[nodeId];
    if (!node) continue;

    const incoming = inDegree.get(nodeId) ?? 0;
    const outgoing = outDegree.get(nodeId) ?? 0;
    const totalDegree = incoming + outgoing;

    if (node.status === 'warning') {
      findings.push({
        nodeId,
        note: 'Active warning — check failure handling',
        markWarning: true,
      });
    } else if (incoming >= 2 && (node.kind === 'database' || node.kind === 'db' || nodeId.includes('db'))) {
      findings.push({
        nodeId,
        note: `Shared DB contention (${incoming} writers)`,
        markWarning: true,
      });
    } else if (totalDegree >= 3) {
      findings.push({
        nodeId,
        note: `High fan-in/out hub (${totalDegree} links) — SPOF risk`,
        markWarning: true,
      });
    } else if (snapshot.nodeOrder.length >= 2 && totalDegree === 0 && !annotatedIds.has(nodeId)) {
      findings.push({
        nodeId,
        note: 'Isolated node — verify integration path',
        markWarning: false,
      });
    }
  }

  if (findings.length === 0 && snapshot.nodeOrder.length > 0) {
    const targetId = snapshot.nodeOrder[0];
    findings.push({
      nodeId: targetId,
      note: 'Add SLA timeout & circuit-breaker budget',
      markWarning: true,
    });
  }

  return findings.slice(0, 4);
}

/**
 * Builds a semantic `patch_scene` update for offline/instant Critique (`#C05800` circle rings).
 */
export function buildCritiqueCanvasUpdate(
  snapshot: Pick<SceneSnapshot, 'nodes' | 'nodeOrder' | 'edges' | 'edgeOrder' | 'annotations'>,
): { update: CanvasUpdate; summary: string; findings: CritiqueFinding[] } | null {
  const findings = analyzeCritiqueFindings(snapshot);
  if (findings.length === 0) return null;

  const ops: Extract<CanvasUpdate, { action: 'patch_scene' }>['ops'] = [];
  const baseCount = snapshot.annotations.length;

  findings.forEach((finding, index) => {
    if (finding.markWarning) {
      ops.push({
        op: 'update_node',
        id: finding.nodeId,
        changes: { status: 'warning' },
      });
    }
    ops.push({
      op: 'add_annotation',
      id: `critique-${finding.nodeId}-${baseCount + index + 1}`,
      targetId: finding.nodeId,
      style: 'circle',
      color: '#C05800',
      note: finding.note,
    });
  });

  ops.push({
    op: 'focus',
    nodeIds: findings.map((f) => f.nodeId),
  });

  const chipSummary = findings
    .map((f) => `[${snapshot.nodes[f.nodeId]?.label ?? f.nodeId}] (${f.note})`)
    .join(', ');

  return {
    update: { action: 'patch_scene', ops },
    findings,
    summary: `Critique Subagent drew ${findings.length} burnt-amber warning ${findings.length === 1 ? 'circle' : 'circles'}: ${chipSummary}.`,
  };
}

/**
 * Builds a semantic `patch_scene` update clustering >12 nodes into `group_nodes` containers.
 */
export function buildDeclutterCanvasUpdate(
  snapshot: Pick<SceneSnapshot, 'nodes' | 'nodeOrder' | 'groups'>,
): { update: CanvasUpdate; summary: string; clusters: ClusterProposal[] } | null {
  const clusters = buildDeclutterClusters(snapshot);
  if (clusters.length === 0) return null;

  const ops: Extract<CanvasUpdate, { action: 'patch_scene' }>['ops'] = clusters.map((cluster) => ({
    op: 'group_nodes',
    groupId: cluster.groupId,
    label: cluster.label,
    nodeIds: cluster.nodeIds,
  }));

  return {
    update: { action: 'patch_scene', ops },
    clusters,
    summary: `Declutter Subagent organized ${clusters.reduce((sum, c) => sum + c.nodeIds.length, 0)} nodes into ${clusters.length} cohesive clusters (${clusters.map((c) => c.label).join(', ')}).`,
  };
}
