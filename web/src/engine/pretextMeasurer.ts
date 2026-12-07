import {
  clearCache as clearPretextCache,
  layoutNextLine,
  layoutWithLines,
  prepareWithSegments,
  type LayoutCursor,
  type LayoutLine,
  type PrepareOptions,
  type PreparedTextWithSegments,
  type WordBreakMode,
} from '@chenglou/pretext';
import type { MeasuredLine, MeasuredText, SceneNode } from '@/types/scene';
import { getExplicitVisualHeight } from '@/lib/nodeVisuals';

/**
 * Supported whitespace normalization modes matching `@chenglou/pretext`.
 */
export type WhiteSpaceMode = NonNullable<PrepareOptions['whiteSpace']>;

/**
 * Chocolate Truffle node card typography and box dimension defaults.
 */
export const NODE_CARD_DEFAULTS = {
  paddingX: 16,
  paddingY: 14,
  maxWidth: 240,
  minWidth: 136,
  minHeight: 54,
  titleFont: '600 14px Inter, system-ui, sans-serif',
  titleLineHeight: 20,
  subtitleFont: '400 12px Inter, system-ui, sans-serif',
  subtitleLineHeight: 17,
  subtitleGap: 6,
} as const;

/**
 * Espresso edge pill typography and padding defaults.
 */
export const EDGE_PILL_DEFAULTS = {
  font: '500 10.5px "JetBrains Mono", monospace',
  height: 22,
  paddingX: 10,
} as const;

const DEFAULT_TEXT_BLOCK_MAX_WIDTH =
  NODE_CARD_DEFAULTS.maxWidth - NODE_CARD_DEFAULTS.paddingX * 2;
const MAX_CACHE_ENTRIES = 2048;
const MAX_OBSTACLE_LINES = 10_000;
const MAX_CONSECUTIVE_BLOCKED_LINES = 128;
const LINE_FIT_EPSILON = 0.005;

export interface MeasureTextBlockOptions {
  font?: string;
  lineHeight?: number;
  maxWidth?: number;
  whiteSpace?: WhiteSpaceMode;
  wordBreak?: WordBreakMode;
  letterSpacing?: number;
}

export interface MeasureNodeCardOptions {
  paddingX?: number;
  paddingY?: number;
  maxWidth?: number;
  minWidth?: number;
  minHeight?: number;
  titleFont?: string;
  titleLineHeight?: number;
  subtitleFont?: string;
  subtitleLineHeight?: number;
  subtitleGap?: number;
  whiteSpace?: WhiteSpaceMode;
  wordBreak?: WordBreakMode;
  letterSpacing?: number;
}

export interface EdgePillMeasurement {
  width: number;
  height: number;
  textWidth: number;
}

export interface ObstacleLayoutOptions {
  font: string;
  lineHeight: number;
  getLineWidth: (lineIndex: number, y: number) => number;
  whiteSpace?: WhiteSpaceMode;
  wordBreak?: WordBreakMode;
  letterSpacing?: number;
}

export interface MeasurementCacheStats {
  preparedCount: number;
  fallbackPreparedCount: number;
  blockCount: number;
  pillCount: number;
}

interface FallbackSegment {
  kind: 'text' | 'space' | 'hard-break';
  text: string;
  width: number;
  graphemes: string[];
  graphemeWidths: number[];
}

interface FallbackPrepared {
  whiteSpace: WhiteSpaceMode;
  segments: FallbackSegment[];
}

interface ParsedFontMetrics {
  fontSize: number;
  isBold: boolean;
  isMono: boolean;
}

const preparedSegmentCache = new Map<string, PreparedTextWithSegments>();
const fallbackPreparedCache = new Map<string, FallbackPrepared>();
const blockMeasurementCache = new Map<string, MeasuredText>();
const edgePillCache = new Map<string, EdgePillMeasurement>();

let canvasAvailableCache: boolean | null = null;
let cachedGraphemeSegmenter: Intl.Segmenter | null | undefined;

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

function getGraphemeSegmenter(): Intl.Segmenter | null {
  if (cachedGraphemeSegmenter !== undefined) {
    return cachedGraphemeSegmenter;
  }
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    cachedGraphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  } else {
    cachedGraphemeSegmenter = null;
  }
  return cachedGraphemeSegmenter;
}

