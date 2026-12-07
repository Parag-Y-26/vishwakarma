import { beforeEach, describe, expect, it } from 'vitest';
import { PHASE1_DEMO_SEQUENCE, PHASE1_DEMO_STEPS } from '@/engine/demoPatches';
import {
  createSceneStore,
  useSceneStore,
  type CordisStreamEvent,
} from '@/store/sceneStore';
import {
  CanvasUpdateSchema,
  SceneSnapshotSchema,
  type MeasuredText,
  type SceneLayout,
} from '@/types/scene';

function makeMeasured(label: string, width = 160, height = 56): MeasuredText {
  return {
    lines: [{ text: label, width: width - 32 }],
    width,
    height,
    lineHeight: 20,
    lineCount: 1,
    font: '600 14px Inter',
  };
}

describe('sceneStore', () => {
  let store: ReturnType<typeof createSceneStore>;

  beforeEach(() => {
    store = createSceneStore('graph');
  });

  it('starts with an empty valid SceneSnapshot at turn 0 in history', () => {
    const state = store.getState();
    expect(state.snapshot.activeSurface).toBe('graph');
    expect(state.snapshot.turn).toBe(0);
    expect(state.history).toHaveLength(1);
    expect(state.activeTurnIndex).toBe(0);
    expect(state.lastError).toBeNull();
    expect(state.telemetry).toEqual({
      activeTool: null,
      activeSubagents: [],
      lastEventAt: null,
    });
    expect(SceneSnapshotSchema.safeParse(state.snapshot).success).toBe(true);
  });

  it('rejects malformed updates with Zod without corrupting snapshot or history', () => {
    const validSetup = store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'api', label: 'API Gateway' } }],
    });
    expect(validSetup.ok).toBe(true);

    const beforeSnapshot = structuredClone(store.getState().snapshot);
    const beforeHistoryLen = store.getState().history.length;

    const malformedInputs: unknown[] = [
      null,
      'not-an-object',
      {},
      { action: 'unknown_action' },
      { action: 'switch_surface', surface: 'hologram', reason: 'invalid surface' },
      { action: 'switch_surface', surface: 'graph' },
      { action: 'patch_scene', ops: [{ op: 'add_node', node: { id: '', label: 'Empty ID' } }] },
      {
        action: 'patch_scene',
        ops: [{ op: 'update_node', id: 'api', changes: { status: 'broken' } }],
      },
      {
        action: 'patch_scene',
        ops: [{ op: 'add_node', node: { id: 'bad', label: 'Bad Meta', meta: { x: Number.NaN } } }],
      },
    ];

    for (const bad of malformedInputs) {
      const res = store.getState().applyCanvasUpdate(bad);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('Invalid CanvasUpdate');
        expect(store.getState().lastError).toBe(res.error);
      }
      expect(store.getState().snapshot).toEqual(beforeSnapshot);
      expect(store.getState().history).toHaveLength(beforeHistoryLen);
      expect(store.getState().activeTurnIndex).toBe(1);
    }

    const recovery = store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [{ op: 'update_node', id: 'api', changes: { status: 'active' } }],
    });
    expect(recovery.ok).toBe(true);
    expect(store.getState().lastError).toBeNull();
    expect(store.getState().snapshot.nodes.api.status).toBe('active');
  });

  it('applies all patch_scene operations and ignores unsafe missing references', () => {
    const res1 = store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: { id: 'gw', label: 'Gateway' } },
        { op: 'add_node', node: { id: 'svc', label: 'Auth Service', kind: 'service' } },
        { op: 'add_edge', edge: { id: 'e1', source: 'gw', target: 'svc', label: 'HTTPS' } },
        { op: 'add_edge', edge: { id: 'e-dangling', source: 'gw', target: 'missing' } },
        { op: 'update_node', id: 'svc', changes: { subtitle: 'JWT + Redis', status: 'active' } },
        { op: 'update_node', id: 'nonexistent', changes: { label: 'Ghost' } },
        { op: 'group_nodes', groupId: 'core', label: 'Core Tier', nodeIds: ['gw', 'svc', 'missing'] },
        { op: 'add_annotation', targetId: 'svc', style: 'circle', note: 'Verify rate limits' },
        { op: 'add_annotation', targetId: 'missing', style: 'arrow', note: 'Ignored' },
        { op: 'focus', nodeIds: ['svc', 'missing', 'svc'] },
      ],
    });

    expect(res1.ok).toBe(true);
    const snap = store.getState().snapshot;
    expect(snap.turn).toBe(1);
    expect(snap.nodeOrder).toEqual(['gw', 'svc']);
    expect(snap.nodes.gw).toEqual({
      id: 'gw',
      label: 'Gateway',
      kind: 'default',
      status: 'normal',
      groupId: 'core',
    });
    expect(snap.nodes.svc).toEqual({
      id: 'svc',
      label: 'Auth Service',
      subtitle: 'JWT + Redis',
      kind: 'service',
      status: 'active',
      groupId: 'core',
    });
    expect(snap.edgeOrder).toEqual(['e1']);
    expect(snap.edges['e-dangling']).toBeUndefined();
    expect(snap.groups.core).toEqual({
      id: 'core',
      label: 'Core Tier',
      nodeIds: ['gw', 'svc'],
    });
    expect(snap.annotations).toHaveLength(1);
    expect(snap.annotations[0].targetId).toBe('svc');
    expect(snap.annotations[0].note).toBe('Verify rate limits');
    expect(snap.selection.focusedNodeIds).toEqual(['svc']);
    expect(SceneSnapshotSchema.safeParse(snap).success).toBe(true);
  });

  it('cascades remove_node across edges, groups, annotations, selection, measured, and layout', () => {
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: { id: 'a', label: 'Node A' } },
        { op: 'add_node', node: { id: 'b', label: 'Node B' } },
        { op: 'add_node', node: { id: 'c', label: 'Node C' } },
        { op: 'add_edge', edge: { id: 'e-ab', source: 'a', target: 'b' } },
        { op: 'add_edge', edge: { id: 'e-bc', source: 'b', target: 'c' } },
        { op: 'add_edge', edge: { id: 'e-ac', source: 'a', target: 'c' } },
        { op: 'group_nodes', groupId: 'g-solo', label: 'Solo Group', nodeIds: ['b'] },
        { op: 'group_nodes', groupId: 'g-pair', label: 'Pair Group', nodeIds: ['a', 'c'] },
        { op: 'add_annotation', id: 'ann-b', targetId: 'b', style: 'circle', note: 'Drop me' },
        { op: 'add_annotation', id: 'ann-solo', targetId: 'g-solo', style: 'underline' },
        { op: 'add_annotation', id: 'ann-a', targetId: 'a', style: 'arrow' },
        { op: 'focus', nodeIds: ['a', 'b'] },
      ],
    });

    store.getState().selectNode('b', false);
    store.getState().selectNode('a', true);
    store.getState().hoverNode('b');

    const measured: Record<string, MeasuredText> = {
      a: makeMeasured('Node A'),
      b: makeMeasured('Node B'),
      c: makeMeasured('Node C'),
    };
    const layout: SceneLayout = {
      nodes: {
        a: { id: 'a', x: 0, y: 0, width: 160, height: 56, groupId: 'g-pair' },
        b: { id: 'b', x: 200, y: 0, width: 160, height: 56, groupId: 'g-solo' },
        c: { id: 'c', x: 400, y: 0, width: 160, height: 56, groupId: 'g-pair' },
      },
      edges: [
        { id: 'e-ab', source: 'a', target: 'b', points: [], path: 'M0,0L200,0' },
        { id: 'e-bc', source: 'b', target: 'c', points: [], path: 'M200,0L400,0' },
        { id: 'e-ac', source: 'a', target: 'c', points: [], path: 'M0,0L400,0' },
      ],
      groups: {
        'g-solo': { id: 'g-solo', label: 'Solo Group', x: 180, y: -20, width: 200, height: 96 },
        'g-pair': { id: 'g-pair', label: 'Pair Group', x: -20, y: -20, width: 600, height: 96 },
      },
    };
    store.getState().setMeasuredAndLayout(measured, layout);

    const removeRes = store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        { op: 'remove_node', id: 'b' },
        { op: 'remove_node', id: 'missing' },
      ],
    });

    expect(removeRes.ok).toBe(true);
    const snap = store.getState().snapshot;
    expect(snap.nodeOrder).toEqual(['a', 'c']);
    expect(snap.nodes.b).toBeUndefined();
    expect(snap.edgeOrder).toEqual(['e-ac']);
    expect(snap.edges['e-ab']).toBeUndefined();
    expect(snap.edges['e-bc']).toBeUndefined();
    expect(snap.groups['g-solo']).toBeUndefined();
    expect(snap.groups['g-pair']?.nodeIds).toEqual(['a', 'c']);
    expect(snap.annotations.map((ann) => ann.id)).toEqual(['ann-a']);
    expect(snap.selection).toEqual({
      selectedNodeIds: ['a'],
      hoveredNodeId: null,
      focusedNodeIds: ['a'],
    });
    expect(snap.measured.b).toBeUndefined();
    expect(snap.measured.a).toBeDefined();
    expect(snap.layout.nodes.b).toBeUndefined();
    expect(snap.layout.edges.map((e) => e.id)).toEqual(['e-ac']);
    expect(snap.layout.groups?.['g-solo']).toBeUndefined();
    expect(SceneSnapshotSchema.safeParse(snap).success).toBe(true);
  });

  it('carries over requested carryOverIds and applies payload on switch_surface', () => {
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: { id: 'api', label: 'API Gateway', kind: 'gateway' } },
        { op: 'add_node', node: { id: 'db', label: 'Primary DB', kind: 'database' } },
        { op: 'add_node', node: { id: 'logs', label: 'Log Sink', kind: 'sink' } },
        { op: 'add_edge', edge: { id: 'e-api-db', source: 'api', target: 'db', label: 'SQL' } },
        { op: 'add_edge', edge: { id: 'e-api-logs', source: 'api', target: 'logs' } },
        { op: 'group_nodes', groupId: 'backend', label: 'Backend', nodeIds: ['api', 'db', 'logs'] },
        { op: 'add_annotation', id: 'ann-db', targetId: 'db', style: 'circle', note: 'Hot' },
        { op: 'add_annotation', id: 'ann-logs', targetId: 'logs', style: 'underline' },
      ],
    });
    store.getState().selectNode('api', false);
    store.getState().selectNode('logs', true);

    const switchRes = store.getState().applyCanvasUpdate({
      action: 'switch_surface',
      surface: 'simulation',
      reason: 'Stress-test API to DB throughput',
      carryOverIds: ['api', 'db', 'api', 'unknown'],
      payload: {
        title: 'Throughput Simulator',
        nodes: [
          {
            id: 'db',
            label: 'Primary DB (16 vCPU)',
            kind: 'database',
            status: 'active',
            groupId: 'backend',
          },
          {
            id: 'loadgen',
            label: 'Traffic Generator',
            kind: 'client',
            status: 'normal',
          },
        ],
        edges: [
          { id: 'e-load-api', source: 'loadgen', target: 'api', label: '5k RPS' },
        ],
        groups: [
          {
            id: 'child-tier',
            label: 'Storage Child',
            nodeIds: ['db'],
            parentGroupId: 'parent-tier',
          },
          {
            id: 'parent-tier',
            label: 'Simulation Cluster',
            nodeIds: ['api'],
          },
        ],
        focusIds: ['db', 'loadgen'],
        config: {
          rpsSlider: { min: 500, max: 20000, default: 5000 },
        },
      },
    });

    expect(switchRes.ok).toBe(true);
    const snap = store.getState().snapshot;
    expect(snap.activeSurface).toBe('simulation');
    expect(snap.surfaceReason).toBe('Stress-test API to DB throughput');
    expect(snap.nodeOrder).toEqual(['api', 'db', 'loadgen']);
    expect(snap.nodes.logs).toBeUndefined();
    expect(snap.nodes.db.label).toBe('Primary DB (16 vCPU)');
    expect(snap.edgeOrder).toEqual(['e-api-db', 'e-load-api']);
    expect(snap.edges['e-api-logs']).toBeUndefined();
    expect(snap.groups['child-tier']?.parentGroupId).toBe('parent-tier');
    expect(snap.annotations.map((a) => a.id)).toEqual(['ann-db']);
    expect(snap.selection).toEqual({
      selectedNodeIds: ['api'],
      hoveredNodeId: null,
      focusedNodeIds: ['db', 'loadgen'],
    });
    expect(snap.payload?.title).toBe('Throughput Simulator');
    expect(snap.payload?.config).toEqual({
      rpsSlider: { min: 500, max: 20000, default: 5000 },
    });
    expect(SceneSnapshotSchema.safeParse(snap).success).toBe(true);
  });

  it('updates telemetry and applies deliverable_patch via ingestCordisEvent', () => {
    const events: CordisStreamEvent[] = [
      { type: 'tool_start', toolName: 'update_canvas', callId: 'call-1', timestamp: 1000 },
      {
        type: 'subagent_spawn',
        agentId: 'critic-1',
        role: 'critique',
        targetId: 'api',
        timestamp: 1050,
      },
      {
        type: 'subagent_spawn',
        agentId: 'critic-1',
        role: 'critique',
        timestamp: 1060,
      },
      {
        type: 'deliverable_patch',
        deliverableId: 'deliv-1',
        timestamp: 1100,
        patch: {
          action: 'patch_scene',
          ops: [{ op: 'add_node', node: { id: 'api', label: 'Edge API' } }],
        },
      },
      { type: 'subagent_done', agentId: 'critic-1', summary: 'Checked', timestamp: 1200 },
      { type: 'tool_end', toolName: 'update_canvas', callId: 'call-1', ok: true, timestamp: 1250 },
    ];

    for (const event of events) {
      store.getState().ingestCordisEvent(event);
    }

    const state = store.getState();
    expect(state.snapshot.nodes.api?.label).toBe('Edge API');
    expect(state.snapshot.turn).toBe(1);
    expect(state.telemetry).toEqual({
      activeTool: null,
      activeSubagents: [],
      lastEventAt: 1250,
    });
    expect(state.lastError).toBeNull();

    // Malformed deliverable_patch must not corrupt snapshot
    store.getState().ingestCordisEvent({
      type: 'deliverable_patch',
      timestamp: 1300,
      patch: { action: 'patch_scene', ops: [{ op: 'add_node', node: { id: '', label: '' } }] },
    });
    expect(store.getState().telemetry.lastEventAt).toBe(1300);
    expect(store.getState().snapshot.turn).toBe(1);
    expect(store.getState().lastError).toContain('Invalid CanvasUpdate');
  });

  it('returns live deliverable diff summaries for turn pills', () => {
    const result = store.getState().ingestCordisEvent({
      type: 'deliverable_patch',
      timestamp: 1400,
      patch: {
        action: 'patch_scene',
        ops: [
          { op: 'add_node', node: { id: 'api', label: 'API' } },
          { op: 'add_node', node: { id: 'db', label: 'Database' } },
          { op: 'add_edge', edge: { id: 'api-db', source: 'api', target: 'db' } },
        ],
      },
    });

    expect(result).toEqual({ ok: true, diffSummary: '+2 nodes · +1 edge' });
    expect(store.getState().ingestCordisEvent({
      type: 'tool_start',
      toolName: 'update_canvas',
      timestamp: 1500,
    })).toBeUndefined();

    const invalid = store.getState().ingestCordisEvent({
      type: 'deliverable_patch',
      timestamp: 1600,
      patch: { action: 'patch_scene', ops: [{ op: 'add_node', node: { id: '', label: '' } }] },
    });
    expect(invalid?.ok).toBe(false);

    store.getState().ingestCordisEvent({
      type: 'subagent_spawn',
      agentId: 'critic-1',
      timestamp: 1700,
    });
    expect(store.getState().telemetry.activeTool).toBe('update_canvas');
    expect(store.getState().telemetry.activeSubagents).toEqual(['critic-1']);

    store.getState().clearTelemetry();
    expect(store.getState().telemetry.activeTool).toBeNull();
    expect(store.getState().telemetry.activeSubagents).toEqual([]);
  });

  it('preserves measured/layout cache across scrubToTurn time-travel and handles selection/reset', () => {
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'n1', label: 'Ingress' } }],
    });
    store.getState().setMeasuredAndLayout(
      { n1: makeMeasured('Ingress', 140, 54) },
      { nodes: { n1: { id: 'n1', x: 10, y: 20, width: 140, height: 54 } }, edges: [] },
    );

    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: { id: 'n2', label: 'Worker' } },
        { op: 'add_edge', edge: { id: 'e1', source: 'n1', target: 'n2' } },
      ],
    });
    store.getState().setMeasuredAndLayout(
      {
        n1: makeMeasured('Ingress', 140, 54),
        n2: makeMeasured('Worker', 150, 54),
      },
      {
        nodes: {
          n1: { id: 'n1', x: 10, y: 20, width: 140, height: 54 },
          n2: { id: 'n2', x: 220, y: 20, width: 150, height: 54 },
        },
        edges: [{ id: 'e1', source: 'n1', target: 'n2', points: [], path: 'M150,47L220,47' }],
      },
    );

    expect(store.getState().history).toHaveLength(3);
    expect(store.getState().activeTurnIndex).toBe(2);

    // Out-of-bounds scrubs must be safe no-ops
    store.getState().scrubToTurn(-1);
    store.getState().scrubToTurn(99);
    store.getState().scrubToTurn(1.5);
    expect(store.getState().activeTurnIndex).toBe(2);

    // Scrub back to turn 1
    store.getState().scrubToTurn(1);
    expect(store.getState().activeTurnIndex).toBe(1);
    expect(store.getState().snapshot.turn).toBe(1);
    expect(store.getState().snapshot.nodeOrder).toEqual(['n1']);
    expect(store.getState().snapshot.layout.nodes.n1?.x).toBe(10);
    expect(store.getState().snapshot.measured.n1?.width).toBe(140);

    // Scrub forward to turn 2
    store.getState().scrubToTurn(2);
    expect(store.getState().activeTurnIndex).toBe(2);
    expect(store.getState().snapshot.nodeOrder).toEqual(['n1', 'n2']);
    expect(store.getState().snapshot.layout.edges).toHaveLength(1);

    // Selection, hover, focus, and reset
    store.getState().selectNode('n1');
    store.getState().selectNode('n2', true);
    expect(store.getState().snapshot.selection.selectedNodeIds).toEqual(['n1', 'n2']);
    store.getState().selectNode('n1', true);
    expect(store.getState().snapshot.selection.selectedNodeIds).toEqual(['n2']);
    store.getState().selectNode(null);
    expect(store.getState().snapshot.selection.selectedNodeIds).toEqual([]);

    store.getState().hoverNode('n2');
    expect(store.getState().snapshot.selection.hoveredNodeId).toBe('n2');
    store.getState().hoverNode('missing');
    expect(store.getState().snapshot.selection.hoveredNodeId).toBe('n2');
    store.getState().hoverNode(null);
    expect(store.getState().snapshot.selection.hoveredNodeId).toBeNull();

    store.getState().focusNodes(['n2', 'missing', 'n1', 'n2']);
    expect(store.getState().snapshot.selection.focusedNodeIds).toEqual(['n2', 'n1']);

    store.getState().resetScene('timeline');
    expect(store.getState().snapshot.activeSurface).toBe('timeline');
    expect(store.getState().snapshot.turn).toBe(0);
    expect(store.getState().history).toHaveLength(1);
    expect(store.getState().activeTurnIndex).toBe(0);
  });

  it('handles switch_surface reset, branching after scrubToTurn, group reassignment, tool_end errors, and clone isolation', () => {
    const inputNode = {
      id: 'svc-a',
      label: 'Service A',
      kind: 'service',
      meta: { rps: 100 },
    };
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: inputNode },
        { op: 'add_node', node: { id: 'svc-b', label: 'Service B' } },
        { op: 'group_nodes', groupId: 'g1', label: 'Group 1', nodeIds: ['svc-a'] },
        { op: 'group_nodes', groupId: 'g2', label: 'Group 2', nodeIds: ['svc-b'] },
      ],
    });
    inputNode.label = 'Mutated Externally';
    expect(store.getState().snapshot.nodes['svc-a'].label).toBe('Service A');

    // Reassign svc-a from g1 to g2 (g1 becomes empty and is pruned)
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        {
          op: 'update_node',
          id: 'svc-a',
          changes: { groupId: 'g2', kind: 'worker', meta: { rps: 250 } },
        },
      ],
    });
    expect(store.getState().snapshot.groups.g1).toBeUndefined();
    expect(store.getState().snapshot.groups.g2?.nodeIds).toEqual(['svc-b', 'svc-a']);
    expect(store.getState().snapshot.nodes['svc-a'].kind).toBe('worker');
    expect(store.getState().snapshot.nodes['svc-a'].meta).toEqual({ rps: 250 });

    // Branch from turn 1 replaces stale turn 2
    store.getState().scrubToTurn(1);
    const branched = store.getState().applyCanvasUpdate({
      action: 'switch_surface',
      surface: 'editorial',
      reason: 'Switch to clean editorial overview',
    });
    expect(branched.ok).toBe(true);
    expect(store.getState().history).toHaveLength(3);
    expect(store.getState().activeTurnIndex).toBe(2);
    expect(store.getState().snapshot.turn).toBe(2);
    expect(store.getState().snapshot.activeSurface).toBe('editorial');
    expect(store.getState().snapshot.nodeOrder).toEqual([]);

    // tool_end failure updates lastError and clears activeTool
    store.getState().ingestCordisEvent({
      type: 'tool_start',
      toolName: 'update_canvas',
      timestamp: 2000,
    });
    store.getState().ingestCordisEvent({
      type: 'tool_end',
      toolName: 'update_canvas',
      ok: false,
      error: 'Provider timeout',
      timestamp: 2100,
    });
    expect(store.getState().telemetry.activeTool).toBeNull();
    expect(store.getState().lastError).toBe('Provider timeout');
  });

  it('runs PHASE1_DEMO_SEQUENCE end-to-end with valid schemas and history replay', () => {
    expect(PHASE1_DEMO_SEQUENCE).toHaveLength(4);
    expect(PHASE1_DEMO_STEPS).toHaveLength(4);

    for (const update of PHASE1_DEMO_SEQUENCE) {
      expect(CanvasUpdateSchema.safeParse(update).success).toBe(true);
      const res = store.getState().applyCanvasUpdate(update);
      expect(res.ok).toBe(true);
      expect(SceneSnapshotSchema.safeParse(store.getState().snapshot).success).toBe(true);
    }

    const finalState = store.getState();
    expect(finalState.history).toHaveLength(5);
    expect(finalState.activeTurnIndex).toBe(4);
    expect(finalState.snapshot.turn).toBe(4);
    expect(finalState.snapshot.activeSurface).toBe('graph');
    expect(finalState.snapshot.nodeOrder).toEqual([
      'edge-gw',
      'auth-svc',
      'checkout-api',
      'kafka-bus',
      'orders-db',
      'read-replica',
      'redis-cache',
    ]);
    expect(finalState.snapshot.edgeOrder).toEqual([
      'e-gw-auth',
      'e-auth-checkout',
      'e-checkout-kafka',
      'e-checkout-db',
      'e-db-replica',
      'e-checkout-redis',
    ]);
    expect(finalState.snapshot.nodes['orders-db']?.status).toBe('warning');
    expect(finalState.snapshot.annotations).toHaveLength(1);
    expect(finalState.snapshot.annotations[0].targetId).toBe('orders-db');
    expect(finalState.snapshot.selection.focusedNodeIds).toEqual(['orders-db']);
    expect(finalState.snapshot.groups['data-tier']?.nodeIds).toEqual([
      'orders-db',
      'read-replica',
      'redis-cache',
      'kafka-bus',
    ]);

    // Verify turn 2 vs turn 3 replay fidelity
    store.getState().scrubToTurn(2);
    expect(store.getState().snapshot.nodes['orders-db']?.status).toBe('normal');
    expect(store.getState().snapshot.annotations).toHaveLength(0);

    store.getState().scrubToTurn(3);
    expect(store.getState().snapshot.nodes['orders-db']?.status).toBe('warning');
    expect(store.getState().snapshot.selection.focusedNodeIds).toEqual(['orders-db']);
  });

  it('exposes the shared useSceneStore hook cleanly', () => {
    useSceneStore.getState().resetScene('graph');
    const res = useSceneStore.getState().applyCanvasUpdate(PHASE1_DEMO_SEQUENCE[0]);
    expect(res.ok).toBe(true);
    expect(useSceneStore.getState().snapshot.nodeOrder).toEqual([
      'edge-gw',
      'auth-svc',
      'checkout-api',
    ]);
    useSceneStore.getState().resetScene('graph');
  });

  it('records, compacts, renames, deletes, and clears pendingManualEdits', () => {
    const setup = store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: { id: 'api', label: 'API Gateway' } },
        { op: 'add_node', node: { id: 'cache', label: 'Redis Cache' } },
      ],
    });
    expect(setup.ok).toBe(true);
    expect(store.getState().pendingManualEdits).toEqual([]);

    expect(
      store.getState().recordManualEdit({
        kind: 'set_slider',
        sliderId: 'rps',
        label: 'Traffic',
        value: 500,
        unit: 'req/s',
        timestamp: 100,
      }),
    ).toBe(true);
    expect(
      store.getState().recordManualEdit({
        kind: 'set_slider',
        sliderId: 'rps',
        label: 'Traffic',
        value: 900,
        unit: 'req/s',
        timestamp: 200,
      }),
    ).toBe(true);
    expect(store.getState().pendingManualEdits).toHaveLength(1);
    expect(store.getState().pendingManualEdits[0]).toMatchObject({
      kind: 'set_slider',
      sliderId: 'rps',
      value: 900,
    });

    const renamed = store.getState().renameNode('api', 'Edge Gateway');
    expect(renamed.ok).toBe(true);
    expect(store.getState().snapshot.nodes.api.label).toBe('Edge Gateway');

    const deleted = store.getState().deleteNode('cache');
    expect(deleted.ok).toBe(true);
    expect(store.getState().snapshot.nodes.cache).toBeUndefined();

    expect(store.getState().pendingManualEdits).toHaveLength(3);
    expect(store.getState().pendingManualEdits.map((e) => e.kind)).toEqual([
      'set_slider',
      'rename_node',
      'delete_node',
    ]);

    store.getState().clearManualEdits();
    expect(store.getState().pendingManualEdits).toEqual([]);
  });

  it('restores independent branch histories without mutating other branches', () => {
    const store = createSceneStore('graph');
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
    });
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'db', label: 'Primary DB' } }],
    });

    const mainHistory = structuredClone(store.getState().history);
    const forkedHistory = mainHistory.slice(0, 2);

    store.getState().restoreHistory(forkedHistory, 1);
    store.getState().applyCanvasUpdate({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'cache', label: 'Redis Cache' } }],
    });
    expect(store.getState().snapshot.nodes.cache).toBeDefined();
    expect(store.getState().snapshot.nodes.db).toBeUndefined();

    store.getState().restoreHistory(mainHistory, 99);
    expect(store.getState().activeTurnIndex).toBe(2);
    expect(store.getState().snapshot.nodes.db).toBeDefined();
    expect(store.getState().snapshot.nodes.cache).toBeUndefined();

    store.getState().restoreHistory([], 0);
    expect(store.getState().activeTurnIndex).toBe(2);
  });
});
