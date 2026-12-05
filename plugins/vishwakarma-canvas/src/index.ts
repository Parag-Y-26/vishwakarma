import { z } from 'zod';

export const SurfaceTypeSchema = z.enum([
  'graph',
  'simulation',
  'editorial',
  'stepper',
  'decision',
  'wireframe',
  'timeline',
  'whiteboard',
]);

export type SurfaceType = z.infer<typeof SurfaceTypeSchema>;

export const SceneNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  subtitle: z.string().optional(),
  kind: z.string().default('default'),
  status: z.enum(['normal', 'active', 'warning', 'done']).default('normal'),
});

export const SceneEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  label: z.string().optional(),
});

export const CanvasUpdateSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('switch_surface'),
    surface: SurfaceTypeSchema,
    reason: z.string(),
    carryOverIds: z.array(z.string()).optional(),
  }),
  z.object({
    action: z.literal('patch_scene'),
    ops: z.array(
      z.discriminatedUnion('op', [
        z.object({ op: z.literal('add_node'), node: SceneNodeSchema }),
        z.object({ op: z.literal('update_node'), id: z.string(), changes: SceneNodeSchema.partial() }),
        z.object({ op: z.literal('remove_node'), id: z.string() }),
        z.object({ op: z.literal('add_edge'), edge: SceneEdgeSchema }),
        z.object({ op: z.literal('focus'), nodeIds: z.array(z.string()) }),
      ])
    ),
  }),
]);

export type CanvasUpdate = z.infer<typeof CanvasUpdateSchema>;

export const name = 'vishwakarma-canvas';

export function apply(ctx: { effect?: (fn: () => () => void) => void }) {
  // Phase 2: register update_canvas tool on dsh ctx.tools & persist snapshots via ctx.deliverables
  ctx.effect?.(() => {
    return () => {
      // Reversible teardown
    };
  });
}