function splitGraphemes(text: string): string[] {
  const segmenter = getGraphemeSegmenter();
  if (segmenter === null) {
    return Array.from(text);
  }
  const graphemes: string[] = [];
  for (const part of segmenter.segment(text)) {
    graphemes.push(part.segment);
  }
  return graphemes;
}

function roundPx(value: number): number {
  return Math.round(value * 100) / 100;
}

function ceilPx(value: number): number {
  return Math.ceil(value * 100) / 100;
}

function normalizeFont(font: string | undefined, fallback: string): string {
  if (typeof font !== 'string') {
    return fallback;
  }
  const trimmed = font.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function normalizePositiveNumber(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return value;
}

function normalizeNonNegativeNumber(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return value;
}

function normalizeMaxWidth(value: number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (Number.isNaN(value) || value === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.max(0, value);
}

function resolveWhiteSpace(text: string, explicit?: WhiteSpaceMode): WhiteSpaceMode {
  if (explicit !== undefined) {
    return explicit;
  }
  return text.includes('\n') ? 'pre-wrap' : 'normal';
}

function normalizeLetterSpacing(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return value;
}

function buildPrepareCacheKey(text: string, font: string, options: PrepareOptions): string {
  return JSON.stringify([
    font,
    options.whiteSpace ?? 'normal',
    options.wordBreak ?? 'normal',
    options.letterSpacing ?? 0,
    text,
  ]);
}

function buildBlockCacheKey(
  text: string,
  font: string,
  lineHeight: number,
  maxWidth: number,
  options: PrepareOptions,
): string {
  return JSON.stringify([
    font,
    lineHeight,
    maxWidth === Number.POSITIVE_INFINITY ? 'INF' : maxWidth,
    options.whiteSpace ?? 'normal',
    options.wordBreak ?? 'normal',
    options.letterSpacing ?? 0,
    text,
  ]);
}

function cloneMeasuredLine(line: MeasuredLine): MeasuredLine {
  return {
    text: line.text,
    width: line.width,
    ...(line.start ? { start: { ...line.start } } : {}),
    ...(line.end ? { end: { ...line.end } } : {}),
  };
}

function cloneMeasuredText(measured: MeasuredText): MeasuredText {
  return {
    lines: measured.lines.map(cloneMeasuredLine),
    width: measured.width,
    height: measured.height,
    lineHeight: measured.lineHeight,
    lineCount: measured.lineCount,
    font: measured.font,
    ...(measured.subtitleLines
      ? { subtitleLines: measured.subtitleLines.map(cloneMeasuredLine) }
      : {}),
    ...(measured.subtitleLineHeight !== undefined
      ? { subtitleLineHeight: measured.subtitleLineHeight }
      : {}),
    ...(measured.subtitleFont !== undefined ? { subtitleFont: measured.subtitleFont } : {}),
  };
}

function toMeasuredLine(line: LayoutLine): MeasuredLine {
  return {
    text: line.text,
    width: Math.max(0, Number.isFinite(line.width) ? line.width : 0),
    start: {
      segmentIndex: line.start.segmentIndex,
      graphemeIndex: line.start.graphemeIndex,
    },
    end: {
      segmentIndex: line.end.segmentIndex,
      graphemeIndex: line.end.graphemeIndex,
    },
  };
}

function detectCanvasMeasurementSupport(): boolean {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const ctx = new OffscreenCanvas(1, 1).getContext('2d');
      if (ctx !== null && typeof ctx.measureText === 'function') {
        return true;
      }
    } catch {
      // Fall through to DOM canvas check or deterministic fallback.
    }
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (ctx !== null && typeof ctx.measureText === 'function') {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function tryPrepareWithPretext(
  text: string,
  font: string,
  options: PrepareOptions,
): PreparedTextWithSegments | null {
  if (canvasAvailableCache === null) {
    canvasAvailableCache = detectCanvasMeasurementSupport();
  }
  if (!canvasAvailableCache) {
    return null;
  }

  const cacheKey = buildPrepareCacheKey(text, font, options);
  const cached = preparedSegmentCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const prepared = prepareWithSegments(text, font, options);
    setBoundedCache(preparedSegmentCache, cacheKey, prepared);
    return prepared;
  } catch {
    return null;
  }
}

function parseFontMetrics(font: string): ParsedFontMetrics {
  const sizeMatch = /(?:^|\s)(\d+(?:\.\d+)?)px/i.exec(font);
  const fontSize = sizeMatch ? Math.max(1, Number.parseFloat(sizeMatch[1])) : 14;
  const weightMatch = /(?:^|\s)([6-9]\d\d|bold)(?=\s|$)/i.exec(font);
  const isBold = weightMatch !== null;
  const isMono = /monospace|\bmono\b|jetbrains\s*mono|fira\s*code|consolas|courier/i.test(font);
  return { fontSize, isBold, isMono };
}

function isWideCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x11ff) ||
    (codePoint >= 0x2e80 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff01 && codePoint <= 0xff60) ||
    codePoint >= 0x1f000
  );
}

