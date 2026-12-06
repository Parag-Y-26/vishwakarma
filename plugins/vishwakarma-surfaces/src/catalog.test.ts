import { describe, expect, it } from 'vitest';
import { loadSurfaceSkill, SURFACE_DEFINITIONS, SURFACE_TYPES } from './catalog.ts';

describe('surface skill packs', () => {
  it('packages exactly the eight supported surfaces with loadable instructions', () => {
    expect(SURFACE_TYPES).toHaveLength(8);
    for (const surface of SURFACE_TYPES) {
      const definition = SURFACE_DEFINITIONS[surface];
      expect(definition.surface).toBe(surface);
      expect(definition.name).toBe(`vishwakarma-surface-${surface}`);
      expect(loadSurfaceSkill(surface)).toContain(`# ${surface[0]?.toUpperCase()}${surface.slice(1)} surface`);
    }
  });
});
