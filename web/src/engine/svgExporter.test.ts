import { describe, expect, it, vi } from 'vitest';
import { serializeStandaloneSvg } from './svgExporter';

describe('serializeStandaloneSvg', () => {
  it('adds XML header, namespaces, viewBox, and strips transient selection attributes', () => {
    const removedAttrs: string[] = [];
    const attrs: Record<string, string> = {};
    const mockClone = {
      setAttribute: (k: string, v: string) => {
        attrs[k] = v;
      },
      getAttribute: (k: string) => attrs[k] ?? null,
      querySelectorAll: (selector: string) => {
        if (selector === '[data-svg-selected]') {
          return [
            {
              removeAttribute: (a: string) => removedAttrs.push(a),
            },
          ];
        }
        return [];
      },
      insertBefore: vi.fn(),
      firstChild: null,
    };

    const mockSvg = {
      cloneNode: () => mockClone,
      getBoundingClientRect: () => ({ width: 800, height: 600 }),
    } as unknown as SVGSVGElement;

    vi.stubGlobal(
      'XMLSerializer',
      class {
        serializeToString() {
          return `<svg xmlns="${attrs.xmlns}" viewBox="${attrs.viewBox}"><g/></svg>`;
        }
      },
    );

    try {
      const xml = serializeStandaloneSvg(mockSvg, { embedThemeStyles: false });
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      expect(xml).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(xml).toContain('viewBox="0 0 800 600"');
      expect(removedAttrs).toEqual(['data-svg-selected']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
