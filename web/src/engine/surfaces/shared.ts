import rough from 'roughjs';
import type { JsonValue, SceneNode, SceneSnapshot } from '@/types/scene';

export type JsonRecord = Record<string, JsonValue>;

/**
 * Deterministic SVG path record extracted from `roughjs` `RoughGenerator.toPaths`.
 */
export interface RoughSvgPath {
  d: string;
  stroke: string;
  strokeWidth: number;
  fill?: string;
}

const CHOCOLATE_PALETTE = {
  espresso: '#38240D',
  cocoa: '#713600',
  amber: '#C05800',
  cream: '#FDFBD4',
  tonal: '#F4EFE4',
} as const;

export function asRecord(value: JsonValue | undefined): JsonRecord | undefined {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value;
  }
  return undefined;
}

export function asArray(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: JsonValue | undefined, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function asFiniteNumber(value: JsonValue | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export function stableSeedFromId(id: string): number {
  let hash = 5381;
  for (let i = 0; i < id.length; i += 1) {
    hash = Math.imul(hash, 33) ^ id.charCodeAt(i);
  }
  return Math.abs(hash) % 100_000 + 1;
}

export function orderedNodes(snapshot: Pick<SceneSnapshot, 'nodes' | 'nodeOrder'>): SceneNode[] {
  const result: SceneNode[] = [];
  for (const id of snapshot.nodeOrder) {
    const node = snapshot.nodes[id];
    if (node) result.push(node);
  }
  return result;
}

/**
 * Renders a sketchy Chocolate Truffle rectangle into deterministic pure-SVG `<path>` specs.
 */
export function buildRoughRectPaths(params: {
  x: number;
  y: number;
  width: number;
  height: number;
  seedKey: string;
  stroke?: string;
  fill?: string;
  strokeWidth?: number;
  roughness?: number;
}): RoughSvgPath[] {
  const gen = rough.generator({
    options: {
      seed: stableSeedFromId(params.seedKey),
      roughness: params.roughness ?? 1.15,
      bowing: 0.9,
      stroke: params.stroke ?? CHOCOLATE_PALETTE.cocoa,
      strokeWidth: params.strokeWidth ?? 1.6,
      ...(params.fill ? { fill: params.fill, fillStyle: 'hachure', fillWeight: 0.65, hachureGap: 6 } : {}),
    },
  });
  const drawable = gen.rectangle(params.x, params.y, params.width, params.height);
  return gen.toPaths(drawable).map((p) => ({
    d: p.d,
    stroke: p.stroke || (params.stroke ?? CHOCOLATE_PALETTE.cocoa),
    strokeWidth: p.strokeWidth ?? params.strokeWidth ?? 1.6,
    ...(p.fill && p.fill !== 'none' ? { fill: p.fill } : {}),
  }));
}

/**
 * Renders a sketchy horizontal or vertical divider line via `roughjs`.
 */
export function buildRoughLinePaths(params: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  seedKey: string;
  stroke?: string;
  strokeWidth?: number;
}): RoughSvgPath[] {
  const gen = rough.generator({
    options: {
      seed: stableSeedFromId(params.seedKey),
      roughness: 1.05,
      stroke: params.stroke ?? CHOCOLATE_PALETTE.cocoa,
      strokeWidth: params.strokeWidth ?? 1.4,
    },
  });
  const drawable = gen.line(params.x1, params.y1, params.x2, params.y2);
  return gen.toPaths(drawable).map((p) => ({
    d: p.d,
    stroke: p.stroke || (params.stroke ?? CHOCOLATE_PALETTE.cocoa),
    strokeWidth: p.strokeWidth ?? params.strokeWidth ?? 1.4,
  }));
}
