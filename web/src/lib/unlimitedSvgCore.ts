export const MAX_MANIFEST_LAYERS = 60;

export const INTERACTIVE_SVG_LAYER_TAGS = new Set([
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'polygon',
  'polyline',
  'line',
]);

export interface SvgLayerSummary {
  id: string;
  tag: string;
}

export interface SvgLayerManifest {
  viewBox: string | null;
  layers: SvgLayerSummary[];
}

export function allocateSvgLayerId(
  rawId: string | null | undefined,
  sequentialIndex: number,
  usedIds: Set<string>,
): string {
  const trimmed = rawId?.trim();
  const base = trimmed && trimmed.length > 0 ? trimmed : `svg-layer-${sequentialIndex}`;
  let candidate = base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function findTagClose(source: string, openIndex: number): number {
  let quote: '"' | "'" | null = null;
  for (let i = openIndex + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function popTagStack(stack: string[], tagName: string): void {
  const target = tagName.toLowerCase();
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i]?.toLowerCase() === target) {
      stack.splice(i);
      return;
    }
  }
}

function extractTagAttribute(attrsChunk: string, attrName: string): string | null {
  const pattern = new RegExp(
    `(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'i',
  );
  const match = pattern.exec(attrsChunk);
  if (!match) return null;
  const value = (match[1] ?? match[2] ?? '').trim();
  return value.length > 0 ? value : null;
}

function skipNonElementMarkup(source: string, tagStart: number): number | null {
  if (source.startsWith('<!--', tagStart)) {
    const end = source.indexOf('-->', tagStart + 4);
    return end === -1 ? -1 : end + 3;
  }
  if (source.startsWith('<?', tagStart)) {
    const end = source.indexOf('?>', tagStart + 2);
    return end === -1 ? -1 : end + 2;
  }
  if (source.startsWith('<![CDATA[', tagStart)) {
    const end = source.indexOf(']]>', tagStart + 9);
    return end === -1 ? -1 : end + 3;
  }
  return null;
}

/**
 * Extracts valid progressive `<svg>...</svg>` markup from a streaming LLM response.
 * Slices from `<svg`, truncates any incomplete trailing tag at the last completed `>`,
 * and closes any still-open container tags (including `</svg>`) so partial streams render cleanly.
 */
export function extractProgressiveSvg(raw: string, _complete = false): string {
  const start = raw.search(/<svg(?:\s|>|$)/i);
  if (start === -1) return '';

  const body = raw.slice(start);
  const firstClose = findTagClose(body, 0);
  if (firstClose === -1) return '';

  const endMatch = /<\/svg\s*>/i.exec(body);
  if (endMatch && endMatch.index !== undefined) {
    return body.slice(0, endMatch.index + endMatch[0].length);
  }

  const openStack: string[] = [];
  let validCutoff = 0;
  let cursor = 0;

  while (cursor < body.length) {
    const tagStart = body.indexOf('<', cursor);
    if (tagStart === -1) break;

    const skipped = skipNonElementMarkup(body, tagStart);
    if (skipped !== null) {
      if (skipped === -1) break;
      validCutoff = skipped;
      cursor = skipped;
      continue;
    }

    const tagClose = findTagClose(body, tagStart);
    if (tagClose === -1) {
      break;
    }

    const inner = body.slice(tagStart + 1, tagClose).trim();
    validCutoff = tagClose + 1;
    cursor = validCutoff;

    if (!inner || inner.startsWith('!')) {
      continue;
    }

    if (inner.startsWith('/')) {
      const closeNameMatch = /^\/\s*([A-Za-z][A-Za-z0-9:_-]*)/.exec(inner);
      if (closeNameMatch?.[1]) {
        popTagStack(openStack, closeNameMatch[1]);
      }
      continue;
    }

    const openNameMatch = /^([A-Za-z][A-Za-z0-9:_-]*)/.exec(inner);
    if (!openNameMatch?.[1]) continue;

    const isSelfClosing = inner.endsWith('/');
    if (!isSelfClosing) {
      openStack.push(openNameMatch[1]);
    }
  }

  if (validCutoff === 0) {
    return '';
  }

  const prefix = body.slice(0, validCutoff);
  if (openStack.length === 0) {
    return `${prefix}</svg>`;
  }

  const closers = [...openStack]
    .reverse()
    .map((tag) => `</${tag}>`)
    .join('');
  const hasClosingSvg = openStack.some((tag) => tag.toLowerCase() === 'svg');
  return hasClosingSvg ? `${prefix}${closers}` : `${prefix}${closers}</svg>`;
}

/**
 * Builds a compact JSON summary (`{ viewBox, layers: [{ id, tag }] }`, max 60 layers)
 * directly from SVG markup without needing a DOM so Cordis plugins and frontend stay in sync.
 */
export function buildLayerManifest(svgMarkup: string): SvgLayerManifest {
  const normalized = extractProgressiveSvg(svgMarkup, true);
  if (!normalized) {
    return { viewBox: null, layers: [] };
  }

  const firstClose = findTagClose(normalized, 0);
  if (firstClose === -1) {
    return { viewBox: null, layers: [] };
  }

  const svgOpening = normalized.slice(1, firstClose);
  const viewBox = extractTagAttribute(svgOpening, 'viewBox');
  if (svgOpening.trim().endsWith('/')) {
    return { viewBox, layers: [] };
  }

  const layers: SvgLayerSummary[] = [];
  const usedIds = new Set<string>();
  let sequentialIndex = 0;
  let depth = 1;
  let cursor = firstClose + 1;

  while (cursor < normalized.length && depth > 0) {
    const tagStart = normalized.indexOf('<', cursor);
    if (tagStart === -1) break;

    const skipped = skipNonElementMarkup(normalized, tagStart);
    if (skipped !== null) {
      if (skipped === -1) break;
      cursor = skipped;
      continue;
    }

    const tagClose = findTagClose(normalized, tagStart);
    if (tagClose === -1) break;

    const inner = normalized.slice(tagStart + 1, tagClose).trim();
    cursor = tagClose + 1;

    if (!inner || inner.startsWith('!')) continue;

    if (inner.startsWith('/')) {
      depth = Math.max(0, depth - 1);
      continue;
    }

    const openNameMatch = /^([A-Za-z][A-Za-z0-9:_-]*)/.exec(inner);
    if (!openNameMatch?.[1]) continue;

    const tagName = openNameMatch[1].toLowerCase();
    const isSelfClosing = inner.endsWith('/');

    if (depth === 1 && INTERACTIVE_SVG_LAYER_TAGS.has(tagName)) {
      sequentialIndex += 1;
      const rawId =
        extractTagAttribute(inner, 'id') ??
        extractTagAttribute(inner, 'data-svg-id');
      const id = allocateSvgLayerId(rawId, sequentialIndex, usedIds);
      if (layers.length < MAX_MANIFEST_LAYERS) {
        layers.push({ id, tag: tagName });
      }
    }

    if (!isSelfClosing) {
      depth += 1;
    }
  }

  return { viewBox, layers };
}