function estimateGraphemeWidth(
  grapheme: string,
  metrics: ParsedFontMetrics,
  letterSpacing: number,
): number {
  if (grapheme.length === 0 || grapheme === '\u200B' || grapheme === '\u00AD') {
    return 0;
  }

  const { fontSize, isBold, isMono } = metrics;
  const codePoint = grapheme.codePointAt(0) ?? 0;

  let ratio: number;
  if (isMono) {
    ratio = isWideCodePoint(codePoint) ? 1.0 : 0.6;
  } else if (grapheme === ' ') {
    ratio = 0.27;
  } else if (grapheme === '\t') {
    ratio = 1.08;
  } else if (isWideCodePoint(codePoint)) {
    ratio = 1.0;
  } else if (/^[ilIjtf!.,:;'|()[\]/\\]$/.test(grapheme)) {
    ratio = 0.32;
  } else if (/^[WMmw@%&#]$/.test(grapheme)) {
    ratio = 0.78;
  } else if (/^[A-Z]$/.test(grapheme)) {
    ratio = 0.65;
  } else if (/^[0-9]$/.test(grapheme)) {
    ratio = 0.56;
  } else {
    ratio = 0.53;
  }

  const boldFactor = !isMono && isBold && grapheme !== ' ' ? 1.03 : 1.0;
  return Math.max(0, fontSize * ratio * boldFactor + letterSpacing);
}

function pushFallbackTextTokens(
  rawToken: string,
  metrics: ParsedFontMetrics,
  letterSpacing: number,
  wordBreak: WordBreakMode,
  segments: FallbackSegment[],
): void {
  const parts = rawToken.split('\u200B');
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    if (part.length === 0) {
      continue;
    }

    const graphemes = splitGraphemes(part);
    if (wordBreak === 'normal') {
      // Split CJK/wide graphemes into individual breakable segments to mirror UAX #14.
      let buffer: string[] = [];
      for (const grapheme of graphemes) {
        const cp = grapheme.codePointAt(0) ?? 0;
        if (isWideCodePoint(cp)) {
          if (buffer.length > 0) {
            segments.push(buildTextSegment(buffer, metrics, letterSpacing));
            buffer = [];
          }
          segments.push(buildTextSegment([grapheme], metrics, letterSpacing));
        } else {
          buffer.push(grapheme);
        }
      }
      if (buffer.length > 0) {
        segments.push(buildTextSegment(buffer, metrics, letterSpacing));
      }
    } else {
      segments.push(buildTextSegment(graphemes, metrics, letterSpacing));
    }
  }
}

function buildTextSegment(
  graphemes: string[],
  metrics: ParsedFontMetrics,
  letterSpacing: number,
): FallbackSegment {
  const graphemeWidths = graphemes.map((g) => estimateGraphemeWidth(g, metrics, letterSpacing));
  const width = graphemeWidths.reduce((sum, w) => sum + w, 0);
  return {
    kind: 'text',
    text: graphemes.join(''),
    width,
    graphemes,
    graphemeWidths,
  };
}

function buildSpaceSegment(
  text: string,
  metrics: ParsedFontMetrics,
  letterSpacing: number,
): FallbackSegment {
  const graphemes = splitGraphemes(text);
  const graphemeWidths = graphemes.map((g) => estimateGraphemeWidth(g, metrics, letterSpacing));
  const width = graphemeWidths.reduce((sum, w) => sum + w, 0);
  return {
    kind: 'space',
    text,
    width,
    graphemes,
    graphemeWidths,
  };
}

function getOrPrepareFallback(
  text: string,
  font: string,
  options: PrepareOptions,
): FallbackPrepared {
  const cacheKey = buildPrepareCacheKey(text, font, options);
  const cached = fallbackPreparedCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const whiteSpace: WhiteSpaceMode = options.whiteSpace ?? 'normal';
  const wordBreak: WordBreakMode = options.wordBreak ?? 'normal';
  const letterSpacing = normalizeLetterSpacing(options.letterSpacing);
  const metrics = parseFontMetrics(font);
  const segments: FallbackSegment[] = [];

  if (whiteSpace === 'normal') {
    const collapsed = text
      .replace(/[ \t\n\r\f]+/g, ' ')
      .replace(/^ /, '')
      .replace(/ $/, '');

    if (collapsed.length > 0) {
      const tokens = collapsed.match(/ +|[^ ]+/g) ?? [];
      for (const token of tokens) {
        if (token[0] === ' ') {
          segments.push(buildSpaceSegment(token, metrics, letterSpacing));
        } else {
          pushFallbackTextTokens(token, metrics, letterSpacing, wordBreak, segments);
        }
      }
    }
  } else {
    const normalized = text.replace(/\r\n/g, '\n').replace(/[\r\f]/g, '\n');
    const chunks = normalized.split('\n');
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (chunk.length > 0) {
        const tokens = chunk.match(/[ \t]+|[^ \t]+/g) ?? [];
        for (const token of tokens) {
          if (token[0] === ' ' || token[0] === '\t') {
            segments.push(buildSpaceSegment(token, metrics, letterSpacing));
          } else {
            pushFallbackTextTokens(token, metrics, letterSpacing, wordBreak, segments);
          }
        }
      }
      if (i < chunks.length - 1) {
        segments.push({
          kind: 'hard-break',
          text: '\n',
          width: 0,
          graphemes: [],
          graphemeWidths: [],
        });
      }
    }
  }

  const prepared: FallbackPrepared = { whiteSpace, segments };
  setBoundedCache(fallbackPreparedCache, cacheKey, prepared);
  return prepared;
}

