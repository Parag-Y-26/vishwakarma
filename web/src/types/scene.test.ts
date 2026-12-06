import { describe, expect, it } from 'vitest';
import {
  CanvasUpdateSchema,
  MeasuredTextSchema,
  PositionedNodeSchema,
  RoutedEdgeSchema,
  SceneAnnotationSchema,
  SceneEdgeSchema,
  SceneGroupSchema,
  SceneNodeSchema,
  SceneSnapshotSchema,
  SurfaceTypeSchema,
  createEmptySceneSnapshot,
} from '@/types/scene';

describe('scene schemas', () => {
  it('validates all 8 supported surface types', () => {
    const surfaces = [
      'graph',
      'simulation',
      'editorial',
      'stepper',
      'decision',
      'wireframe',
      'timeline',
      'whiteboard',
    ] as const;

    for (const surface of surfaces) {
      expect(SurfaceTypeSchema.parse(surface)).toBe(surface);
    }

    expect(SurfaceTypeSchema.safeParse('unknown').success).toBe(false);
  });

  it('parses SceneNode with defaults and preserves partial update_node changes without clobbering defaults', () => {
    const node = SceneNodeSchema.parse({ id: 'api', label: 'API Gateway' });
    expect(node).toEqual({
      id: 'api',
      label: 'API Gateway',
      kind: 'default',
      status: 'normal',
    });

    const patch = CanvasUpdateSchema.parse({
      action: 'patch_scene',
      ops: [
        {
          op: 'update_node',
          id: 'api',
          changes: { label: 'Edge Gateway' },
        },
      ],
    });

    expect(patch.action).toBe('patch_scene');
    if (patch.action === 'patch_scene') {
      const op = patch.ops[0];
      expect(op.op).toBe('update_node');
      if (op.op === 'update_node') {
        expect(op.changes).toEqual({ label: 'Edge Gateway' });
        expect('status' in op.changes).toBe(false);
        expect('kind' in op.changes).toBe(false);
      }
    }
  });

  it('validates switch_surface both with and without payload (wire compatibility)', () => {
    const pluginCompat = CanvasUpdateSchema.parse({
      action: 'switch_surface',
      surface: 'simulation',
      reason: 'User asked to stress-test throughput',
      carryOverIds: ['api', 'db'],
    });
    expect(pluginCompat.action).toBe('switch_surface');

    const withPayload = CanvasUpdateSchema.parse({
      action: 'switch_surface',
      surface: 'decision',
      reason: 'Compare database engines',
      carryOverIds: ['db'],
      payload: {
        title: 'Storage Trade-offs',
        config: {
          xAxis: 'Operational Complexity',
          yAxis: 'Write Throughput',
          weights: [0.6, 0.4],
        },
      },
    });
    expect(withPayload.action).toBe('switch_surface');
  });

  it('validates all 7 patch_scene operations', () => {
    const result = CanvasUpdateSchema.safeParse({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: { id: 'n1', label: 'Ingress', status: 'active' } },
        { op: 'update_node', id: 'n1', changes: { subtitle: '4k rps' } },
        { op: 'add_edge', edge: { id: 'e1', source: 'n1', target: 'n2', label: 'gRPC' } },
        { op: 'group_nodes', groupId: 'g1', label: 'Core Tier', nodeIds: ['n1', 'n2'] },
        { op: 'add_annotation', targetId: 'n1', style: 'circle', note: 'Bottleneck' },
        { op: 'focus', nodeIds: ['n1'] },
        { op: 'remove_node', id: 'n2' },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('rejects invalid operations and empty identifiers', () => {
    expect(SceneNodeSchema.safeParse({ id: '', label: 'Valid' }).success).toBe(false);
    expect(SceneEdgeSchema.safeParse({ id: 'e1', source: '', target: 'n2' }).success).toBe(false);
    expect(SceneGroupSchema.safeParse({ id: 'g1', label: '', nodeIds: [] }).success).toBe(false);
    expect(
      SceneAnnotationSchema.safeParse({ id: 'a1', targetId: 'n1', style: 'squiggly' }).success,
    ).toBe(false);
  });

  it('validates MeasuredText, PositionedNode, RoutedEdge, and SceneSnapshot', () => {
    const measured = MeasuredTextSchema.parse({
      lines: [
        {
          text: 'API Gateway',
          width: 96.4,
          start: { segmentIndex: 0, graphemeIndex: 0 },
          end: { segmentIndex: 2, graphemeIndex: 0 },
        },
      ],
      width: 128.4,
      height: 52,
      lineHeight: 20,
      lineCount: 1,
      font: '600 14px Inter',
    });

    const positioned = PositionedNodeSchema.parse({
      id: 'api',
      x: 40,
      y: 80,
      width: measured.width,
      height: measured.height,
    });

    const routed = RoutedEdgeSchema.parse({
      id: 'e1',
      source: 'api',
      target: 'db',
      label: 'SQL',
      points: [
        { x: 168.4, y: 106 },
        { x: 240, y: 106 },
      ],
      path: 'M168.4,106L240,106',
      labelPosition: { x: 204.2, y: 106 },
    });

    const snapshot = createEmptySceneSnapshot('graph');
    snapshot.nodes.api = SceneNodeSchema.parse({ id: 'api', label: 'API Gateway' });
    snapshot.nodeOrder.push('api');
    snapshot.measured.api = measured;
    snapshot.layout.nodes.api = positioned;
    snapshot.layout.edges.push(routed);

    const parsedSnapshot = SceneSnapshotSchema.parse(snapshot);
    expect(parsedSnapshot.activeSurface).toBe('graph');
    expect(parsedSnapshot.layout.nodes.api.width).toBe(128.4);
    expect(parsedSnapshot.layout.edges[0].path).toBe('M168.4,106L240,106');
  });
});
