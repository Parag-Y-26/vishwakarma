import { z } from 'zod';
import type { ObjectJsonSchema } from '@deepseek-ai/dsh-tools';
import type { SceneSnapshot } from '../../../web/src/types/scene.ts';
import type { CanvasUpdate } from '../../vishwakarma-canvas/src/scene.ts';

export const BURNT_AMBER_HEX = '#C05800';
export const DEFAULT_AUTO_DECLUTTER_THRESHOLD = 12;

export const CRITIQUE_OUTPUT_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    findings: {
      type: 'array',
      description: 'At most 6 key risk or bottleneck findings.',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nodeId: { type: 'string' },
          note: { type: 'string', description: 'Concise note <= 52 chars.' },
          markWarning: { type: 'boolean' },
        },
        required: ['nodeId', 'note', 'markWarning'],
      },
    },
  },
  required: ['findings'],
};

export const DECLUTTER_OUTPUT_SCHEMA: ObjectJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    clusters: {
      type: 'array',
      description: 'Semantic groups covering crowded ungrouped nodes (2-6 nodes per cluster).',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          groupId: { type: 'string' },
          label: { type: 'string' },
          nodeIds: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['groupId', 'label', 'nodeIds'],
      },
    },
  },
  required: ['clusters'],
};

const CritiqueStructuredSchema = z.object({
  findings: z.array(
    z.object({
      nodeId: z.string().trim().min(1),
      note: z.string().trim().min(1).max(80),
      markWarning: z.boolean().default(true),
    }),
  ),
});

const DeclutterStructuredSchema = z.object({
  clusters: z.array(
    z.object({
      groupId: z.string().trim().min(1),
      label: z.string().trim().min(1).max(60),
      nodeIds: z.array(z.string().trim().min(1)).min(1),
    }),
  ),
});

type PatchOp = Extract<CanvasUpdate, { action: 'patch_scene' }>['ops'][number];

function slugifyId(value: string): string {
  const slug = value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug.slice(0, 32) : 'cluster';
}

function summarizeSceneForChild(snapshot: SceneSnapshot): string {
  const nodes = snapshot.nodeOrder.flatMap((id) => {
    const node = snapshot.nodes[id];
    if (!node) return [];
    return [{
      id: node.id,
      label: node.label,
      kind: node.kind,
      status: node.status,
      ...(node.groupId ? { groupId: node.groupId } : {}),
    }];
  });
  const edges = snapshot.edgeOrder.flatMap((id) => {
    const edge = snapshot.edges[id];
    if (!edge) return [];
    return [{ s: edge.source, t: edge.target, ...(edge.label ? { label: edge.label } : {}) }];
  });
  return JSON.stringify({ surface: snapshot.activeSurface, nodes, edges, groups: Object.values(snapshot.groups) });
}

