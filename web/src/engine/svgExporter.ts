/**
 * Standalone Pure-SVG Exporter for Project Vishwakarma (Phase 4)
 * Serializes `#vishwakarma-canvas-svg` with embedded Chocolate Truffle CSS tokens,
 * clean typography fallbacks, and zero transient UI selection artifacts.
 */

export interface SvgExportOptions {
  /** Override exported filename (without .svg suffix). */
  surfaceName?: string;
  /** Embed Chocolate Truffle theme CSS custom properties inside <defs><style>. */
  embedThemeStyles?: boolean;
  /** Optional explicit background fill color (defaults to #FDFBD4 cream). */
  backgroundFill?: string;
}

const EMBEDDED_THEME_CSS = `
  :root, svg {
    --cream: #FDFBD4;
    --espresso: #38240D;
    --cocoa: #713600;
    --amber: #C05800;
    --backdrop: #F4EFE4;
    --surface-card: #FFFFFF;
    --tonal: rgba(113, 54, 0, 0.08);
    --amber-soft: rgba(192, 88, 0, 0.12);
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  text {
    text-rendering: geometricPrecision;
  }
  .font-mono, [data-mono="true"] {
    font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  }
`.trim();

/**
 * Serializes an SVG element into a self-contained, portable `.svg` XML string.
 */
export function serializeStandaloneSvg(
  svgEl: SVGSVGElement,
  options: SvgExportOptions = {},
): string {
  const { embedThemeStyles = true, backgroundFill } = options;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;

  // Strip transient interactive selection/hover attributes before export
  clone.querySelectorAll('[data-svg-selected]').forEach((el) => {
    el.removeAttribute('data-svg-selected');
  });
  clone.querySelectorAll('[data-transient-ui="true"]').forEach((el) => {
    el.remove();
  });

  // Guarantee valid standalone SVG namespaces
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

  // Ensure explicit viewBox if missing
  if (!clone.getAttribute('viewBox')) {
    const rect = svgEl.getBoundingClientRect?.();
    const w = Math.max(1, Math.round(rect?.width || 1200));
    const h = Math.max(1, Math.round(rect?.height || 800));
    clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }

  if (backgroundFill) {
    clone.setAttribute('style', `background: ${backgroundFill};`);
  }

  // Embed Chocolate Truffle theme CSS inside <style> so exported SVGs render identically offline
  if (embedThemeStyles && typeof document !== 'undefined') {
    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    styleEl.setAttribute('data-vishwakarma-theme', 'chocolate-truffle');
    styleEl.textContent = EMBEDDED_THEME_CSS;
    clone.insertBefore(styleEl, clone.firstChild);
  }

  const serializer = new XMLSerializer();
  const serialized = serializer.serializeToString(clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`;
}

/**
 * Triggers a browser download of the standalone `.svg` file.
 */
export function downloadStandaloneSvg(
  svgEl: SVGSVGElement,
  options: SvgExportOptions = {},
): string {
  const xml = serializeStandaloneSvg(svgEl, options);
  const surface = (options.surfaceName ?? 'canvas')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');
  const filename = `vishwakarma-${surface}.svg`;

  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}