function normalizeFallbackLineStart(
  prepared: FallbackPrepared,
  start: LayoutCursor,
): LayoutCursor | null {
  const { segments, whiteSpace } = prepared;
  let segmentIndex = start.segmentIndex;
  const graphemeIndex = start.graphemeIndex;

  if (segmentIndex >= segments.length) {
    return null;
  }

  if (graphemeIndex > 0) {
    return { segmentIndex, graphemeIndex };
  }

  if (whiteSpace === 'normal') {
    while (segmentIndex < segments.length && segments[segmentIndex].kind === 'space') {
      segmentIndex += 1;
    }
    if (segmentIndex >= segments.length) {
      return null;
    }
  }

  return { segmentIndex, graphemeIndex: 0 };
}

function fallbackStepNextLine(
  prepared: FallbackPrepared,
  maxWidth: number,
  cursor: LayoutCursor = { segmentIndex: 0, graphemeIndex: 0 },
): MeasuredLine | null {
  const lineStart = normalizeFallbackLineStart(prepared, cursor);
  if (lineStart === null) {
    return null;
  }

  const { segments, whiteSpace } = prepared;
  const limit = Math.max(0, maxWidth) + LINE_FIT_EPSILON;

  let idx = lineStart.segmentIndex;
  let gIdx = lineStart.graphemeIndex;

  if (gIdx === 0 && segments[idx].kind === 'hard-break') {
    return {
      text: '',
      width: 0,
      start: lineStart,
      end: { segmentIndex: idx + 1, graphemeIndex: 0 },
    };
  }

  let hasContent = false;
  let contentText = '';
  let contentWidth = 0;
  let pendingSpaceText = '';
  let pendingSpaceWidth = 0;

  while (idx < segments.length) {
    const seg = segments[idx];

    if (seg.kind === 'hard-break') {
      return {
        text: contentText,
        width: roundPx(contentWidth),
        start: lineStart,
        end: { segmentIndex: idx + 1, graphemeIndex: 0 },
      };
    }

    if (seg.kind === 'space') {
      if (whiteSpace === 'normal') {
        if (!hasContent) {
          idx += 1;
          continue;
        }
        pendingSpaceText += seg.text;
        pendingSpaceWidth += seg.width;
        idx += 1;
        continue;
      }

      // pre-wrap preserves spaces, discarding overflow space at wrap point.
      if (!hasContent) {
        if (contentWidth + seg.width <= limit || seg.graphemes.length === 0) {
          contentText += seg.text;
          contentWidth += seg.width;
          hasContent = true;
          idx += 1;
          continue;
        }
        // Break long run of preserved spaces across lines if narrower than space run.
        let spaceText = '';
        let spaceW = 0;
        let endG = 0;
        while (endG < seg.graphemes.length) {
          const gw = seg.graphemeWidths[endG];
          if (endG > 0 && spaceW + gw > limit) {
            break;
          }
          spaceText += seg.graphemes[endG];
          spaceW += gw;
          endG += 1;
        }
        return {
          text: spaceText,
          width: roundPx(spaceW),
          start: lineStart,
          end:
            endG >= seg.graphemes.length
              ? { segmentIndex: idx + 1, graphemeIndex: 0 }
              : { segmentIndex: idx, graphemeIndex: endG },
        };
      }

      if (contentWidth + pendingSpaceWidth + seg.width <= limit) {
        pendingSpaceText += seg.text;
        pendingSpaceWidth += seg.width;
        idx += 1;
        continue;
      }

      return {
        text: contentText,
        width: roundPx(contentWidth),
        start: lineStart,
        end: { segmentIndex: idx, graphemeIndex: 0 },
      };
    }

    // Text segment
    const remainingGraphemes = gIdx === 0 ? seg.graphemes : seg.graphemes.slice(gIdx);
    const remainingWidths = gIdx === 0 ? seg.graphemeWidths : seg.graphemeWidths.slice(gIdx);
    const segText = gIdx === 0 ? seg.text : remainingGraphemes.join('');
    const segWidth =
      gIdx === 0 ? seg.width : remainingWidths.reduce((total, w) => total + w, 0);

    if (!hasContent) {
      if (segWidth <= limit || remainingGraphemes.length <= 1) {
        contentText = segText;
        contentWidth = segWidth;
        hasContent = true;
        idx += 1;
        gIdx = 0;
        continue;
      }

      // Emergency break inside an overflowing unbreakable word.
      let pieceText = '';
      let pieceWidth = 0;
      let taken = 0;
      while (taken < remainingGraphemes.length) {
        const gw = remainingWidths[taken];
        if (taken > 0 && pieceWidth + gw > limit) {
          break;
        }
        pieceText += remainingGraphemes[taken];
        pieceWidth += gw;
        taken += 1;
      }
      const nextGraphemeIndex = gIdx + taken;
      return {
        text: pieceText,
        width: roundPx(pieceWidth),
        start: lineStart,
        end:
          nextGraphemeIndex >= seg.graphemes.length
            ? { segmentIndex: idx + 1, graphemeIndex: 0 }
            : { segmentIndex: idx, graphemeIndex: nextGraphemeIndex },
      };
    }

    if (contentWidth + pendingSpaceWidth + segWidth <= limit) {
      contentText += pendingSpaceText + segText;
      contentWidth += pendingSpaceWidth + segWidth;
      pendingSpaceText = '';
      pendingSpaceWidth = 0;
      idx += 1;
      gIdx = 0;
      continue;
    }

    // Current segment overflows: emit accumulated line before `idx`.
    return {
      text: contentText,
      width: roundPx(contentWidth),
      start: lineStart,
      end: { segmentIndex: idx, graphemeIndex: 0 },
    };
  }

  return {
    text: contentText,
    width: roundPx(contentWidth),
    start: lineStart,
    end: { segmentIndex: idx, graphemeIndex: 0 },
  };
}

