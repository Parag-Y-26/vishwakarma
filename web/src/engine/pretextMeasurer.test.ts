import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EDGE_PILL_DEFAULTS,
  NODE_CARD_DEFAULTS,
  clearMeasurementCache,
  ensureFontsLoaded,
  getMeasurementCacheStats,
  layoutTextWithObstacles,
  measureEdgePill,
  measureNodeCard,
  measureSceneNodes,
  measureTextBlock,
} from '@/engine/pretextMeasurer';
import { MeasuredTextSchema, SceneNodeSchema, type SceneNode } from '@/types/scene';

const originalOffscreenCanvas = globalThis.OffscreenCanvas;
const originalDocument = globalThis.document;

interface CanvasMockController {
  nullContext: boolean;
  throwOnMeasure: boolean;
  measureTextSpy: ReturnType<typeof vi.fn<(text: string) => number>>;
}

interface MockCanvas2DContext {
  font: string;
  letterSpacing: string;
  fontKerning: string;
  textRendering: string;
  measureText: (text: string) => {
    width: number;
    actualBoundingBoxLeft: number;
    actualBoundingBoxRight: number;
  };
}

/**
 * Shared dynamic controller so `@chenglou/pretext`'s singleton context stays wired across tests
 * while allowing per-test spy resets and error injection.
 */
const canvasMock: CanvasMockController = {
  nullContext: false,
  throwOnMeasure: false,
  measureTextSpy: vi.fn<(text: string) => number>((text: string) => text.length),
};

function installMockOffscreenCanvas(): void {
  class MockOffscreenCanvas {
    readonly width: number;
    readonly height: number;

    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }

    getContext(contextId: string): MockCanvas2DContext | null {
      if (contextId !== '2d' || canvasMock.nullContext) {
        return null;
      }

      const state: MockCanvas2DContext = {
        font: '10px sans-serif',
        letterSpacing: '0px',
        fontKerning: 'auto',
        textRendering: 'auto',
        measureText: (text: string) => {
          if (canvasMock.throwOnMeasure) {
            throw new Error('Simulated 2D context failure');
          }
          canvasMock.measureTextSpy(text);
          const match = /(?:^|\s)(\d+(?:\.\d+)?)px/i.exec(state.font);
          const fontSize = match ? Number.parseFloat(match[1]) : 14;
          const isMono = /mono/i.test(state.font);
          const charRatio = isMono ? 0.6 : 0.55;
          let width = 0;
          for (const ch of text) {
            const cp = ch.codePointAt(0) ?? 0;
            if (cp >= 0x1f000) {
              width += fontSize;
            } else if (ch === ' ') {
              width += fontSize * (isMono ? 0.6 : 0.28);
            } else {
              width += fontSize * charRatio;
            }
          }
          return {
            width,
            actualBoundingBoxLeft: 0,
            actualBoundingBoxRight: width,
          };
        },
      };

      return state;
    }
  }

  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    writable: true,
    value: MockOffscreenCanvas,
  });
}

function restoreGlobals(): void {
  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    writable: true,
    value: originalOffscreenCanvas,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: originalDocument,
  });
}