/** Count active nodes that are not yet assigned to any group container. */
export function countUngroupedNodes(snapshot: SceneSnapshot): number {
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

/** Build the focused prompt for the isolated Critique child agent. */
export function buildCritiquePrompt(snapshot: SceneSnapshot, focusHint?: string): string {
  const lines = [
    'You are the Vishwakarma Critique Subagent.',
    'Review this semantic canvas JSON for bottlenecks, single points of failure, missing fault isolation, or risky coupling.',
    'Return ONLY valid structured output via submit_output matching the JSON schema.',
    'Keep each `note` under 52 characters so it fits cleanly inside an amber canvas badge.',
    focusHint && focusHint.trim().length > 0 ? `Review focus: ${focusHint.trim()}` : '',
    `Scene JSON: ${summarizeSceneForChild(snapshot)}`,
  ];
  return lines.filter(Boolean).join('\n');
}

/** Build the focused prompt for the isolated Declutter child agent. */
export function buildDeclutterPrompt(snapshot: SceneSnapshot): string {
  return [
    'You are the Vishwakarma Declutter Subagent.',
    'Cluster the scene nodes into clean, non-overlapping semantic groups (2-6 nodes per cluster, lowercase kebab groupId like "grp-ingress").',
    'Return ONLY valid structured output via submit_output matching the JSON schema.',
    `Scene JSON: ${summarizeSceneForChild(snapshot)}`,
  ].join('\n');
}

/** Convert structured Critique child output into validated burnt-amber circle annotation ops. */
export function critiqueResultToOps(snapshot: SceneSnapshot, structured: unknown): PatchOp[] {
  const parsed = CritiqueStructuredSchema.safeParse(structured);
  if (!parsed.success) return [];

  const ops: PatchOp[] = [];
  const existingCount = snapshot.annotations.length;
  const seenNodes = new Set<string>();

  for (const finding of parsed.data.findings) {
    if (!snapshot.nodes[finding.nodeId] || seenNodes.has(finding.nodeId)) continue;
    seenNodes.add(finding.nodeId);

    if (finding.markWarning) {
      ops.push({
        op: 'update_node',
        id: finding.nodeId,
        changes: { status: 'warning' },
      });
    }
    ops.push({
      op: 'add_annotation',
      id: `critique-${finding.nodeId}-${existingCount + ops.length + 1}`,
      targetId: finding.nodeId,
      style: 'circle',
      color: BURNT_AMBER_HEX,
      note: finding.note,
    });
  }

  if (seenNodes.size > 0) {
    ops.push({ op: 'focus', nodeIds: [...seenNodes] });
  }
  return ops;
}

/** Deterministic kind/topology grouping used if a child returns empty or partial clusters. */
export function fallbackDeclutterOps(snapshot: SceneSnapshot): PatchOp[] {
  const buckets = new Map<string, string[]>();
  const grouped = new Set<string>();
  for (const group of Object.values(snapshot.groups)) {
    for (const id of group.nodeIds) grouped.add(id);
  }

  for (const id of snapshot.nodeOrder) {
    const node = snapshot.nodes[id];
    if (!node || node.groupId || grouped.has(id)) continue;
    const key = node.kind.trim().toLowerCase() !== 'default'
      ? node.kind.trim().toLowerCase()
      : (id.split('-')[0] || 'core');
    const existing = buckets.get(key) ?? [];
    existing.push(id);
    buckets.set(key, existing);
  }

  const ops: PatchOp[] = [];
  const leftovers: string[] = [];
  for (const [key, nodeIds] of buckets.entries()) {
    if (nodeIds.length >= 2) {
      for (let i = 0; i < nodeIds.length; i += 5) {
        const chunk = nodeIds.slice(i, i + 5);
        if (chunk.length >= 2) {
          const suffix = i === 0 ? '' : `-${Math.floor(i / 5) + 1}`;
          ops.push({
            op: 'group_nodes',
            groupId: `grp-${slugifyId(key)}${suffix}`,
            label: `${key.charAt(0).toUpperCase()}${key.slice(1)} Layer`,
            nodeIds: chunk,
          });
        } else {
          leftovers.push(...chunk);
        }
      }
    } else {
      leftovers.push(...nodeIds);
    }
  }

  for (let i = 0; i < leftovers.length; i += 4) {
    const chunk = leftovers.slice(i, i + 4);
    if (chunk.length >= 2) {
      ops.push({
        op: 'group_nodes',
        groupId: `grp-cluster-${ops.length + 1}`,
        label: `Cluster ${ops.length + 1}`,
        nodeIds: chunk,
      });
    }
  }
  return ops;
}

/** Convert structured Declutter child output into non-overlapping valid group_nodes ops. */
export function declutterResultToOps(snapshot: SceneSnapshot, structured: unknown): PatchOp[] {
  const parsed = DeclutterStructuredSchema.safeParse(structured);
  if (!parsed.success) return [];

  const claimed = new Set<string>();
  const ops: PatchOp[] = [];

  for (const cluster of parsed.data.clusters) {
    const validIds = [...new Set(cluster.nodeIds)].filter(
      (id) => snapshot.nodes[id] !== undefined && !claimed.has(id),
    );
    if (validIds.length < 2) continue;
    for (const id of validIds) claimed.add(id);
    ops.push({
      op: 'group_nodes',
      groupId: slugifyId(cluster.groupId),
      label: cluster.label,
      nodeIds: validIds,
    });
  }
  return ops;
}
