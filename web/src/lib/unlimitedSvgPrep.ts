import DOMPurify from 'dompurify';
import {
  INTERACTIVE_SVG_LAYER_TAGS,
  MAX_MANIFEST_LAYERS,
  allocateSvgLayerId,
  buildLayerManifest,
  extractProgressiveSvg,
  type SvgLayerManifest,
  type SvgLayerSummary,
} from './unlimitedSvgCore';

export {
  buildLayerManifest,
  extractProgressiveSvg,
  MAX_MANIFEST_LAYERS,
  type SvgLayerManifest,
  type SvgLayerSummary,
};

export interface InteractiveSvgResult {
  html: string;
  layerIds: string[];
  layerManifest: SvgLayerManifest;
}

const SVG_SANITIZE_CONFIG = {
  USE_PROFILES: { svg: true, svgFilters: true },
  ADD_ATTR: ['data-svg-id', 'viewBox', 'preserveAspectRatio'],
};

/**
 * Browser-side preprocessor matching the official baidu/Unlimited-SVG contract:
 * 1. Composite transparent pixels onto white (#FFFFFF) so alpha never turns black.
 * 2. Resize long edge to 2048px preserving aspect ratio (no tiling).
 * 3. Center on a 2048x2048 gray (#7F7F7F) canvas.
 * 4. Encode as high-quality WebP (falling back to JPEG) to keep tunnel payloads small.
 */
export async function prepareImageForUnlimitedSvg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width <= 0 || bitmap.height <= 0) {
      throw new Error('Uploaded image has empty dimensions');
    }

    const size = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    // Official gray background rgb(127, 127, 127)
    ctx.fillStyle = 'rgb(127, 127, 127)';
    ctx.fillRect(0, 0, size, size);

    const scale = Math.min(size / bitmap.width, size / bitmap.height);
    const drawW = Math.round(bitmap.width * scale);
    const drawH = Math.round(bitmap.height * scale);
    const dx = Math.round((size - drawW) / 2);
    const dy = Math.round((size - drawH) / 2);

    // Composite transparent regions onto white before drawing the image
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(dx, dy, drawW, drawH);
    ctx.drawImage(bitmap, dx, dy, drawW, drawH);

    const webp = canvas.toDataURL('image/webp', 0.92);
    if (webp.startsWith('data:image/webp')) {
      return webp;
    }
    return canvas.toDataURL('image/jpeg', 0.92);
  } finally {
    bitmap.close();
  }
}

function parseSanitizedSvgElement(sanitizedMarkup: string): SVGSVGElement | null {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(sanitizedMarkup, 'image/svg+xml');
  const hasXmlError = Boolean(xmlDoc.querySelector('parsererror'));
  const xmlSvg = !hasXmlError ? xmlDoc.querySelector('svg') : null;
  if (xmlSvg) {
    return xmlSvg as unknown as SVGSVGElement;
  }

  // Fallback for HTML-serialized output returned by DOMPurify
  const htmlDoc = parser.parseFromString(sanitizedMarkup, 'text/html');
  const htmlSvg = htmlDoc.querySelector('svg');
  return htmlSvg ? (htmlSvg as unknown as SVGSVGElement) : null;
}

/**
 * Sanitizes streamed SVG markup with DOMPurify, tags top-level `<g>` and standalone
 * vector shapes with `data-svg-id`, and builds a compact `layerManifest` (max 60 layers)
 * so primary chat LLMs never receive raw 15,000-token SVG strings.
 */
export function makeSvgInteractive(svgMarkup: string): InteractiveSvgResult {
  const emptyManifest = buildLayerManifest(svgMarkup);
  if (
    typeof window === 'undefined' ||
    typeof DOMParser === 'undefined' ||
    !DOMPurify.isSupported ||
    !svgMarkup.toLowerCase().includes('<svg')
  ) {
    return { html: '', layerIds: [], layerManifest: emptyManifest };
  }

  const sanitized = DOMPurify.sanitize(svgMarkup, SVG_SANITIZE_CONFIG);
  if (!sanitized || !sanitized.toLowerCase().includes('<svg')) {
    return {
      html: '',
      layerIds: [],
      layerManifest: { viewBox: null, layers: [] },
    };
  }

  const svgEl = parseSanitizedSvgElement(sanitized);
  if (!svgEl) {
    return {
      html: '',
      layerIds: [],
      layerManifest: { viewBox: null, layers: [] },
    };
  }

  svgEl.setAttribute('id', 'vishwakarma-canvas-svg');
  svgEl.setAttribute('class', 'w-full h-full max-h-[540px]');
  if (!svgEl.getAttribute('preserveAspectRatio')) {
    svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }

  const layerIds: string[] = [];
  const manifestLayers: SvgLayerSummary[] = [];
  const usedIds = new Set<string>();
  let sequentialIndex = 0;

  for (const child of Array.from(svgEl.children)) {
    const tag = child.tagName.toLowerCase();
    if (!INTERACTIVE_SVG_LAYER_TAGS.has(tag)) continue;

    sequentialIndex += 1;
    const rawId = child.getAttribute('id') ?? child.getAttribute('data-svg-id');
    const id = allocateSvgLayerId(rawId, sequentialIndex, usedIds);
    child.setAttribute('data-svg-id', id);

    const existingStyle = child.getAttribute('style')?.trim();
    const nextStyle = existingStyle
      ? existingStyle.endsWith(';')
        ? `${existingStyle} cursor: pointer;`
        : `${existingStyle}; cursor: pointer;`
      : 'cursor: pointer;';
    child.setAttribute('style', nextStyle);

    layerIds.push(id);
    if (manifestLayers.length < MAX_MANIFEST_LAYERS) {
      manifestLayers.push({ id, tag });
    }
  }

  return {
    html: svgEl.outerHTML,
    layerIds,
    layerManifest: {
      viewBox: svgEl.getAttribute('viewBox') ?? null,
      layers: manifestLayers,
    },
  };
}
