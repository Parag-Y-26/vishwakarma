import { describe, expect, it } from 'vitest';
import { solveSceneLayout } from '@/engine/layoutSolver';
import { measureEdgePill } from '@/engine/pretextMeasurer';
import {
  SceneLayoutSchema,
  type MeasuredText,
  type PositionedNode,
  type SceneEdge,
  type SceneGroup,
  type SceneNode,
} from '@/types/scene';

function makeMeasured(width: number, height: number, text = 'Node'): MeasuredText {
  return {
    lines: [{ text, width: Math.max(0, width - 32), start: { segmentIndex: 0, graphemeIndex: 0 }, end: { segmentIndex: 1, graphemeIndex: 0 } }],
    width,
    height,
    lineHeight: 20,
    lineCount: 1,
    font: '600 14px Inter, system-ui, sans-serif',
  };
}

function makeNode(id: string, label: string, groupId?: string): SceneNode {
  return {
    id,
    label,
    kind: 'default',
    status: 'normal',
    ...(groupId ? { groupId } : {}),
  };
}

function boxesOverlap(a: PositionedNode, b: PositionedNode): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function isPointNearBox(point: { x: number; y: number }, box: PositionedNode, tolerance = 2): boolean {
  return (
    point.x >= box.x - tolerance &&
    point.x <= box.x + box.width + tolerance &&
    point.y >= box.y - tolerance &&
    point.y <= box.y + box.height + tolerance
  );
}

