import { getStroke } from 'perfect-freehand';

/**
 * Axis-aligned bounding rectangle of a rendered canvas entity or group.
 */
export interface InkBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededWave(seedHash: number, step: number, freq: number): number {
  const phase = (seedHash % 360) * (Math.PI / 180);
  return Math.sin(step * freq + phase);
}

/**
 * Converts a `perfect-freehand` outline polygon into a smooth closed or open SVG path.
 */
export function getSvgPathFromStroke(points: number[][], closed = true): string {
  if (points.length === 0) {
    return '';
  }
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x.toFixed(2)} ${y.toFixed(2)}`;
  }

  const parts: string[] = [];
  const [firstX, firstY] = points[0];
  parts.push(`M ${firstX.toFixed(2)} ${firstY.toFixed(2)}`);

  for (let i = 0; i < points.length - 1; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const midX = (x0 + x1) / 2;
    const midY = (y0 + y1) / 2;
    parts.push(`Q ${x0.toFixed(2)} ${y0.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`);
  }

  if (closed && points.length > 2) {
    const [lastX, lastY] = points[points.length - 1];
    const [startX, startY] = points[0];
    const closeMidX = (lastX + startX) / 2;
    const closeMidY = (lastY + startY) / 2;
    parts.push(`Q ${lastX.toFixed(2)} ${lastY.toFixed(2)} ${closeMidX.toFixed(2)} ${closeMidY.toFixed(2)} Z`);
  }

  return parts.join(' ');
}

/**
 * Generates an organic hand-drawn burnt-amber warning circle path around `box`
 * using `perfect-freehand` with deterministic seeded overshoot.
 */
export function buildFreehandCirclePath(box: InkBoundingBox, seed = 'circle'): string {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const rx = Math.max(24, box.width / 2 + 13);
  const ry = Math.max(18, box.height / 2 + 11);
  const h = hashSeed(seed);
  const startAngle = -Math.PI * 0.35 + ((h % 20) - 10) * 0.015;
  const totalSweep = Math.PI * 2.14;
  const steps = 42;

  const inputPoints: [number, number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = startAngle + t * totalSweep;
    const radialJitter = 1 + seededWave(h, i, 0.72) * 0.032 + (t > 0.9 ? (t - 0.9) * 0.14 : 0);
    const tilt = -0.025;
    const rawX = Math.cos(angle) * rx * radialJitter;
    const rawY = Math.sin(angle) * ry * radialJitter;
    const px = cx + rawX * Math.cos(tilt) - rawY * Math.sin(tilt);
    const py = cy + rawX * Math.sin(tilt) + rawY * Math.cos(tilt);
    const pressure = 0.42 + 0.42 * Math.sin(t * Math.PI);
    inputPoints.push([px, py, pressure]);
  }

  const outline = getStroke(inputPoints, {
    size: 4.4,
    thinning: 0.48,
    smoothing: 0.65,
    streamline: 0.5,
    simulatePressure: false,
    last: true,
  });

  return getSvgPathFromStroke(outline, true);
}

/**
 * Generates a hand-drawn ink underline path beneath `box` via `perfect-freehand`.
 */
export function buildFreehandUnderlinePath(box: InkBoundingBox, seed = 'underline'): string {
  const h = hashSeed(seed);
  const startX = box.x + 8;
  const endX = box.x + Math.max(24, box.width - 8);
  const baseY = box.y + box.height + 9;
  const steps = 16;

  const inputPoints: [number, number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const px = startX + (endX - startX) * t;
    const arch = Math.sin(t * Math.PI) * 3.2;
    const wobble = seededWave(h, i, 0.85) * 1.1;
    const py = baseY + arch + wobble;
    const pressure = 0.38 + 0.45 * Math.sin(t * Math.PI);
    inputPoints.push([px, py, pressure]);
  }

  const outline = getStroke(inputPoints, {
    size: 4.2,
    thinning: 0.5,
    smoothing: 0.6,
    streamline: 0.48,
    simulatePressure: false,
    last: true,
  });

  return getSvgPathFromStroke(outline, true);
}

/**
 * Generates curved hand-drawn arrow ink outlines pointing toward the upper-left corner of `box`.
 */
export function buildFreehandArrowPaths(
  box: InkBoundingBox,
  seed = 'arrow',
): { shaftPath: string; headPath: string } {
  const h = hashSeed(seed);
  const tipX = box.x + 6;
  const tipY = box.y - 3;
  const tailX = box.x - 28;
  const tailY = box.y - 25;
  const steps = 14;

  const shaftPoints: [number, number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const ctrlX = (tailX + tipX) / 2 + 8;
    const ctrlY = tailY - 6 + seededWave(h, i, 0.6) * 0.8;
    const inv = 1 - t;
    const px = inv * inv * tailX + 2 * inv * t * ctrlX + t * t * tipX;
    const py = inv * inv * tailY + 2 * inv * t * ctrlY + t * t * tipY;
    shaftPoints.push([px, py, 0.35 + 0.4 * t]);
  }

  const headPoints: [number, number, number][] = [
    [tipX - 10, tipY - 5, 0.5],
    [tipX - 4, tipY - 2, 0.68],
    [tipX + 1, tipY, 0.78],
    [tipX - 2, tipY - 6, 0.62],
    [tipX - 3, tipY - 12, 0.4],
  ];

  const shaftOutline = getStroke(shaftPoints, {
    size: 3.8,
    thinning: 0.45,
    smoothing: 0.6,
    streamline: 0.45,
    simulatePressure: false,
    last: true,
  });

  const headOutline = getStroke(headPoints, {
    size: 3.6,
    thinning: 0.4,
    smoothing: 0.4,
    streamline: 0.35,
    simulatePressure: false,
    last: true,
  });

  return {
    shaftPath: getSvgPathFromStroke(shaftOutline, true),
    headPath: getSvgPathFromStroke(headOutline, true),
  };
}
