import { describe, expect, it } from 'vitest';
import { createCustomSurfaceRegistry } from './index.ts';

describe('vishwakarma-creator custom surface registry', () => {
  it('validates and registers safe custom pure-SVG surfaces', () => {
    const registry = createCustomSurfaceRegistry();
    const surface = registry.register({
      id: 'pcb-pinout',
      title: 'PCB Pinout Diagram',
      description: 'Interactive microcontroller pinout surface with signal callouts',
      layoutEngine: 'grid',
      triggerKeywords: ['pinout', 'gpio', 'esp32'],
      svgTemplate: '<svg viewBox="0 0 600 400"><rect x="100" y="60" width="400" height="280" rx="16"/></svg>',
    });

    expect(surface.id).toBe('pcb-pinout');
    expect(registry.list()).toHaveLength(1);
    expect(registry.unregister('pcb-pinout')).toBe(true);
    expect(registry.list()).toHaveLength(0);
  });

  it('rejects unsafe SVG templates containing scripts, foreignObject, or event handlers', () => {
    const registry = createCustomSurfaceRegistry();

    expect(() =>
      registry.register({
        id: 'bad-script',
        title: 'Bad Surface',
        description: 'Should fail validation',
        triggerKeywords: ['bad'],
        svgTemplate: '<svg><script>alert(1)</script></svg>',
      }),
    ).toThrow();

    expect(() =>
      registry.register({
        id: 'bad-fo',
        title: 'Foreign Object Surface',
        description: 'Should fail validation',
        triggerKeywords: ['bad'],
        svgTemplate: '<svg><foreignObject><div>hi</div></foreignObject></svg>',
      }),
    ).toThrow();
  });
});