function fallbackLayoutWithLines(prepared: FallbackPrepared, maxWidth: number): MeasuredLine[] {
  const lines: MeasuredLine[] = [];
  let cursor: LayoutCursor = { segmentIndex: 0, graphemeIndex: 0 };

  while (lines.length < MAX_OBSTACLE_LINES) {
    const line = fallbackStepNextLine(prepared, maxWidth, cursor);
    if (line === null || line.end === undefined) {
      break;
    }
    if (
      line.end.segmentIndex === cursor.segmentIndex &&
      line.end.graphemeIndex === cursor.graphemeIndex
    ) {
      break;
    }
    lines.push(line);
    cursor = line.end;
  }

  return lines;
}

function stepLinesWithObstacles(
  lineHeight: number,
  getLineWidth: (lineIndex: number, y: number) => number,
  stepNext: (maxWidth: number, cursor: LayoutCursor | undefined) => MeasuredLine | null,
): MeasuredLine[] {
  const lines: MeasuredLine[] = [];
  let cursor: LayoutCursor | undefined = undefined;
  let lineIndex = 0;
  let pendingBlockedLines = 0;

  while (lineIndex < MAX_OBSTACLE_LINES) {
    const y = lineIndex * lineHeight;
    const rawWidth = getLineWidth(lineIndex, y);
    const maxWidth = Number.isNaN(rawWidth) ? 0 : rawWidth;

    if (maxWidth <= 0) {
      pendingBlockedLines += 1;
      if (pendingBlockedLines > MAX_CONSECUTIVE_BLOCKED_LINES) {
        break;
      }
      lineIndex += 1;
      continue;
    }

    const nextLine = stepNext(maxWidth, cursor);
    if (nextLine === null) {
      break;
    }

    if (
      cursor !== undefined &&
      nextLine.end !== undefined &&
      nextLine.end.segmentIndex === cursor.segmentIndex &&
      nextLine.end.graphemeIndex === cursor.graphemeIndex
    ) {
      break;
    }

    while (pendingBlockedLines > 0) {
      lines.push({
        text: '',
        width: 0,
        ...(cursor ? { start: { ...cursor }, end: { ...cursor } } : {}),
      });
      pendingBlockedLines -= 1;
    }

    lines.push(nextLine);
    cursor = nextLine.end;
    lineIndex += 1;

    if (cursor === undefined) {
      break;
    }
  }

  return lines;
}

