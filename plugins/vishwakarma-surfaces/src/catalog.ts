import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { SurfaceTypeSchema, type SurfaceType } from '../../../web/src/types/scene.ts';

export const SURFACE_TYPES = SurfaceTypeSchema.options;

export interface SurfaceDefinition {
  surface: SurfaceType;
  name: string;
  description: string;
  whenToUse: string;
}

export const SURFACE_DEFINITIONS: Record<SurfaceType, SurfaceDefinition> = {
  graph: {
    surface: 'graph',
    name: 'vishwakarma-surface-graph',
    description: 'Architecture maps, dependency graphs, code blueprints, and directed service relationships.',
    whenToUse: 'Systems, entities, dependencies, flows, and architecture.',
  },
  simulation: {
    surface: 'simulation',
    name: 'vishwakarma-surface-simulation',
    description: 'Interactive formulas, capacity models, throughput, latency, and bottleneck simulations.',
    whenToUse: 'Inputs, formulas, capacities, and bottlenecks that change together.',
  },
  editorial: {
    surface: 'editorial',
    name: 'vishwakarma-surface-editorial',
    description: 'Long-form explanations, mathematical walkthroughs, annotated prose, and illustrated tutorials.',
    whenToUse: 'Structured explanations with prose, equations, and figures.',
  },
  stepper: {
    surface: 'stepper',
    name: 'vishwakarma-surface-stepper',
    description: 'Algorithm traces, execution playback, array states, pointers, and step-by-step debugging.',
    whenToUse: 'Algorithms and state transitions viewed one step at a time.',
  },
  decision: {
    surface: 'decision',
    name: 'vishwakarma-surface-decision',
    description: 'Trade-off matrices, weighted comparisons, prioritization, and evidence-backed choices.',
    whenToUse: 'Options compared by explicit weighted criteria.',
  },
  wireframe: {
    surface: 'wireframe',
    name: 'vishwakarma-surface-wireframe',
    description: 'Sketchy interface mockups, layout alternatives, responsive UI structure, and design critique.',
    whenToUse: 'Interface layouts and UI design alternatives.',
  },
  timeline: {
    surface: 'timeline',
    name: 'vishwakarma-surface-timeline',
    description: 'Roadmaps, Gantt dependencies, milestones, schedules, and downstream delivery risk.',
    whenToUse: 'Chronological milestones and dependency-aware schedules.',
  },
  whiteboard: {
    surface: 'whiteboard',
    name: 'vishwakarma-surface-whiteboard',
    description: 'Freeform tutoring, hand-drawn callouts, visual reasoning, and incremental ink annotations.',
    whenToUse: 'Exploratory visual tutoring and freeform callouts.',
  },
};

export const SurfaceDefinitionSchema = z.object({
  surface: SurfaceTypeSchema,
  name: z.string().regex(/^vishwakarma-surface-[a-z]+$/),
  description: z.string().min(1),
  whenToUse: z.string().min(1),
});

/** Load and validate one packaged SKILL.md body. */
export function loadSurfaceSkill(surface: SurfaceType): string {
  const definition = SURFACE_DEFINITIONS[surface];
  const path = fileURLToPath(new URL(`../skills/${surface}/SKILL.md`, import.meta.url));
  const raw = readFileSync(path, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw);
  if (!match?.[1]) throw new Error(`vishwakarma-surfaces: ${path} has no frontmatter`);
  for (const field of ['name', 'description']) {
    if (!match[1].includes(`${field}:`)) {
      throw new Error(`vishwakarma-surfaces: ${path} has no ${field}`);
    }
  }
  if (!match[1].includes(`name: ${definition.name}`)) {
    throw new Error(`vishwakarma-surfaces: ${path} has the wrong skill name`);
  }
  const content = raw.slice(match[0].length).trim();
  if (content.length === 0) throw new Error(`vishwakarma-surfaces: ${path} has no instructions`);
  return content;
}
