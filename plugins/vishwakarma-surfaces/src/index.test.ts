import { describe, expect, it, vi } from 'vitest';
import type { Context } from '@deepseek-ai/cordis';
import type { SkillRegistration } from '@deepseek-ai/dsh-skill';
import type { SurfaceType } from '../../../web/src/types/scene.ts';
import { apply } from './index.ts';

describe('vishwakarma-surfaces plugin', () => {
  it('mounts the default surface skill in ctx.effect and hot-swaps on canvas/surface-changed', () => {
    const active: string[] = [];
    const disposed: string[] = [];
    let effectTeardown: (() => void) | undefined;
    let surfaceHandler: ((session: { id: string }, surface: SurfaceType) => void) | undefined;

    const ctx = {
      skills: {
        register: vi.fn((skill: SkillRegistration) => {
          active.push(skill.name);
          return () => {
            disposed.push(skill.name);
            const index = active.indexOf(skill.name);
            if (index >= 0) active.splice(index, 1);
          };
        }),
      },
      effect: vi.fn((fn: () => () => void) => {
        effectTeardown = fn();
        return () => effectTeardown?.();
      }),
      on: vi.fn((event: string, listener: (session: { id: string }, surface: SurfaceType) => void) => {
        if (event === 'canvas/surface-changed') surfaceHandler = listener;
        return () => {};
      }),
    } as unknown as Context;

    apply(ctx, { defaultSurface: 'graph' });
    expect(active).toEqual(['vishwakarma-surface-graph']);
    expect(disposed).toEqual([]);

    surfaceHandler?.({ id: 'session-1' }, 'simulation');
    expect(active).toEqual(['vishwakarma-surface-simulation']);
    expect(disposed).toEqual(['vishwakarma-surface-graph']);

    surfaceHandler?.({ id: 'session-1' }, 'decision');
    expect(active).toEqual(['vishwakarma-surface-decision']);
    expect(disposed).toEqual(['vishwakarma-surface-graph', 'vishwakarma-surface-simulation']);

    effectTeardown?.();
    expect(active).toEqual([]);
    expect(disposed).toEqual([
      'vishwakarma-surface-graph',
      'vishwakarma-surface-simulation',
      'vishwakarma-surface-decision',
    ]);
  });
});
