import type { SceneSnapshot } from '@/types/scene';
import {
  asArray,
  asFiniteNumber,
  asRecord,
  asString,
  clampNumber,
  orderedNodes,
} from './shared';

export interface StepperCell {
  id: string;
  label: string;
  value: string;
  highlighted?: boolean;
  linkedNodeId?: string;
}

export interface StepperPointer {
  name: string;
  index: number;
  color?: string;
}

export interface StepperFrame {
  index: number;
  title: string;
  description: string;
  activeLine: number;
  cells: StepperCell[];
  pointers: StepperPointer[];
  variables: { name: string; value: string }[];
}

export interface StepperSpec {
  title: string;
  codeLines: string[];
  frames: StepperFrame[];
  initialFrame: number;
}

/**
 * Extracts algorithm playback frames, memory cells, pointers, and synchronized source
 * trace from `payload.config`, synthesizing a step trace from active scene nodes if omitted.
 */
export function buildStepperSpec(snapshot: SceneSnapshot): StepperSpec {
  const config = asRecord(snapshot.payload?.config);
  const title =
    asString(config?.title) ||
    snapshot.payload?.title ||
    'Execution Trace & State Stepper';

  const rawCode = asArray(config?.codeLines)
    .filter((line): line is string => typeof line === 'string');

  const rawFrames = asArray(config?.frames);
  const sceneNodes = orderedNodes(snapshot);

  const codeLines =
    rawCode.length > 0
      ? rawCode
      : [
          'function processPipeline(nodes, target) {',
          '  for (let ptr = 0; ptr < nodes.length; ptr++) {',
          '    const current = inspect(nodes[ptr]);',
          '    if (current.isCritical) flagBottleneck(ptr);',
          '    commitState(current);',
          '  }',
          '  return complete(target);',
          '}',
        ];

  const frames: StepperFrame[] = [];

  for (let i = 0; i < rawFrames.length; i += 1) {
    const raw = asRecord(rawFrames[i]);
    if (!raw) continue;

    const rawCells = asArray(raw.cells);
    const cells: StepperCell[] = rawCells.flatMap((c, cIdx) => {
      if (typeof c === 'number' || typeof c === 'string') {
        return [{ id: `cell-${cIdx}`, label: `[${cIdx}]`, value: String(c) }];
      }
      const rec = asRecord(c);
      if (!rec) return [];
      const linkedNodeId = asString(rec.nodeId) || undefined;
      return [{
        id: asString(rec.id, `cell-${cIdx}`),
        label: asString(rec.label, `[${cIdx}]`),
        value: asString(rec.value, String(rec.val ?? '')),
        highlighted: rec.highlighted === true,
        ...(linkedNodeId ? { linkedNodeId } : {}),
      }];
    });

    const pointers: StepperPointer[] = asArray(raw.pointers).flatMap((p) => {
      const rec = asRecord(p);
      if (!rec) return [];
      const name = asString(rec.name);
      if (!name) return [];
      return [{
        name,
        index: Math.max(0, Math.round(asFiniteNumber(rec.index, 0))),
        ...(asString(rec.color) ? { color: asString(rec.color) } : {}),
      }];
    });

    const varsRec = asRecord(raw.variables);
    const variables = varsRec
      ? Object.entries(varsRec).map(([name, val]) => ({ name, value: String(val) }))
      : [];

    frames.push({
      index: i,
      title: asString(raw.title, `Step ${i + 1}`),
      description: asString(raw.description, ''),
      activeLine: clampNumber(Math.round(asFiniteNumber(raw.activeLine, 1)), 1, codeLines.length),
      cells,
      pointers,
      variables,
    });
  }

  if (frames.length === 0) {
    const items =
      sceneNodes.length > 0
        ? sceneNodes.slice(0, 7).map((n) => ({
            id: n.id,
            label: n.label.slice(0, 14),
            value: n.status.toUpperCase(),
            linkedNodeId: n.id,
          }))
        : [
            { id: 'c0', label: 'slot[0]', value: '12' },
            { id: 'c1', label: 'slot[1]', value: '27' },
            { id: 'c2', label: 'slot[2]', value: '41' },
            { id: 'c3', label: 'slot[3]', value: '64' },
            { id: 'c4', label: 'slot[4]', value: '89' },
          ];

    const stepCount = Math.max(2, items.length);
    for (let s = 0; s < stepCount; s += 1) {
      const ptr = s % items.length;
      const current = items[ptr];
      const isCrit = current.value === 'WARNING' || ptr === Math.floor(items.length / 2);
      frames.push({
        index: s,
        title: `Step ${s + 1} · Inspect ${current.label}`,
        description: isCrit
          ? `Pointer advances to index ${ptr}; highlighted hotspot checks invariant before commit.`
          : `Pointer visits ${current.label} at index ${ptr} and records clean transition.`,
        activeLine: isCrit ? 4 : 3,
        cells: items.map((cell, cIdx) => ({
          ...cell,
          highlighted: cIdx === ptr,
        })),
        pointers: [
          { name: 'ptr', index: ptr, color: '#C05800' },
          { name: 'tail', index: items.length - 1, color: '#713600' },
        ],
        variables: [
          { name: 'ptr', value: String(ptr) },
          { name: 'active', value: current.label },
          { name: 'state', value: current.value },
        ],
      });
    }
  }

  const initialFrame = clampNumber(
    Math.round(asFiniteNumber(config?.currentFrame, 0)),
    0,
    Math.max(0, frames.length - 1),
  );

  return { title, codeLines, frames, initialFrame };
}
