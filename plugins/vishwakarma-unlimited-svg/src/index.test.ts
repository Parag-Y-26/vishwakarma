import { describe, expect, it } from 'vitest';
import {
  MAX_MANIFEST_LAYERS,
  UnlimitedSvgConfigSchema,
  apply,
  buildLayerManifest,
  extractProgressiveSvg,
  storeTracedSvgResult,
  type UnlimitedSvgContextSummary,
  type UnlimitedSvgDeliverable,
  type UnlimitedSvgPluginContext,
} from './index.ts';

describe('vishwakarma-unlimited-svg plugin', () => {
  it('enforces activateOnImageOnly: true and bypasses text-only turns', () => {
    const config = UnlimitedSvgConfigSchema.parse({});
    expect(config.activateOnImageOnly).toBe(true);
    expect(config.maxTokens).toBe(16384);

    const listeners = new Map<string, (...args: unknown[]) => unknown>();
    const exposed: Array<{ key: string; value: unknown }> = [];
    const ctx: UnlimitedSvgPluginContext = {
      effect: (fn) => {
        fn();
      },
      on: (event, listener) => {
        listeners.set(event, listener);
        return () => {
          listeners.delete(event);
        };
      },
      context: {
        expose: (key, value) => exposed.push({ key, value }),
      },
    };

    apply(ctx, {});
    const beforeLlm = listeners.get('turn/before-llm');
    expect(beforeLlm).toBeDefined();

    // Text-only turn: returns undefined (zero overhead)
    expect(beforeLlm?.({ attachments: [] })).toBeUndefined();
    expect(beforeLlm?.({})).toBeUndefined();

    // Image attachment turn: activates specialist on traced_svg
    expect(
      beforeLlm?.({ attachments: [{ mimeType: 'image/png' }] }),
    ).toEqual({
      specialist: 'vishwakarma-unlimited-svg',
      activateOnImageOnly: true,
      model: 'baidu/Unlimited-SVG',
      surface: 'traced_svg',
    });
  });

  it('stores full SVG in deliverables while exposing only layerManifest to context', () => {
    const stored: UnlimitedSvgDeliverable[] = [];
    const summaries: UnlimitedSvgContextSummary[] = [];

    const listeners = new Map<string, (...args: unknown[]) => unknown>();
    const ctx: UnlimitedSvgPluginContext = {
      effect: (fn) => {
        fn();
      },
      on: (event, listener) => {
        listeners.set(event, listener);
        return () => {
          listeners.delete(event);
        };
      },
      deliverables: {
        store: (record) => stored.push(record),
      },
      context: {
        setSummary: (summary) => summaries.push(summary),
      },
    };

    apply(ctx, {});
    const rawSvg = `<svg viewBox="0 0 2048 2048"><g id="arch-box"><rect width="400" height="200"/></g><path d="M10 10 L90 90"/></svg>`;
    const onComplete = listeners.get('unlimited-svg/complete');
    onComplete?.({ svg: rawSvg, imageMode: 'diagram', deliverableId: 'deliv-1', focusedLayerId: 'arch-box' });

    expect(stored).toHaveLength(1);
    expect(stored[0]?.svg).toBe(rawSvg);
    expect(stored[0]?.layerManifest).toEqual({
      viewBox: '0 0 2048 2048',
      layers: [
        { id: 'arch-box', tag: 'g' },
        { id: 'svg-layer-2', tag: 'path' },
      ],
    });

    expect(summaries).toHaveLength(1);
    const contextJson = JSON.stringify(summaries[0]);
    expect(contextJson).not.toContain('<svg');
    expect(contextJson).not.toContain('<rect');
    expect(summaries[0]).toEqual({
      surface: 'traced_svg',
      deliverableId: 'deliv-1',
      focusedLayerId: 'arch-box',
      layerManifest: {
        viewBox: '0 0 2048 2048',
        layers: [
          { id: 'arch-box', tag: 'g' },
          { id: 'svg-layer-2', tag: 'path' },
        ],
      },
    });
  });

  it('caps buildLayerManifest at 60 layers and extracts progressive SVG identically', () => {
    const many = Array.from({ length: 75 }, (_, idx) => `<path id="p-${idx + 1}" d="M0 0"/>`).join('');
    const partial = `<svg viewBox="0 0 100 100">${many}<circle cx="1"`;
    const extracted = extractProgressiveSvg(partial, false);
    expect(extracted.endsWith('</svg>')).toBe(true);

    const manifest = buildLayerManifest(extracted);
    expect(manifest.layers).toHaveLength(MAX_MANIFEST_LAYERS);

    const direct = storeTracedSvgResult({}, { svg: extracted });
    expect(direct.contextSummary.layerManifest.layers).toHaveLength(60);
  });
});
