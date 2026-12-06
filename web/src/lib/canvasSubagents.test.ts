import { describe, expect, it } from 'vitest';
import {
  AUTO_DECLUTTER_NODE_THRESHOLD,
  buildCritiqueCanvasUpdate,
  buildDeclutterCanvasUpdate,
  countUngroupedNodes,
} from './canvasSubagents';
import { createEmptySceneSnapshot } from '@/types/scene';

function makeCrowdedSnapshot(nodeCount: number) {
  const snap = createEmptySceneSnapshot('graph');
  const kinds = ['gateway', 'service', 'service', 'database', 'worker'];
  for (let i = 0; i < nodeCount; i += 1) {
    const id = `svc-${i + 1}`;
    snap.nodes[id] = {
      id,
      label: `Node ${i + 1}`,
      kind: kinds[i % kinds.length],
      status: i === 2 ? 'warning' : 'normal',
    };
    snap.nodeOrder.push(id);
  }
  snap.edges = {
    e1: { id: 'e1', source: 'svc-1', target: 'svc-4', label: 'SQL', dashed: false },
    e2: { id: 'e2', source: 'svc-2', target: 'svc-4', label: 'SQL', dashed: false },
    e3: { id: 'e3', source: 'svc-3', target: 'svc-4', label: 'SQL', dashed: false },
  };
  snap.edgeOrder = ['e1', 'e2', 'e3'];
  return snap;
}

describe('canvasSubagents (Critique & Declutter heuristics)', () => {
  it('clusters >12 ungrouped nodes into semantic group_nodes patches', () => {
    const snap = makeCrowdedSnapshot(AUTO_DECLUTTER_NODE_THRESHOLD + 2);
    expect(countUngroupedNodes(snap)).toBe(14);

    const result = buildDeclutterCanvasUpdate(snap);
    expect(result).not.toBeNull();
    expect(result?.clusters.length).toBeGreaterThanOrEqual(3);
    expect(result?.update.action).toBe('patch_scene');
    if (result?.update.action === 'patch_scene') {
      expect(result.update.ops.every((op) => op.op === 'group_nodes')).toBe(true);
    }
  });

  it('draws burnt-amber circle warning annotations on bottleneck and warning nodes', () => {
    const snap = makeCrowdedSnapshot(5);
    const result = buildCritiqueCanvasUpdate(snap);

    expect(result).not.toBeNull();
    expect(result?.findings.some((f) => f.nodeId === 'svc-4')).toBe(true);
    expect(result?.findings.some((f) => f.nodeId === 'svc-3')).toBe(true);

    if (result?.update.action === 'patch_scene') {
      const circleOps = result.update.ops.filter((op) => op.op === 'add_annotation');
      expect(circleOps.length).toBeGreaterThanOrEqual(2);
      for (const op of circleOps) {
        if (op.op === 'add_annotation') {
          expect(op.style).toBe('circle');
          expect(op.color).toBe('#C05800');
        }
      }
    }
  });
});
