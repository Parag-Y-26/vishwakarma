import { describe, expect, it } from 'vitest';
import {
  CanvasUpdateSchema,
  createEmptySceneSnapshot,
  reduceCanvasUpdate,
  renderCanonicalSceneSummary,
} from './scene.ts';

function initialScene() {
  const snapshot = createEmptySceneSnapshot('graph');
  return reduceCanvasUpdate(snapshot, CanvasUpdateSchema.parse({
    action: 'patch_scene',
    ops: [
      { op: 'add_node', node: { id: 'api', label: 'API', status: 'active' } },
      { op: 'add_node', node: { id: 'db', label: 'Database' } },
      { op: 'add_node', node: { id: 'worker', label: 'Worker' } },
      { op: 'add_edge', edge: { id: 'e-api-db', source: 'api', target: 'db', label: 'SQL' } },
      { op: 'group_nodes', groupId: 'core', label: 'Core', nodeIds: ['api', 'db'] },
      { op: 'add_annotation', id: 'ann-db', targetId: 'db', style: 'circle', note: 'Capacity' },
      { op: 'add_annotation', id: 'ann-worker', targetId: 'worker', style: 'underline' },
      { op: 'focus', nodeIds: ['api'] },
    ],
  }));
}

describe('canvas scene reduction', () => {
  it('accepts the complete semantic patch contract', () => {
    const snapshot = initialScene();
    expect(snapshot.nodeOrder).toEqual(['api', 'db', 'worker']);
    expect(snapshot.edgeOrder).toEqual(['e-api-db']);
    expect(snapshot.groups.core?.nodeIds).toEqual(['api', 'db']);
    expect(snapshot.annotations).toHaveLength(2);
    expect(snapshot.selection.focusedNodeIds).toEqual(['api']);
    expect(snapshot.turn).toBe(1);
  });

  it('preserves entity ids and merges payload on a surface switch', () => {
    const next = reduceCanvasUpdate(initialScene(), {
      action: 'switch_surface',
      surface: 'simulation',
      reason: 'Stress test throughput',
      carryOverIds: ['api', 'db'],
      payload: {
        nodes: [{ id: 'load', label: 'Load Generator', kind: 'default', status: 'normal' }],
        edges: [{ id: 'e-load-api', source: 'load', target: 'api' }],
        config: { requestsPerSecond: 500 },
      },
    });
    expect(next.activeSurface).toBe('simulation');
    expect(next.nodeOrder).toEqual(['api', 'db', 'load']);
    expect(next.edges['e-api-db']).toBeDefined();
    expect(next.edges['e-load-api']).toBeDefined();
    expect(next.payload?.config).toEqual({ requestsPerSecond: 500 });
    expect(next.turn).toBe(2);
  });

  it('updates only explicitly supplied node changes', () => {
    const next = reduceCanvasUpdate(initialScene(), {
      action: 'patch_scene',
      ops: [{ op: 'update_node', id: 'api', changes: { subtitle: 'Ingress' } }],
    });
    expect(next.nodes.api).toMatchObject({ label: 'API', status: 'active', subtitle: 'Ingress' });
    expect(next.nodes.db?.status).toBe('normal');
  });

  it('cascades removal without deleting unrelated annotations', () => {
    const next = reduceCanvasUpdate(initialScene(), {
      action: 'patch_scene',
      ops: [{ op: 'remove_node', id: 'db' }],
    });
    expect(next.nodeOrder).toEqual(['api', 'worker']);
    expect(next.edgeOrder).toEqual([]);
    expect(next.groups.core).toBeDefined();
    expect(next.annotations.map((entry) => entry.id)).toEqual(['ann-worker']);
  });

  it('drops dangling edges and empty groups safely', () => {
    const next = reduceCanvasUpdate(initialScene(), {
      action: 'patch_scene',
      ops: [
        { op: 'remove_node', id: 'api' },
        { op: 'remove_node', id: 'db' },
        { op: 'add_edge', edge: { id: 'bad', source: 'api', target: 'worker' } },
      ],
    });
    expect(next.groups.core).toBeUndefined();
    expect(next.annotations.map((entry) => entry.id)).toEqual(['ann-worker']);
    expect(next.edges.bad).toBeUndefined();
  });

  it('rejects malformed tool input before reduction', () => {
    expect(CanvasUpdateSchema.safeParse({ action: 'patch_scene', ops: [{ op: 'add_node' }] }).success).toBe(false);
    expect(CanvasUpdateSchema.safeParse({ action: 'switch_surface', surface: 'unknown', reason: 'x' }).success).toBe(false);
  });
});

describe('canonical scene summaries', () => {
  it('emits valid bounded Scene Graph JSON', () => {
    const summary = renderCanonicalSceneSummary(initialScene(), 240);
    expect(summary.length).toBeLessThanOrEqual(240);
    const parsed = JSON.parse(summary) as { s: string };
    expect(parsed.s).toBe('graph');
    expect(summary).not.toContain('<');
  });

  it('degrades to a minimal valid object under a tiny budget', () => {
    expect(renderCanonicalSceneSummary(initialScene(), 2)).toBe('{}');
    expect(() => renderCanonicalSceneSummary(initialScene(), 1)).toThrow(RangeError);
  });
});