describe('layoutSolver', () => {
  it('returns an empty SceneLayout when nodeOrder is empty or contains only missing IDs', async () => {
    const empty = await solveSceneLayout({
      nodes: {},
      nodeOrder: [],
      edges: {},
      edgeOrder: [],
      groups: {},
      measured: {},
    });

    expect(empty).toEqual({ nodes: {}, edges: [], groups: {} });
    expect(SceneLayoutSchema.safeParse(empty).success).toBe(true);

    const missingOnly = await solveSceneLayout({
      nodes: { a: makeNode('a', 'Alpha') },
      nodeOrder: ['ghost'],
      edges: {},
      edgeOrder: [],
      groups: {},
      measured: {},
    });

    expect(missingOnly).toEqual({ nodes: {}, edges: [], groups: {} });
  });

  it('falls back to 180x68 dimensions when measured boxes are missing', async () => {
    const layout = await solveSceneLayout({
      nodes: { a: makeNode('a', 'API Gateway') },
      nodeOrder: ['a'],
      edges: {},
      edgeOrder: [],
      groups: {},
      measured: {},
    });

    expect(layout.nodes.a.width).toBe(180);
    expect(layout.nodes.a.height).toBe(68);
    expect(Number.isFinite(layout.nodes.a.x)).toBe(true);
    expect(Number.isFinite(layout.nodes.a.y)).toBe(true);
    expect(SceneLayoutSchema.safeParse(layout).success).toBe(true);
  });

  it('lays out a multi-node DAG in RIGHT and DOWN directions using custom measured dimensions', async () => {
    const nodes: Record<string, SceneNode> = {
      ingest: makeNode('ingest', 'Event Ingest'),
      workerA: makeNode('workerA', 'Enrichment Worker'),
      workerB: makeNode('workerB', 'Fraud Scorer'),
      sink: makeNode('sink', 'Postgres Warehouse'),
    };
    const measured: Record<string, MeasuredText> = {
      ingest: makeMeasured(220, 74, 'Event Ingest'),
      workerA: makeMeasured(196, 84, 'Enrichment Worker'),
      workerB: makeMeasured(172, 62, 'Fraud Scorer'),
      sink: makeMeasured(250, 92, 'Postgres Warehouse'),
    };
    const edges: Record<string, SceneEdge> = {
      e1: { id: 'e1', source: 'ingest', target: 'workerA', label: 'Kafka', status: 'active' },
      e2: { id: 'e2', source: 'ingest', target: 'workerB', label: 'gRPC', dashed: true },
      e3: { id: 'e3', source: 'workerA', target: 'sink', label: 'Batch' },
      e4: { id: 'e4', source: 'workerB', target: 'sink' },
      e5: { id: 'e5', source: 'ingest', target: 'sink', label: 'Audit Log', status: 'warning' },
    };

    const rightLayout = await solveSceneLayout(
      {
        nodes,
        nodeOrder: ['ingest', 'workerA', 'workerB', 'sink'],
        edges,
        edgeOrder: ['e1', 'e2', 'e3', 'e4', 'e5'],
        groups: {},
        measured,
      },
      { direction: 'RIGHT', nodeSpacing: 48, layerSpacing: 84 },
    );

    expect(SceneLayoutSchema.safeParse(rightLayout).success).toBe(true);
    expect(rightLayout.nodes.ingest.width).toBe(220);
    expect(rightLayout.nodes.ingest.height).toBe(74);
    expect(rightLayout.nodes.sink.width).toBe(250);
    expect(rightLayout.nodes.sink.height).toBe(92);

    // Topological progression left -> right
    expect(rightLayout.nodes.ingest.x + rightLayout.nodes.ingest.width).toBeLessThan(
      rightLayout.nodes.workerA.x,
    );
    expect(rightLayout.nodes.workerA.x + rightLayout.nodes.workerA.width).toBeLessThan(
      rightLayout.nodes.sink.x,
    );

    // No overlapping nodes
    const positionedList = Object.values(rightLayout.nodes);
    for (let i = 0; i < positionedList.length; i += 1) {
      for (let j = i + 1; j < positionedList.length; j += 1) {
        expect(boxesOverlap(positionedList[i], positionedList[j])).toBe(false);
      }
    }

    // Smooth SVG path + labelPosition + preserved edge metadata
    expect(rightLayout.edges).toHaveLength(5);
    for (const routed of rightLayout.edges) {
      expect(routed.path.startsWith('M')).toBe(true);
      expect(routed.points.length).toBeGreaterThanOrEqual(2);
      expect(routed.labelPosition).toBeDefined();
      expect(Number.isFinite(routed.labelPosition?.x)).toBe(true);
      expect(Number.isFinite(routed.labelPosition?.y)).toBe(true);

      const srcBox = rightLayout.nodes[routed.source];
      const dstBox = rightLayout.nodes[routed.target];
      expect(isPointNearBox(routed.points[0], srcBox)).toBe(true);
      expect(isPointNearBox(routed.points[routed.points.length - 1], dstBox)).toBe(true);
    }

    const skipEdge = rightLayout.edges.find((e) => e.id === 'e5');
    expect(skipEdge?.status).toBe('warning');
    expect(skipEdge?.label).toBe('Audit Log');
    expect(skipEdge?.path).toContain('C');

    const dashedEdge = rightLayout.edges.find((e) => e.id === 'e2');
    expect(dashedEdge?.dashed).toBe(true);

    // DOWN direction
    const downLayout = await solveSceneLayout(
      {
        nodes,
        nodeOrder: ['ingest', 'workerA', 'workerB', 'sink'],
        edges,
        edgeOrder: ['e1', 'e2', 'e3', 'e4'],
        groups: {},
        measured,
      },
      { direction: 'DOWN' },
    );

    expect(SceneLayoutSchema.safeParse(downLayout).success).toBe(true);
    expect(downLayout.nodes.ingest.y + downLayout.nodes.ingest.height).toBeLessThan(
      downLayout.nodes.workerA.y,
    );
    expect(downLayout.nodes.workerA.y + downLayout.nodes.workerA.height).toBeLessThan(
      downLayout.nodes.sink.y,
    );
  });

  it('converts compound SceneGroup nodes and intra-group edges into absolute canvas coordinates', async () => {
    const nodes: Record<string, SceneNode> = {
      auth: makeNode('auth', 'Auth Service', 'core'),
      db: makeNode('db', 'Primary DB', 'core'),
      cdn: makeNode('cdn', 'Edge CDN'),
    };
    const groups: Record<string, SceneGroup> = {
      core: {
        id: 'core',
        label: 'Core Cluster',
        nodeIds: ['auth', 'db', 'nonexistent-member'],
      },
    };
    const edges: Record<string, SceneEdge> = {
      eIntra: { id: 'eIntra', source: 'auth', target: 'db', label: 'SQL' },
      eCross: { id: 'eCross', source: 'cdn', target: 'auth', label: 'HTTPS' },
    };
    const measured: Record<string, MeasuredText> = {
      auth: makeMeasured(168, 64, 'Auth Service'),
      db: makeMeasured(156, 60, 'Primary DB'),
      cdn: makeMeasured(144, 58, 'Edge CDN'),
    };

    const groupPadding = 28;
    const layout = await solveSceneLayout(
      {
        nodes,
        nodeOrder: ['cdn', 'auth', 'db'],
        edges,
        edgeOrder: ['eCross', 'eIntra'],
        groups,
        measured,
      },
      { direction: 'RIGHT', groupPadding },
    );

    expect(SceneLayoutSchema.safeParse(layout).success).toBe(true);
    const coreGroup = layout.groups?.core;
    expect(coreGroup).toBeDefined();
    if (!coreGroup) return;

    const auth = layout.nodes.auth;
    const db = layout.nodes.db;
    const cdn = layout.nodes.cdn;

    expect(auth.groupId).toBe('core');
    expect(db.groupId).toBe('core');
    expect(cdn.groupId).toBeUndefined();

    // Child nodes must lie inside the parent group's absolute bounds with padding
    expect(auth.x).toBeGreaterThanOrEqual(coreGroup.x + groupPadding - 1e-6);
    expect(auth.y).toBeGreaterThanOrEqual(coreGroup.y + groupPadding - 1e-6);
    expect(auth.x + auth.width).toBeLessThanOrEqual(coreGroup.x + coreGroup.width - groupPadding + 1e-6);
    expect(auth.y + auth.height).toBeLessThanOrEqual(coreGroup.y + coreGroup.height - groupPadding + 1e-6);

    expect(db.x).toBeGreaterThanOrEqual(coreGroup.x + groupPadding - 1e-6);
    expect(db.y).toBeGreaterThanOrEqual(coreGroup.y + groupPadding - 1e-6);
    expect(db.x + db.width).toBeLessThanOrEqual(coreGroup.x + coreGroup.width - groupPadding + 1e-6);
    expect(db.y + db.height).toBeLessThanOrEqual(coreGroup.y + coreGroup.height - groupPadding + 1e-6);

    // Intra-group edge must be translated from group-local coordinates into absolute coordinates
    const intraEdge = layout.edges.find((e) => e.id === 'eIntra');
    expect(intraEdge).toBeDefined();
    if (!intraEdge) return;
    expect(isPointNearBox(intraEdge.points[0], auth)).toBe(true);
    expect(isPointNearBox(intraEdge.points[intraEdge.points.length - 1], db)).toBe(true);
    expect(intraEdge.labelPosition).toBeDefined();
    if (intraEdge.labelPosition) {
      expect(intraEdge.labelPosition.x).toBeGreaterThanOrEqual(auth.x);
      expect(intraEdge.labelPosition.x).toBeLessThanOrEqual(db.x + db.width);
    }

    // Cross-boundary edge must connect CDN to Auth in root coordinate space
    const crossEdge = layout.edges.find((e) => e.id === 'eCross');
    expect(crossEdge).toBeDefined();
    if (!crossEdge) return;
    expect(isPointNearBox(crossEdge.points[0], cdn)).toBe(true);
    expect(isPointNearBox(crossEdge.points[crossEdge.points.length - 1], auth)).toBe(true);
  });

  it('supports nested compound groups and guards against unknown groupIds, empty groups, and parent cycles', async () => {
    const nodes: Record<string, SceneNode> = {
      n1: makeNode('n1', 'Shard 1', 'inner'),
      n2: makeNode('n2', 'Shard 2', 'inner'),
      n3: makeNode('n3', 'Orphan Group Node', 'unknown-group'),
    };
    const groups: Record<string, SceneGroup> = {
      outer: { id: 'outer', label: 'Region US-East', nodeIds: [] },
      inner: { id: 'inner', label: 'Availability Zone A', nodeIds: ['n1', 'n2'], parentGroupId: 'outer' },
      emptyGroup: { id: 'emptyGroup', label: 'Empty', nodeIds: ['missing'] },
      cycleA: { id: 'cycleA', label: 'Cycle A', nodeIds: [], parentGroupId: 'cycleB' },
      cycleB: { id: 'cycleB', label: 'Cycle B', nodeIds: [], parentGroupId: 'cycleA' },
    };
    const edges: Record<string, SceneEdge> = {
      e1: { id: 'e1', source: 'n1', target: 'n2', label: 'Sync' },
    };

    const layout = await solveSceneLayout({
      nodes,
      nodeOrder: ['n1', 'n2', 'n3'],
      edges,
      edgeOrder: ['e1'],
      groups,
      measured: {},
    });

    expect(SceneLayoutSchema.safeParse(layout).success).toBe(true);
    expect(layout.nodes.n3.groupId).toBeUndefined();
    expect(layout.groups?.emptyGroup).toBeUndefined();
    expect(layout.groups?.cycleA).toBeUndefined();
    expect(layout.groups?.outer).toBeDefined();
    expect(layout.groups?.inner).toBeDefined();

    const outer = layout.groups?.outer;
    const inner = layout.groups?.inner;
    if (outer && inner) {
      expect(inner.x).toBeGreaterThan(outer.x);
      expect(inner.y).toBeGreaterThan(outer.y);
      expect(inner.x + inner.width).toBeLessThan(outer.x + outer.width);
      expect(inner.y + inner.height).toBeLessThan(outer.y + outer.height);
      expect(layout.nodes.n1.x).toBeGreaterThan(inner.x);
      expect(layout.nodes.n1.y).toBeGreaterThan(inner.y);
    }
  });

  it('filters dangling edges, handles self-loops, and deduplicates repeated node/edge IDs', async () => {
    const nodes: Record<string, SceneNode> = {
      a: makeNode('a', 'Queue'),
      b: makeNode('b', 'Consumer'),
      hidden: makeNode('hidden', 'Unordered Node'),
    };
    const edges: Record<string, SceneEdge> = {
      valid: { id: 'valid', source: 'a', target: 'b', label: 'Consume' },
      selfLoop: { id: 'selfLoop', source: 'a', target: 'a', label: 'Retry' },
      danglingSource: { id: 'danglingSource', source: 'missing', target: 'b' },
      danglingTarget: { id: 'danglingTarget', source: 'a', target: 'missing' },
      unorderedTarget: { id: 'unorderedTarget', source: 'a', target: 'hidden' },
    };

    const layout = await solveSceneLayout({
      nodes,
      nodeOrder: ['a', 'b', 'a'],
      edges,
      edgeOrder: ['valid', 'danglingSource', 'danglingTarget', 'unorderedTarget', 'selfLoop', 'valid'],
      groups: {},
      measured: {},
    });

    expect(SceneLayoutSchema.safeParse(layout).success).toBe(true);
    expect(Object.keys(layout.nodes)).toEqual(['a', 'b']);
    expect(layout.edges.map((e) => e.id)).toEqual(['valid', 'selfLoop']);

    for (const edge of layout.edges) {
      expect(edge.path.length).toBeGreaterThan(0);
      expect(edge.labelPosition).toBeDefined();
    }
  });

  it('handles shared IDs between a node and a group without ELK ID collisions', async () => {
    const nodes: Record<string, SceneNode> = {
      core: makeNode('core', 'Core Service', 'core'),
      edge: makeNode('edge', 'Edge Proxy'),
    };
    const groups: Record<string, SceneGroup> = {
      core: { id: 'core', label: 'Core Group', nodeIds: ['core'] },
    };
    const edges: Record<string, SceneEdge> = {
      core: { id: 'core', source: 'edge', target: 'core', label: 'Route' },
    };

    const layout = await solveSceneLayout({
      nodes,
      nodeOrder: ['edge', 'core'],
      edges,
      edgeOrder: ['core'],
      groups,
      measured: {},
    });

    expect(SceneLayoutSchema.safeParse(layout).success).toBe(true);
    expect(layout.groups?.core).toBeDefined();
    expect(layout.nodes.core.groupId).toBe('core');
    expect(layout.edges).toHaveLength(1);
    expect(layout.edges[0].path.startsWith('M')).toBe(true);
  });

  it('uses Pretext measureEdgePill width so long edge labels expand inter-layer spacing', async () => {
    const longLabel = 'mTLS gRPC stream · 18.4k req/s';
    const expectedPill = measureEdgePill(longLabel);
    const nodes: Record<string, SceneNode> = {
      src: makeNode('src', 'Gateway'),
      dst: makeNode('dst', 'Ledger'),
    };
    const edges: Record<string, SceneEdge> = {
      e1: { id: 'e1', source: 'src', target: 'dst', label: longLabel },
    };

    const layout = await solveSceneLayout(
      {
        nodes,
        nodeOrder: ['src', 'dst'],
        edges,
        edgeOrder: ['e1'],
        groups: {},
        measured: {},
      },
      { direction: 'RIGHT', layerSpacing: 40 },
    );

    const horizontalGap = layout.nodes.dst.x - (layout.nodes.src.x + layout.nodes.src.width);
    expect(horizontalGap).toBeGreaterThanOrEqual(expectedPill.width);
  });
});