/**
 * Awaits browser font loading before Canvas/Pretext measurement; resolves immediately in SSR/Node.
 */
export async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined') {
    return;
  }
  const fontSet = document.fonts;
  if (!fontSet || typeof fontSet.ready?.then !== 'function') {
    return;
  }
  try {
    await fontSet.ready;
  } catch {
    // Keep canvas layout resilient if the runtime FontFaceSet rejects.
  }
}

/**
 * Clears cached Pretext prepared segments, fallback segments, block measurements, and pill boxes.
 */
export function clearMeasurementCache(): void {
  preparedSegmentCache.clear();
  fallbackPreparedCache.clear();
  blockMeasurementCache.clear();
  edgePillCache.clear();
  canvasAvailableCache = null;
  clearPretextCache();
}

/**
 * Returns current cache sizes for diagnostics and testing.
 */
export function getMeasurementCacheStats(): MeasurementCacheStats {
  return {
    preparedCount: preparedSegmentCache.size,
    fallbackPreparedCount: fallbackPreparedCache.size,
    blockCount: blockMeasurementCache.size,
    pillCount: edgePillCache.size,
  };
}

/**
 * Measures a multiline text block using `@chenglou/pretext` (or deterministic Node fallback).
 */
export function measureTextBlock(
  text: string,
  options: MeasureTextBlockOptions = {},
): MeasuredText {
  const font = normalizeFont(options.font, NODE_CARD_DEFAULTS.titleFont);
  const lineHeight = normalizePositiveNumber(
    options.lineHeight,
    NODE_CARD_DEFAULTS.titleLineHeight,
  );
  const maxWidth = normalizeMaxWidth(options.maxWidth, DEFAULT_TEXT_BLOCK_MAX_WIDTH);
  const whiteSpace = resolveWhiteSpace(text, options.whiteSpace);
  const wordBreak: WordBreakMode = options.wordBreak ?? 'normal';
  const letterSpacing = normalizeLetterSpacing(options.letterSpacing);
  const prepareOptions: PrepareOptions = { whiteSpace, wordBreak, letterSpacing };

  const cacheKey = buildBlockCacheKey(text, font, lineHeight, maxWidth, prepareOptions);
  const cached = blockMeasurementCache.get(cacheKey);
  if (cached !== undefined) {
    return cloneMeasuredText(cached);
  }

  if (text.length === 0) {
    const emptyResult: MeasuredText = {
      lines: [],
      width: 0,
      height: 0,
      lineHeight,
      lineCount: 0,
      font,
    };
    setBoundedCache(blockMeasurementCache, cacheKey, emptyResult);
    return cloneMeasuredText(emptyResult);
  }

  const prepared = tryPrepareWithPretext(text, font, prepareOptions);
  if (prepared !== null) {
    try {
      const laidOut = layoutWithLines(prepared, maxWidth, lineHeight);
      const lines = laidOut.lines.map(toMeasuredLine);
      const maxLineWidth = lines.reduce((max, line) => Math.max(max, line.width), 0);
      const result: MeasuredText = {
        lines,
        width: maxLineWidth,
        height: laidOut.height,
        lineHeight,
        lineCount: laidOut.lineCount,
        font,
      };
      setBoundedCache(blockMeasurementCache, cacheKey, result);
      return cloneMeasuredText(result);
    } catch {
      // Fall through to deterministic fallback if Pretext layout throws.
    }
  }

  const fallbackPrepared = getOrPrepareFallback(text, font, prepareOptions);
  const lines = fallbackLayoutWithLines(fallbackPrepared, maxWidth);
  const maxLineWidth = lines.reduce((max, line) => Math.max(max, line.width), 0);
  const result: MeasuredText = {
    lines,
    width: maxLineWidth,
    height: lines.length * lineHeight,
    lineHeight,
    lineCount: lines.length,
    font,
  };
  setBoundedCache(blockMeasurementCache, cacheKey, result);
  return cloneMeasuredText(result);
}

