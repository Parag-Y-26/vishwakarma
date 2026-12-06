import { describe, expect, it, vi } from 'vitest';
import type { Context } from '@deepseek-ai/cordis';
import type { SkillRegistration } from '@deepseek-ai/dsh-skill';
import { SurfaceSkillController } from './controller.ts';

function createContext() {
  const active: string[] = [];
  const disposed: string[] = [];
  const register = vi.fn((skill: SkillRegistration) => {
    active.push(skill.name);
    return () => {
      disposed.push(skill.name);
      const index = active.indexOf(skill.name);
      if (index >= 0) active.splice(index, 1);
    };
  });
  const ctx = { skills: { register } } as unknown as Context;
  return { ctx, active, disposed, register };
}

describe('surface skill hot swapping', () => {
  it('keeps one active skill and disposes predecessors and teardown', () => {
    const { ctx, active, disposed, register } = createContext();
    const controller = new SurfaceSkillController(ctx);
    controller.mount('graph');
    expect(active).toEqual(['vishwakarma-surface-graph']);

    controller.mount('simulation');
    expect(active).toEqual(['vishwakarma-surface-simulation']);
    expect(disposed).toEqual(['vishwakarma-surface-graph']);

    controller.mount('simulation');
    expect(register).toHaveBeenCalledTimes(2);

    controller.dispose();
    expect(active).toEqual([]);
    expect(disposed).toEqual(['vishwakarma-surface-graph', 'vishwakarma-surface-simulation']);
  });
});
