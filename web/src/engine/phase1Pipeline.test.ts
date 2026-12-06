import { beforeEach, describe, expect, it } from 'vitest';
import { PHASE1_DEMO_STEPS } from '@/engine/demoPatches';
import { solveSceneLayout } from '@/engine/layoutSolver';
import {
  clearMeasurementCache,
  ensureFontsLoaded,
  measureEdgePill,
  measureSceneNodes,
} from '@/engine/pretextMeasurer';
import { createSceneStore } from '@/store/sceneStore';
import {
  MeasuredTextSchema,
  SceneLayoutSchema,
  SceneSnapshotSchema,
  type PositionedNode,
} from '@/types/scene';

function boxesOverlap(a: PositionedNode, b: PositionedNode): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

describe('Phase 1 end-to-end canvas pipeline', () => {
  beforeEach(() => {
    clearMeasurementCache();
  });

  it('executes all 4 PHASE1_DEMO_STEPS through Pretext measurement, ELK layout, and store persistence', async () => {
    const store = createSceneStore('graph');
    await ensureFontsLoaded();

    const expectedNodeCounts = [3, 5, 5, 7];
    const expectedEdgeCounts = [2, 4, 4, 6];

    for (let index = 0; index < PHASE1_DEMO_STEPS.length; index += 1) {
      const step = PHASE1_DEMO_STEPS[index];
      const applyResult = store.getState().applyCanvasUpdate(step.update);
      expect(applyResult.ok).toBe(true);

      const currentSnap = store.getState().snapshot;
      expect(currentSnap.turn).toBe(index + 1);
      expect(currentSnap.nodeOrder).toHaveLength(expectedNodeCounts[index]);
      expect(currentSnap.edgeOrder).toHaveLength(expectedEdgeCounts[index]);

      // Stage 2: Pretext measurement precedes layout
      const measured = measureSceneNodes(currentSnap.nodes);
      for (const nodeId of currentSnap.nodeOrder) {
        const entry = measured[nodeId];
        expect(entry).toBeDefined();
        expect(MeasuredTextSchema.safeParse(entry).success).toBe(true);
        expect(entry.width).toBeGreaterThan(0);
        expect(entry.height).toBeGreaterThan(0);
        expect(entry.lines.length).toBeGreaterThan(0);
      }

      // Stage 3: ELK layout + d3-shape curve routing consuming Pretext dimensions
      const layout = await solveSceneLayout({
        nodes: currentSnap.nodes,
        nodeOrder: currentSnap.nodeOrder,
        edges: currentSnap.edges,
        edgeOrder: currentSnap.edgeOrder,
        groups: currentSnap.groups,
        measured,
      });

      expect(SceneLayoutSchema.safeParse(layout).success).toBe(true);

      // Persist metrics and geometry back into active snapshot + history
      store.getState().setMeasuredAndLayout(measured, layout);
      const persisted = store.getState().snapshot;
      expect(SceneSnapshotSchema.safeParse(persisted).success).toBe(true);

      // Verify positioned nodes match Pretext dimensions and never overlap
      const positionedList: PositionedNode[] = [];
      for (const nodeId of persisted.nodeOrder) {
        const positioned = persisted.layout.nodes[nodeId];
        expect(positioned).toBeDefined();
        expect(Number.isFinite(positioned.x)).toBe(true);
        expect(Number.isFinite(positioned.y)).toBe(true);
        expect(positioned.width).toBe(measured[nodeId].width);
        expect(positioned.height).toBe(measured[nodeId].height);
        positionedList.push(positioned);
      }

      for (let i = 0; i < positionedList.length; i += 1) {
        for (let j = i + 1; j < positionedList.length; j += 1) {
          expect(boxesOverlap(positionedList[i], positionedList[j])).toBe(false);
        }
      }

      // Verify routed SVG paths, points, and labelPositions
      expect(persisted.layout.edges).toHaveLength(expectedEdgeCounts[index]);
      for (const routedEdge of persisted.layout.edges) {
        expect(routedEdge.path.startsWith('M')).toBe(true);
        expect(routedEdge.points.length).toBeGreaterThanOrEqual(2);
        for (const pt of routedEdge.points) {
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
        }
        if (routedEdge.label) {
          expect(routedEdge.labelPosition).toBeDefined();
          expect(Number.isFinite(routedEdge.labelPosition?.x)).toBe(true);
          expect(Number.isFinite(routedEdge.labelPosition?.y)).toBe(true);
          const pill = measureEdgePill(routedEdge.label);
          expect(pill.width).toBeGreaterThan(pill.textWidth);
        }
      }
    }

    // Step 3 & Step 4 final state checks
    const finalState = store.getState();
    const finalSnap = finalState.snapshot;
    expect(finalState.history).toHaveLength(5);
    expect(finalState.activeTurnIndex).toBe(4);
    expect(finalSnap.activeSurface).toBe('graph');
    expect(finalSnap.nodes['orders-db'].status).toBe('warning');
    expect(finalSnap.nodes['orders-db'].subtitle).toBe(
      'Write lock saturation @ 94% IOPS',
    );
    expect(finalSnap.measured['orders-db'].subtitleLines?.length).toBeGreaterThanOrEqual(1);
    expect(finalSnap.annotations).toHaveLength(1);
    expect(finalSnap.annotations[0]).toMatchObject({
      id: 'ann-orders-db-bottleneck',
      targetId: 'orders-db',
      style: 'circle',
      color: '#C05800',
    });
    expect(finalSnap.selection.focusedNodeIds).toEqual(['orders-db']);

    const walEdge = finalSnap.layout.edges.find((e) => e.id === 'e-db-replica');
    expect(walEdge?.dashed).toBe(true);
    expect(walEdge?.label).toBe('WAL stream');

    const dataTier = finalSnap.layout.groups?.['data-tier'];
    expect(dataTier).toBeDefined();
    expect(dataTier?.label).toBe('Resilient Data Tier');
    if (dataTier) {
      for (const memberId of ['orders-db', 'read-replica', 'redis-cache', 'kafka-bus']) {
        const box = finalSnap.layout.nodes[memberId];
        expect(box.x).toBeGreaterThanOrEqual(dataTier.x);
        expect(box.y).toBeGreaterThanOrEqual(dataTier.y);
        expect(box.x + box.width).toBeLessThanOrEqual(dataTier.x + dataTier.width + 0.01);
        expect(box.y + box.height).toBeLessThanOrEqual(dataTier.y + dataTier.height + 0.01);
      }
    }
  });

  it('replays measured text and layout geometry cleanly across scrubToTurn history replay', async () => {
    const store = createSceneStore('graph');
    await ensureFontsLoaded();

    for (const step of PHASE1_DEMO_STEPS) {
      const res = store.getState().applyCanvasUpdate(step.update);
      expect(res.ok).toBe(true);
      const snap = store.getState().snapshot;
      const measured = measureSceneNodes(snap.nodes);
      const layout = await solveSceneLayout({
        nodes: snap.nodes,
        nodeOrder: snap.nodeOrder,
        edges: snap.edges,
        edgeOrder: snap.edgeOrder,
        groups: snap.groups,
        measured,
      });
      store.getState().setMeasuredAndLayout(measured, layout);
    }

    // Scrub back to Turn 1
    store.getState().scrubToTurn(1);
    const turn1 = store.getState().snapshot;
    expect(store.getState().activeTurnIndex).toBe(1);
    expect(turn1.nodeOrder).toEqual(['edge-gw', 'auth-svc', 'checkout-api']);
    expect(Object.keys(turn1.layout.nodes)).toHaveLength(3);
    expect(turn1.layout.edges).toHaveLength(2);
    expect(turn1.annotations).toHaveLength(0);
    expect(turn1.selection.focusedNodeIds).toEqual(['edge-gw', 'checkout-api']);

    // Scrub forward to Turn 3 (warning critique + annotation)
    store.getState().scrubToTurn(3);
    const turn3 = store.getState().snapshot;
    expect(store.getState().activeTurnIndex).toBe(3);
    expect(turn3.nodeOrder).toHaveLength(5);
    expect(turn3.nodes['orders-db'].status).toBe('warning');
    expect(turn3.annotations).toHaveLength(1);
    expect(turn3.layout.edges).toHaveLength(4);
    expect(turn3.layout.nodes['orders-db'].width).toBe(turn3.measured['orders-db'].width);

    // Scrub back to Turn 0 (empty initial snapshot)
    store.getState().scrubToTurn(0);
    const turn0 = store.getState().snapshot;
    expect(store.getState().activeTurnIndex).toBe(0);
    expect(turn0.nodeOrder).toHaveLength(0);
    expect(Object.keys(turn0.layout.nodes)).toHaveLength(0);
    expect(turn0.layout.edges).toHaveLength(0);

    // Scrub forward back to Turn 4
    store.getState().scrubToTurn(4);
    const turn4 = store.getState().snapshot;
    expect(store.getState().activeTurnIndex).toBe(4);
    expect(turn4.nodeOrder).toHaveLength(7);
    expect(turn4.layout.edges).toHaveLength(6);
    expect(turn4.layout.groups?.['data-tier']?.label).toBe('Resilient Data Tier');
  });

  it('clears measured/layout on Turn 1 resetScene + Step 1 re-apply and re-solves cleanly', async () => {
    const store = createSceneStore('graph');
    await ensureFontsLoaded();

    expect(store.getState().applyCanvasUpdate(PHASE1_DEMO_STEPS[0].update).ok).toBe(true);
    const initialSnap = store.getState().snapshot;
    expect(Object.keys(initialSnap.measured)).toHaveLength(0);
    expect(Object.keys(initialSnap.layout.nodes)).toHaveLength(0);

    const measured1 = measureSceneNodes(initialSnap.nodes);
    const layout1 = await solveSceneLayout({
      nodes: initialSnap.nodes,
      nodeOrder: initialSnap.nodeOrder,
      edges: initialSnap.edges,
      edgeOrder: initialSnap.edgeOrder,
      groups: initialSnap.groups,
      measured: measured1,
    });
    store.getState().setMeasuredAndLayout(measured1, layout1);
    expect(Object.keys(store.getState().snapshot.layout.nodes)).toHaveLength(3);

    // Simulate clicking Reset on Turn 1 (synchronous resetScene + Step 1 re-apply)
    store.getState().resetScene('graph');
    expect(store.getState().applyCanvasUpdate(PHASE1_DEMO_STEPS[0].update).ok).toBe(true);

    const resetSnap = store.getState().snapshot;
    expect(store.getState().activeTurnIndex).toBe(1);
    expect(Object.keys(resetSnap.measured)).toHaveLength(0);
    expect(Object.keys(resetSnap.layout.nodes)).toHaveLength(0);

    const measured2 = measureSceneNodes(resetSnap.nodes);
    const layout2 = await solveSceneLayout({
      nodes: resetSnap.nodes,
      nodeOrder: resetSnap.nodeOrder,
      edges: resetSnap.edges,
      edgeOrder: resetSnap.edgeOrder,
      groups: resetSnap.groups,
      measured: measured2,
    });
    store.getState().setMeasuredAndLayout(measured2, layout2);
    expect(Object.keys(store.getState().snapshot.measured)).toHaveLength(3);
    expect(Object.keys(store.getState().snapshot.layout.nodes)).toHaveLength(3);
  });
});
