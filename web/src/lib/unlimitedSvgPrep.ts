/**
 * Browser-side preprocessor matching the official baidu/Unlimited-SVG contract:
 * 1. Composite transparent pixels onto white (#FFFFFF) so alpha never turns black.
 * 2. Resize long edge to 2048px preserving aspect ratio (no tiling).
 * 3. Center on a 2048x2048 gray (#7F7F7F) canvas.
 */
export async function prepareImageForUnlimitedSvg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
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
  bitmap.close();

  return canvas.toDataURL('image/png');
}

/**
 * Post-processes streamed SVG from baidu/Unlimited-SVG so top-level vector groups
 * and paths become clickable, hoverable Vishwakarma canvas entities.
 */
export function makeSvgInteractive(svgMarkup: string): {
  html: string;
  layerIds: string[];
} {
  if (typeof window === 'undefined' || !svgMarkup.includes('<svg')) {
    return { html: svgMarkup, layerIds: [] };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) return { html: svgMarkup, layerIds: [] };

  svgEl.setAttribute('id', 'vishwakarma-canvas-svg');
  svgEl.setAttribute('class', 'w-full h-full max-h-[540px]');

  const layerIds: string[] = [];
  const targets = svgEl.querySelectorAll('g, path, rect, circle, ellipse, polygon');
  targets.forEach((el, idx) => {
    // Tag top-level semantic groups or standalone primitives
    if (el.parentElement === (svgEl as unknown as HTMLElement)) {
      const id = el.getAttribute('id') || `svg-layer-${idx + 1}`;
      el.setAttribute('data-svg-id', id);
      el.setAttribute('style', `${el.getAttribute('style') ?? ''}; cursor: pointer;`);
      layerIds.push(id);
    }
  });

  return { html: svgEl.outerHTML, layerIds };
}
