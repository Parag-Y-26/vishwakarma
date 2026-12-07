import { describe, expect, it } from 'vitest';
import {
  computeSpatialOverlapReport,
  rectOverlapArea,
  resolveAnnotationNotePositions,
  resolveEdgeLabelPositions,
} from './spatialOverlap';
import type { PositionedGroup, PositionedNode, RoutedEdge, SceneAnnotation, SceneLayout } from '@/types/scene';

describe('spatialOverlap', () => {
  it('computes AABB overlap area accurately', () => {
    expect(
      rectOverlapArea(
        { x: 0, y: 0, width: 100, height: 40 },
        { x: 50, y: 20, width: 100, height: 40 },
      ),
    ).toBe(1000);
    expect(
      rectOverlapArea(
        { x: 0, y: 0, width: 50, height: 50 },
        { x: 60, y: 0, width: 50, height: 50 },
      ),
    ).toBe(0);
  });

  it('separates colliding parallel edge labels so zero edge-label overlaps remain', () => {
    const nodes: Record<string, PositionedNode> = {
      a: { id: 'a', x: 0, y: 100, width: 160, height: 64 },
      b: { id: 'b', x: 360, y: 100, width: 160, height: 64 },
    };
    const groups: Record<string, PositionedGroup> = {};
    const collidingEdges: RoutedEdge[] = [
      {
        id: 'e1',
        source: 'a',
        target: 'b',
        label: 'Sodium aluminate',
        points: [
          { x: 160, y: 132 },
          { x: 360, y: 132 },
        ],
        path: 'M160,132 L360,132',
        labelPosition: { x: 260, y: 132 },
      },
      {
        id: 'e2',
        source: 'a',
        target: 'b',
        label: 'Red mud residue',
        points: [
          { x: 160, y: 134 },
          { x: 360, y: 134 },
        ],
        path: 'M160,134 L360,134',
        labelPosition: { x: 260, y: 134 },
      },
    ];

    const before = computeSpatialOverlapReport({ nodes, edges: collidingEdges, groups });
    expect(before.totalOverlaps).toBeGreaterThan(0);

    const resolved = resolveEdgeLabelPositions(collidingEdges, nodes, groups);
    const after = computeSpatialOverlapReport({ nodes, edges: resolved, groups });
    expect(after.totalOverlaps).toBe(0);
  });

  it('moves annotation callout pill away from colliding group header and neighboring node', () => {
    const layout: SceneLayout = {
      nodes: {
        n1: { id: 'n1', x: 100, y: 100, width: 160, height: 64 },
        n2: { id: 'n2', x: 100, y: 180, width: 160, height: 64 },
      },
      edges: [],
      groups: {
        g1: { id: 'g1', label: 'Hall-Héroult Process', x: 80, y: 66, width: 220, height: 200 },
      },
    };
    const annotations: SceneAnnotation[] = [
      {
        id: 'ann1',
        targetId: 'n1',
        style: 'circle',
        note: 'High energy bottleneck',
      },
    ];

    const positions = resolveAnnotationNotePositions(annotations, layout);
    expect(positions.ann1).toBeDefined();

    const report = computeSpatialOverlapReport(layout, annotations);
    expect(report.issues.filter((i) => i.kind.startsWith('annotation-'))).toHaveLength(0);
  });
});
