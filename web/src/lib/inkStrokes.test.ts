import { describe, expect, it } from 'vitest';
import {
  buildFreehandArrowPaths,
  buildFreehandCirclePath,
  buildFreehandUnderlinePath,
  getSvgPathFromStroke,
} from './inkStrokes';

describe('inkStrokes (perfect-freehand pure SVG paths)', () => {
  const sampleBox = { x: 120, y: 80, width: 190, height: 74 };

  it('generates deterministic organic warning circle paths for the same seed', () => {
    const first = buildFreehandCirclePath(sampleBox, 'critique-orders-db');
    const second = buildFreehandCirclePath(sampleBox, 'critique-orders-db');
    const other = buildFreehandCirclePath(sampleBox, 'critique-auth-service');

    expect(first.startsWith('M ')).toBe(true);
    expect(first).toContain(' Q ');
    expect(first.endsWith(' Z')).toBe(true);
    expect(first).toBe(second);
    expect(other).not.toBe(first);
  });

  it('generates freehand underline and curved callout arrow paths', () => {
    const underline = buildFreehandUnderlinePath(sampleBox, 'ann-u1');
    const arrow = buildFreehandArrowPaths(sampleBox, 'ann-a1');

    expect(underline.startsWith('M ')).toBe(true);
    expect(underline.endsWith(' Z')).toBe(true);
    expect(arrow.shaftPath.startsWith('M ')).toBe(true);
    expect(arrow.headPath.startsWith('M ')).toBe(true);
  });

  it('handles degenerate stroke arrays gracefully', () => {
    expect(getSvgPathFromStroke([])).toBe('');
    expect(getSvgPathFromStroke([[10, 20]])).toBe('M 10.00 20.00');
  });
});
