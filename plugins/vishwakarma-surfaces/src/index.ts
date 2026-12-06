import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type {} from '@deepseek-ai/dsh-skill';
import type { SurfaceType } from '../../../web/src/types/scene.ts';
import type {} from '../../vishwakarma-canvas/src/types.ts';
import { SurfaceSkillController } from './controller.ts';

export const name = 'vishwakarma-surfaces';
export const inject = ['canvas', 'skills'];

const SURFACES = [
  'graph',
  'simulation',
  'editorial',
  'stepper',
  'decision',
  'wireframe',
  'timeline',
  'whiteboard',
] as const;

/** Surface skill-pack configuration. */
export interface Config {
  defaultSurface?: SurfaceType;
}

export const Config: z<Config> = z.object({
  defaultSurface: z.union(SURFACES).default('graph'),
});

/** Register the initial skill and hot-swap it after each committed surface switch. */
export function apply(ctx: Context, config: Config = {}): void {
  const controller = new SurfaceSkillController(ctx);
  ctx.effect(() => {
    controller.mount(config.defaultSurface ?? 'graph');
    return () => controller.dispose();
  });
  ctx.on('canvas/surface-changed', (_session, surface) => {
    controller.mount(surface);
  });
}
