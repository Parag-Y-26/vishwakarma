import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-skill';
import type { SurfaceType } from '../../../web/src/types/scene.ts';
import { loadSurfaceSkill, SURFACE_DEFINITIONS } from './catalog.ts';

/** Owns one active runtime skill registration per surface controller. */
export class SurfaceSkillController {
  private readonly ctx: Context;
  private surface: SurfaceType | undefined;
  private unregister: (() => void) | undefined;

  constructor(ctx: Context) {
    this.ctx = ctx;
  }

  activeSurface(): SurfaceType | undefined {
    return this.surface;
  }

  /** Mount a new skill before withdrawing its predecessor. */
  mount(surface: SurfaceType): void {
    if (this.surface === surface && this.unregister) return;
    const definition = SURFACE_DEFINITIONS[surface];
    const content = loadSurfaceSkill(surface);
    const next = this.ctx.skills.register({
      name: definition.name,
      description: definition.description,
      whenToUse: definition.whenToUse,
      content,
      source: 'bundled',
      provider: 'vishwakarma-surfaces',
      invocation: { modelInvocable: true, userInvocable: false },
    });
    const previous = this.unregister;
    this.unregister = next;
    this.surface = surface;
    previous?.();
  }

  dispose(): void {
    this.unregister?.();
    this.unregister = undefined;
    this.surface = undefined;
  }
}