/**
 * Measures a Chocolate Truffle SVG node card and returns OUTER bounding dimensions (with padding)
 * plus wrapped title/subtitle lines for identical `<SvgNodeCard>` and `elkjs` geometry.
 */
export function measureNodeCard(
  node: SceneNode,
  options: MeasureNodeCardOptions = {},
): MeasuredText {
  const paddingX = normalizeNonNegativeNumber(options.paddingX, NODE_CARD_DEFAULTS.paddingX);
  const paddingY = normalizeNonNegativeNumber(options.paddingY, NODE_CARD_DEFAULTS.paddingY);
  const maxWidth = normalizePositiveNumber(options.maxWidth, NODE_CARD_DEFAULTS.maxWidth);
  const minWidth =
    options.minWidth !== undefined
      ? normalizeNonNegativeNumber(options.minWidth, NODE_CARD_DEFAULTS.minWidth)
      : Math.min(NODE_CARD_DEFAULTS.minWidth, maxWidth);
  const minHeight = normalizeNonNegativeNumber(options.minHeight, NODE_CARD_DEFAULTS.minHeight);

  const titleFont = normalizeFont(options.titleFont, NODE_CARD_DEFAULTS.titleFont);
  const titleLineHeight = normalizePositiveNumber(
    options.titleLineHeight,
    NODE_CARD_DEFAULTS.titleLineHeight,
  );
  const subtitleFont = normalizeFont(options.subtitleFont, NODE_CARD_DEFAULTS.subtitleFont);
  const subtitleLineHeight = normalizePositiveNumber(
    options.subtitleLineHeight,
    NODE_CARD_DEFAULTS.subtitleLineHeight,
  );
  const subtitleGap = normalizeNonNegativeNumber(
    options.subtitleGap,
    NODE_CARD_DEFAULTS.subtitleGap,
  );

  const innerMaxWidth = Math.max(1, maxWidth - paddingX * 2);

  const titleBlock = measureTextBlock(node.label, {
    font: titleFont,
    lineHeight: titleLineHeight,
    maxWidth: innerMaxWidth,
    whiteSpace: options.whiteSpace,
    wordBreak: options.wordBreak,
    letterSpacing: options.letterSpacing,
  });

  const hasSubtitleInput = node.subtitle !== undefined && node.subtitle.trim().length > 0;
  const subtitleBlock = hasSubtitleInput
    ? measureTextBlock(node.subtitle ?? '', {
        font: subtitleFont,
        lineHeight: subtitleLineHeight,
        maxWidth: innerMaxWidth,
        whiteSpace: options.whiteSpace,
        wordBreak: options.wordBreak,
        letterSpacing: options.letterSpacing,
      })
    : undefined;

  const hasSubtitleLines = subtitleBlock !== undefined && subtitleBlock.lineCount > 0;
  const rawContentWidth = Math.max(
    titleBlock.width,
    hasSubtitleLines ? subtitleBlock.width : 0,
  );
  const snappedContentWidth =
    rawContentWidth <= innerMaxWidth + 0.05
      ? Math.min(rawContentWidth, innerMaxWidth)
      : rawContentWidth;

  const width = ceilPx(Math.max(minWidth, snappedContentWidth + paddingX * 2));

  const titleHeight = titleBlock.height;
  const subtitleHeight = hasSubtitleLines ? subtitleBlock.height : 0;
  const effectiveGap = titleBlock.lineCount > 0 && hasSubtitleLines ? subtitleGap : 0;
  const visualHeaderHeight = getExplicitVisualHeight(node.visual);
  const height = roundPx(
    Math.max(minHeight, visualHeaderHeight + titleHeight + effectiveGap + subtitleHeight + paddingY * 2),
  );

  return {
    lines: titleBlock.lines,
    width,
    height,
    lineHeight: titleLineHeight,
    lineCount: titleBlock.lineCount,
    font: titleFont,
    ...(hasSubtitleLines
      ? {
          subtitleLines: subtitleBlock.lines,
          subtitleLineHeight,
          subtitleFont,
        }
      : {}),
  };
}