describe('pretextMeasurer', () => {
  beforeEach(() => {
    restoreGlobals();
    canvasMock.nullContext = false;
    canvasMock.throwOnMeasure = false;
    canvasMock.measureTextSpy.mockClear();
    clearMeasurementCache();
  });

  afterEach(() => {
    restoreGlobals();
    canvasMock.nullContext = false;
    canvasMock.throwOnMeasure = false;
    clearMeasurementCache();
    vi.restoreAllMocks();
  });

  describe('ensureFontsLoaded', () => {
    it('resolves immediately in SSR/Node environments without document', async () => {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: undefined,
      });

      await expect(ensureFontsLoaded()).resolves.toBeUndefined();
    });

    it('awaits document.fonts.ready when running in a browser-like environment', async () => {
      let resolved = false;
      const readyPromise = new Promise<void>((resolve) => {
        setTimeout(() => {
          resolved = true;
          resolve();
        }, 5);
      });

      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: {
          fonts: {
            ready: readyPromise,
          },
        },
      });

      await ensureFontsLoaded();
      expect(resolved).toBe(true);
    });

    it('resolves safely when document.fonts is unavailable or rejects', async () => {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: {
          fonts: {
            ready: Promise.reject(new Error('Font load failed')),
          },
        },
      });

      await expect(ensureFontsLoaded()).resolves.toBeUndefined();
    });
  });

  describe('headless Node deterministic fallback', () => {
    it('handles empty and whitespace-only text cleanly', () => {
      const empty = measureTextBlock('');
      expect(empty).toEqual({
        lines: [],
        width: 0,
        height: 0,
        lineHeight: NODE_CARD_DEFAULTS.titleLineHeight,
        lineCount: 0,
        font: NODE_CARD_DEFAULTS.titleFont,
      });
      expect(() => MeasuredTextSchema.parse(empty)).not.toThrow();

      const spaces = measureTextBlock('     ');
      expect(spaces.lineCount).toBe(0);
      expect(spaces.width).toBe(0);
      expect(spaces.height).toBe(0);
    });

    it('wraps multiline prose under maxWidth and computes exact block height', () => {
      const text =
        'Distributed rate limiter protects upstream PostgreSQL shards from sudden traffic spikes';
      const narrow = measureTextBlock(text, {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        maxWidth: 180,
      });

      expect(narrow.lineCount).toBeGreaterThan(2);
      expect(narrow.lines).toHaveLength(narrow.lineCount);
      expect(narrow.height).toBe(narrow.lineCount * 20);
      expect(narrow.width).toBeLessThanOrEqual(180.01);
      for (const line of narrow.lines) {
        expect(line.text.length).toBeGreaterThan(0);
        expect(line.width).toBeLessThanOrEqual(180.01);
      }
      expect(() => MeasuredTextSchema.parse(narrow)).not.toThrow();
    });

    it('preserves explicit newlines by default and collapses when whiteSpace is normal', () => {
      const preserved = measureTextBlock('First tier\n\nSecond tier', { maxWidth: 400 });
      expect(preserved.lines.map((line) => line.text)).toEqual([
        'First tier',
        '',
        'Second tier',
      ]);
      expect(preserved.lineCount).toBe(3);

      const collapsed = measureTextBlock('First tier\n\nSecond tier', {
        maxWidth: 400,
        whiteSpace: 'normal',
      });
      expect(collapsed.lines.map((line) => line.text)).toEqual(['First tier Second tier']);
      expect(collapsed.lineCount).toBe(1);
    });

    it('breaks very long unbreakable tokens and preserves all characters including emoji', () => {
      const longToken = 'https://gateway.internal.vishwakarma.dev/v1/sessions/abcdefghijklmno123456789';
      const measured = measureTextBlock(longToken, { maxWidth: 120 });

      expect(measured.lineCount).toBeGreaterThan(2);
      expect(measured.lines.map((line) => line.text).join('')).toBe(longToken);
      for (const line of measured.lines) {
        expect(line.width).toBeLessThanOrEqual(120.01);
      }

      const emojiToken = '🚀✨🔥⚡'.repeat(6);
      const emojiMeasured = measureTextBlock(emojiToken, { maxWidth: 64 });
      expect(emojiMeasured.lines.map((line) => line.text).join('')).toBe(emojiToken);
    });

    it('measures Chocolate Truffle node cards with outer padding and min/max bounds', () => {
      const shortNode = SceneNodeSchema.parse({
        id: 'api',
        label: 'API',
      });
      const shortBox = measureNodeCard(shortNode);

      expect(shortBox.width).toBe(NODE_CARD_DEFAULTS.minWidth);
      expect(shortBox.height).toBe(NODE_CARD_DEFAULTS.minHeight);
      expect(shortBox.font).toBe(NODE_CARD_DEFAULTS.titleFont);
      expect(shortBox.lineHeight).toBe(NODE_CARD_DEFAULTS.titleLineHeight);
      expect(shortBox.subtitleLines).toBeUndefined();
      expect(() => MeasuredTextSchema.parse(shortBox)).not.toThrow();

      const detailedNode = SceneNodeSchema.parse({
        id: 'pg-primary',
        label: 'PostgreSQL Primary Cluster',
        subtitle: 'p99 latency 42ms · 84% CPU',
        kind: 'database',
        status: 'warning',
      });
      const detailedBox = measureNodeCard(detailedNode);

      expect(detailedBox.width).toBeGreaterThanOrEqual(NODE_CARD_DEFAULTS.minWidth);
      expect(detailedBox.width).toBeLessThanOrEqual(NODE_CARD_DEFAULTS.maxWidth);
      expect(detailedBox.subtitleLines).toBeDefined();
      expect(detailedBox.subtitleFont).toBe(NODE_CARD_DEFAULTS.subtitleFont);
      expect(detailedBox.subtitleLineHeight).toBe(NODE_CARD_DEFAULTS.subtitleLineHeight);

      const expectedHeight =
        detailedBox.lineCount * NODE_CARD_DEFAULTS.titleLineHeight +
        NODE_CARD_DEFAULTS.subtitleGap +
        (detailedBox.subtitleLines?.length ?? 0) * NODE_CARD_DEFAULTS.subtitleLineHeight +
        NODE_CARD_DEFAULTS.paddingY * 2;
      expect(detailedBox.height).toBe(Math.max(NODE_CARD_DEFAULTS.minHeight, expectedHeight));
      expect(() => MeasuredTextSchema.parse(detailedBox)).not.toThrow();
    });

    it('ignores blank subtitles and handles empty node labels gracefully', () => {
      const blankSubtitleNode: SceneNode = {
        id: 'cache',
        label: 'Redis Cache',
        subtitle: '   ',
        kind: 'cache',
        status: 'normal',
      };
      const measuredBlankSub = measureNodeCard(blankSubtitleNode);
      expect(measuredBlankSub.subtitleLines).toBeUndefined();
      expect(measuredBlankSub.height).toBe(NODE_CARD_DEFAULTS.minHeight);

      const emptyLabelNode: SceneNode = {
        id: 'empty',
        label: '',
        kind: 'default',
        status: 'normal',
      };
      const measuredEmpty = measureNodeCard(emptyLabelNode);
      expect(measuredEmpty.width).toBe(NODE_CARD_DEFAULTS.minWidth);
      expect(measuredEmpty.height).toBe(NODE_CARD_DEFAULTS.minHeight);
      expect(measuredEmpty.lineCount).toBe(0);
    });

    it('batch-measures scene node maps via measureSceneNodes', () => {
      expect(measureSceneNodes({})).toEqual({});

      const nodes: Record<string, SceneNode> = {
        n1: SceneNodeSchema.parse({ id: 'n1', label: 'Ingress Router' }),
        n2: SceneNodeSchema.parse({
          id: 'n2',
          label: 'Token Compaction Waterfall',
          subtitle: '250 token budget',
        }),
      };

      const batch = measureSceneNodes(nodes);
      expect(Object.keys(batch)).toEqual(['n1', 'n2']);
      expect(batch.n1).toEqual(measureNodeCard(nodes.n1));
      expect(batch.n2).toEqual(measureNodeCard(nodes.n2));
    });

    it('measures espresso edge pills with JetBrains Mono and 10px side padding', () => {
      const emptyPill = measureEdgePill('');
      expect(emptyPill).toEqual({
        width: EDGE_PILL_DEFAULTS.paddingX * 2,
        height: EDGE_PILL_DEFAULTS.height,
        textWidth: 0,
      });

      const shortPill = measureEdgePill('gRPC');
      const longPill = measureEdgePill('async replication · 1.2k/s');

      expect(shortPill.height).toBe(22);
      expect(shortPill.width).toBeCloseTo(shortPill.textWidth + 20, 5);
      expect(longPill.height).toBe(22);
      expect(longPill.width).toBeGreaterThan(shortPill.width);
      expect(longPill.width).toBeCloseTo(longPill.textWidth + 20, 5);
    });

    it('flows text around variable obstacles and handles blocked rows safely', () => {
      expect(
        layoutTextWithObstacles('', {
          font: NODE_CARD_DEFAULTS.titleFont,
          lineHeight: 20,
          getLineWidth: () => 200,
        }),
      ).toEqual([]);

      const paragraph =
        'Pretext computes exact line geometries before layout solvers position SVG cards around interactive embedded charts.';

      const flowed = layoutTextWithObstacles(paragraph, {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        getLineWidth: (lineIndex, y) => {
          expect(y).toBe(lineIndex * 20);
          return lineIndex < 2 ? 120 : 280;
        },
      });

      expect(flowed.length).toBeGreaterThan(2);
      expect(flowed[0].width).toBeLessThanOrEqual(120.01);
      expect(flowed[1].width).toBeLessThanOrEqual(120.01);
      expect(flowed[2].width).toBeGreaterThan(120);

      // Mid-flow blocked band (width = 0) reserves an aligned gap without trailing empty lines.
      const withGap = layoutTextWithObstacles('Alpha beta gamma delta epsilon zeta eta theta', {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        getLineWidth: (lineIndex) => (lineIndex === 1 ? 0 : 120),
      });
      expect(withGap[1]).toMatchObject({ text: '', width: 0 });
      expect(withGap[withGap.length - 1].text.length).toBeGreaterThan(0);

      // Permanently blocked obstacle terminates safely instead of looping infinitely.
      const fullyBlocked = layoutTextWithObstacles('Unplaceable text', {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        getLineWidth: () => 0,
      });
      expect(fullyBlocked).toEqual([]);
    });
  });

  describe('mocked 2D canvas (real @chenglou/pretext path)', () => {
    it('executes real prepareWithSegments, layoutWithLines, and layoutNextLine', () => {
      installMockOffscreenCanvas();

      const block = measureTextBlock(
        'Edge gateway caches authentication tokens across regional workers',
        {
          font: NODE_CARD_DEFAULTS.titleFont,
          lineHeight: 20,
          maxWidth: 180,
        },
      );

      expect(canvasMock.measureTextSpy).toHaveBeenCalled();
      expect(block.lineCount).toBeGreaterThan(1);
      expect(block.height).toBe(block.lineCount * 20);
      expect(block.lines[0].start).toEqual({ segmentIndex: 0, graphemeIndex: 0 });
      expect(block.lines[0].end).toBeDefined();
      expect(() => MeasuredTextSchema.parse(block)).not.toThrow();

      // Obstacle-aware flow using Pretext's real layoutNextLine(prepared, maxWidth, start)
      const flowed = layoutTextWithObstacles(
        'Alpha bravo charlie delta echo foxtrot golf hotel india juliet',
        {
          font: NODE_CARD_DEFAULTS.titleFont,
          lineHeight: 20,
          getLineWidth: (lineIndex) => (lineIndex === 0 ? 90 : 220),
        },
      );

      expect(flowed.length).toBeGreaterThanOrEqual(2);
      expect(flowed[0].width).toBeLessThanOrEqual(90.01);
      expect(flowed[1].start).toEqual(flowed[0].end);
      expect(flowed[1].width).toBeGreaterThan(90);
    });

    it('caches prepared segments across widths and resets everything on clearMeasurementCache', () => {
      installMockOffscreenCanvas();
      const text = 'Canonical scene graph snapshot cached for fast relayout';

      const wide = measureTextBlock(text, {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        maxWidth: 320,
      });
      const initialCalls = canvasMock.measureTextSpy.mock.calls.length;
      expect(initialCalls).toBeGreaterThan(0);

      // Exact repeat hits blockMeasurementCache (0 extra canvas calls).
      const wideRepeat = measureTextBlock(text, {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        maxWidth: 320,
      });
      expect(wideRepeat).toEqual(wide);
      expect(canvasMock.measureTextSpy).toHaveBeenCalledTimes(initialCalls);

      // Mutating returned object does not corrupt cached results.
      wideRepeat.lines[0].text = 'MUTATED';
      const wideAfterMutation = measureTextBlock(text, {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        maxWidth: 320,
      });
      expect(wideAfterMutation.lines[0].text).not.toBe('MUTATED');

      // Different maxWidth hits preparedSegmentCache (still 0 extra canvas calls!).
      const narrow = measureTextBlock(text, {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        maxWidth: 140,
      });
      expect(narrow.lineCount).toBeGreaterThan(wide.lineCount);
      expect(canvasMock.measureTextSpy).toHaveBeenCalledTimes(initialCalls);

      const statsBeforeClear = getMeasurementCacheStats();
      expect(statsBeforeClear.preparedCount).toBeGreaterThanOrEqual(1);
      expect(statsBeforeClear.blockCount).toBeGreaterThanOrEqual(2);

      // Clearing cache forces fresh preparation on next measurement.
      clearMeasurementCache();
      const statsAfterClear = getMeasurementCacheStats();
      expect(statsAfterClear).toEqual({
        preparedCount: 0,
        fallbackPreparedCount: 0,
        blockCount: 0,
        pillCount: 0,
      });

      measureTextBlock(text, {
        font: NODE_CARD_DEFAULTS.titleFont,
        lineHeight: 20,
        maxWidth: 320,
      });
      expect(canvasMock.measureTextSpy.mock.calls.length).toBeGreaterThan(initialCalls);
    });

    it('falls back gracefully if OffscreenCanvas returns null or throws during measureText', () => {
      installMockOffscreenCanvas();

      canvasMock.nullContext = true;
      const nullCtxNode = measureNodeCard({
        id: 'n-null',
        label: 'Fallback on Null Context',
        kind: 'default',
        status: 'normal',
      });
      expect(nullCtxNode.width).toBeGreaterThanOrEqual(NODE_CARD_DEFAULTS.minWidth);
      expect(nullCtxNode.height).toBeGreaterThanOrEqual(NODE_CARD_DEFAULTS.minHeight);

      clearMeasurementCache();
      canvasMock.nullContext = false;
      canvasMock.throwOnMeasure = true;
      const throwCtxBlock = measureTextBlock(
        'Fallback when measureText throws in headless DOM environment',
      );
      expect(throwCtxBlock.lineCount).toBeGreaterThanOrEqual(1);
      expect(getMeasurementCacheStats().fallbackPreparedCount).toBe(1);
      expect(() => MeasuredTextSchema.parse(throwCtxBlock)).not.toThrow();

      // Verify layoutTextWithObstacles also falls back cleanly when measureText throws.
      const obstacleFallback = layoutTextWithObstacles(
        'Fallback obstacle stepping around embedded chart',
        {
          font: NODE_CARD_DEFAULTS.titleFont,
          lineHeight: 20,
          getLineWidth: (lineIndex) => (lineIndex === 0 ? 110 : 240),
        },
      );
      expect(obstacleFallback.length).toBeGreaterThanOrEqual(2);
    });
  });
});
