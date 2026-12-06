import { describe, expect, it, vi } from 'vitest';
import {
  MAX_MANIFEST_LAYERS,
  buildLayerManifest,
  extractProgressiveSvg,
  makeSvgInteractive,
} from './unlimitedSvgPrep';

describe('extractProgressiveSvg', () => {
  it('returns empty string until an opening <svg ...> tag finishes', () => {
    expect(extractProgressiveSvg('Thinking...')).toBe('');
    expect(extractProgressiveSvg('<svg viewBox="0 0 100')).toBe('');
  });

  it('slices from <svg and safely closes open container tags at last completed >', () => {
    const partial =
      'Here is your vector:\n```xml\n<svg viewBox="0 0 2048 2048"><g id="hero"><rect x="10" y="10" width="50" height="50"/><path d="M0 0 L10';
    const result = extractProgressiveSvg(partial);
    expect(result).toBe(
      '<svg viewBox="0 0 2048 2048"><g id="hero"><rect x="10" y="10" width="50" height="50"/></g></svg>',
    );
  });

  it('stops cleanly at </svg> when complete', () => {
    const complete =
      'prefix <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"/></svg>\n```\nDone!';
    expect(extractProgressiveSvg(complete, true)).toBe(
      '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"/></svg>',
    );
  });

  it('closes truncated final streams safely when complete=true without </svg>', () => {
    const truncated =
      '<svg viewBox="0 0 100 100"><g id="a"><circle cx="10" cy="10" r="5"/><path d="M1';
    expect(extractProgressiveSvg(truncated, true)).toBe(
      '<svg viewBox="0 0 100 100"><g id="a"><circle cx="10" cy="10" r="5"/></g></svg>',
    );
  });
});

describe('buildLayerManifest', () => {
  it('collects top-level vector layers with deterministic ids and skips defs', () => {
    const svg = `<svg viewBox="0 0 2048 2048">
      <defs><linearGradient id="grad"><stop offset="0%"/></linearGradient></defs>
      <g id="frame"><rect x="0" y="0" width="100" height="100"/></g>
      <path d="M0 0 L10 10"/>
      <circle id="frame" cx="50" cy="50" r="10"/>
      <line x1="0" y1="0" x2="10" y2="10"/>
    </svg>`;

    const manifest = buildLayerManifest(svg);
    expect(manifest).toEqual({
      viewBox: '0 0 2048 2048',
      layers: [
        { id: 'frame', tag: 'g' },
        { id: 'svg-layer-2', tag: 'path' },
        { id: 'frame-2', tag: 'circle' },
        { id: 'svg-layer-4', tag: 'line' },
      ],
    });
  });

  it('caps layerManifest at 60 layers', () => {
    const paths = Array.from({ length: 85 }, (_, i) => `<path id="p-${i + 1}" d="M0 0"/>`).join('');
    const manifest = buildLayerManifest(`<svg viewBox="0 0 100 100">${paths}</svg>`);
    expect(manifest.layers).toHaveLength(MAX_MANIFEST_LAYERS);
    expect(manifest.layers[0]).toEqual({ id: 'p-1', tag: 'path' });
    expect(manifest.layers[59]).toEqual({ id: 'p-60', tag: 'path' });
  });
});

describe('makeSvgInteractive', () => {
  it('never returns unsanitized raw markup when DOM is unavailable', () => {
    const dangerous = '<svg><script>alert(1)</script><rect width="10" height="10"/></svg>';
    const result = makeSvgInteractive(dangerous);
    expect(result.html).toBe('');
    expect(result.layerIds).toEqual([]);
    expect(result.layerManifest.layers).toEqual([{ id: 'svg-layer-1', tag: 'rect' }]);
  });

  it('sanitizes via DOMPurify SVG profile, tags top-level layers, and caps layerManifest at 60', async () => {
    const taggedNodes: Array<{
      tagName: string;
      attrs: Record<string, string>;
    }> = Array.from({ length: 65 }, (_, idx) => {
      const attrs: Record<string, string> = idx === 0 ? { id: 'hero-group' } : {};
      return {
        tagName: idx % 2 === 0 ? 'g' : 'path',
        attrs,
      };
    });

    const makeMockElement = (
      tagName: string,
      attrs: Record<string, string>,
      children: unknown[] = [],
    ) => ({
      tagName,
      children,
      getAttribute: (name: string) => attrs[name] ?? null,
      setAttribute: (name: string, value: string) => {
        attrs[name] = value;
      },
      get outerHTML() {
        const attrStr = Object.entries(attrs)
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ');
        return `<${tagName}${attrStr ? ` ${attrStr}` : ''}></${tagName}>`;
      },
    });

    const childEls = taggedNodes.map((n) => makeMockElement(n.tagName, n.attrs));
    const defsEl = makeMockElement('defs', {});
    const svgAttrs: Record<string, string> = { viewBox: '0 0 2048 2048' };
    const svgEl = {
      tagName: 'svg',
      children: [defsEl, ...childEls],
      getAttribute: (name: string) => svgAttrs[name] ?? null,
      setAttribute: (name: string, value: string) => {
        svgAttrs[name] = value;
      },
      get outerHTML() {
        return `<svg id="${svgAttrs.id}" data-count="${childEls.length}">${childEls.map((c) => c.outerHTML).join('')}</svg>`;
      },
    };

    const sanitizeSpy = vi.fn((dirty: string) =>
      dirty
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
        .replace(/\son\w+="[^"]*"/gi, '')
        .replace(/javascript:[^"']*/gi, ''),
    );

    vi.resetModules();
    vi.doMock('dompurify', () => ({
      default: {
        isSupported: true,
        sanitize: sanitizeSpy,
      },
    }));

    vi.stubGlobal('window', {});
    vi.stubGlobal(
      'DOMParser',
      class {
        parseFromString() {
          return {
            querySelector: (selector: string) => (selector === 'svg' ? svgEl : null),
          };
        }
      },
    );

    try {
      const mod = await import('./unlimitedSvgPrep');
      const dirty =
        '<svg viewBox="0 0 2048 2048"><script>alert(1)</script><foreignObject><div>x</div></foreignObject><g id="hero-group" onclick="alert(1)"><a href="javascript:alert(1)"></a></g></svg>';
      const result = mod.makeSvgInteractive(dirty);

      expect(sanitizeSpy).toHaveBeenCalledWith(dirty, {
        USE_PROFILES: { svg: true, svgFilters: true },
        ADD_ATTR: ['data-svg-id', 'viewBox', 'preserveAspectRatio'],
      });
      expect(result.html).not.toContain('<script');
      expect(result.html).not.toContain('<foreignObject');
      expect(result.html).not.toContain('onclick');
      expect(result.html).not.toContain('javascript:');
      expect(result.layerIds).toHaveLength(65);
      expect(result.layerIds[0]).toBe('hero-group');
      expect(result.layerIds[1]).toBe('svg-layer-2');
      expect(result.layerManifest.viewBox).toBe('0 0 2048 2048');
      expect(result.layerManifest.layers).toHaveLength(60);
      expect(result.layerManifest.layers[0]).toEqual({ id: 'hero-group', tag: 'g' });
      expect(result.layerManifest.layers[1]).toEqual({ id: 'svg-layer-2', tag: 'path' });
    } finally {
      vi.doUnmock('dompurify');
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