/**
 * Batch-measures every node in a `SceneSnapshot.nodes` map.
 */
export function measureSceneNodes(
  nodes: Record<string, SceneNode>,
  options?: MeasureNodeCardOptions,
): Record<string, MeasuredText> {
  const measured: Record<string, MeasuredText> = {};
  for (const [id, node] of Object.entries(nodes)) {
    measured[id] = measureNodeCard(node, options);
  }
  return measured;
}

/**
 * Measures an espresso (`#38240D`) edge pill label using JetBrains Mono 10.5px and 10px side padding.
 */
export function measureEdgePill(label: string): EdgePillMeasurement {
  const cached = edgePillCache.get(label);
  if (cached !== undefined) {
    return { ...cached };
  }

  const block = measureTextBlock(label, {
    font: EDGE_PILL_DEFAULTS.font,
    lineHeight: EDGE_PILL_DEFAULTS.height,
    maxWidth: Number.POSITIVE_INFINITY,
    whiteSpace: 'normal',
  });

  const textWidth = roundPx(block.width);
  const measurement: EdgePillMeasurement = {
    width: roundPx(textWidth + EDGE_PILL_DEFAULTS.paddingX * 2),
    height: EDGE_PILL_DEFAULTS.height,
    textWidth,
  };

  setBoundedCache(edgePillCache, label, measurement);
  return { ...measurement };
}

/**
 * Flows text around variable-width obstacles line-by-line using `@chenglou/pretext`'s
 * `layoutNextLine` cursor stepping (or deterministic fallback cursor stepping in headless Node).
 */
export function layoutTextWithObstacles(
  text: string,
  options: ObstacleLayoutOptions,
): MeasuredLine[] {
  if (text.length === 0) {
    return [];
  }

  const font = normalizeFont(options.font, NODE_CARD_DEFAULTS.titleFont);
  const lineHeight = normalizePositiveNumber(
    options.lineHeight,
    NODE_CARD_DEFAULTS.titleLineHeight,
  );
  const whiteSpace = resolveWhiteSpace(text, options.whiteSpace);
  const wordBreak: WordBreakMode = options.wordBreak ?? 'normal';
  const letterSpacing = normalizeLetterSpacing(options.letterSpacing);
  const prepareOptions: PrepareOptions = { whiteSpace, wordBreak, letterSpacing };

  const prepared = tryPrepareWithPretext(text, font, prepareOptions);
  if (prepared !== null) {
    try {
      return stepLinesWithObstacles(lineHeight, options.getLineWidth, (maxWidth, cursor) => {
        const line = layoutNextLine(prepared, maxWidth, cursor);
        return line === null ? null : toMeasuredLine(line);
      });
    } catch {
      // Fall through to deterministic obstacle stepper if Pretext throws unexpectedly.
    }
  }

  const fallbackPrepared = getOrPrepareFallback(text, font, prepareOptions);
  return stepLinesWithObstacles(lineHeight, options.getLineWidth, (maxWidth, cursor) =>
    fallbackStepNextLine(fallbackPrepared, maxWidth, cursor),
  );
}
