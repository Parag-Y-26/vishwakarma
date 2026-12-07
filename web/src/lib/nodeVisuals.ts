import type { NodeVisual, SceneNode } from '@/types/scene';

export interface BuiltinSticker {
  id: string;
  label: string;
  viewBox: string;
  /** Pure-SVG inner markup (no outer <svg>, no scripts/foreignObject). */
  markup: string;
  keywords: string[];
}

export const BUILTIN_STICKERS: Record<string, BuiltinSticker> = {
  'bauxite-ore': {
    id: 'bauxite-ore',
    label: 'Bauxite Ore',
    viewBox: '0 0 80 48',
    keywords: ['bauxite', 'ore', 'mining', 'gibbsite', 'boehmite', 'mineral', 'rock'],
    markup:
      '<path d="M12 38 L22 14 L42 10 L58 18 L68 38 Z" fill="#B45309" stroke="#38240D" stroke-width="1.8" stroke-linejoin="round"/>'
      + '<path d="M22 14 L34 26 L42 10" fill="#D97706" opacity="0.7"/>'
      + '<path d="M42 10 L52 30 L68 38 L58 18 Z" fill="#92400E" opacity="0.65"/>'
      + '<circle cx="30" cy="28" r="2.8" fill="#FDFBD4"/><circle cx="46" cy="23" r="2.2" fill="#FDE68A"/><circle cx="39" cy="33" r="2" fill="#FDFBD4"/>',
  },
  crusher: {
    id: 'crusher',
    label: 'Crushing & Grinding',
    viewBox: '0 0 80 48',
    keywords: ['crush', 'grind', 'mill', 'pulveriz', 'shred', 'gear'],
    markup:
      '<circle cx="28" cy="25" r="12" fill="#FDFBD4" stroke="#713600" stroke-width="2.2"/>'
      + '<circle cx="28" cy="25" r="4.5" fill="#C05800"/>'
      + '<circle cx="52" cy="25" r="10" fill="#FEF3C7" stroke="#38240D" stroke-width="2.2"/>'
      + '<circle cx="52" cy="25" r="3.5" fill="#713600"/>'
      + '<path d="M28 10 V14 M28 36 V40 M13 25 H17 M39 25 H43 M52 12 V16 M52 34 V38 M61 25 H65" stroke="#38240D" stroke-width="2.2" stroke-linecap="round"/>',
  },
  digester: {
    id: 'digester',
    label: 'Bayer Digester',
    viewBox: '0 0 80 48',
    keywords: ['digest', 'bayer', 'autoclave', 'naoh', 'caustic', 'reactor', 'leach'],
    markup:
      '<rect x="22" y="10" width="36" height="28" rx="9" fill="#FEF3C7" stroke="#38240D" stroke-width="2"/>'
      + '<path d="M24 25 Q32 21 40 25 T56 25 V31 C56 35 53 36 49 36 H31 C27 36 24 35 24 31 Z" fill="#F59E0B" opacity="0.55"/>'
      + '<circle cx="33" cy="28" r="2" fill="#FDFBD4"/><circle cx="44" cy="31" r="2.2" fill="#FDFBD4"/><circle cx="48" cy="22" r="1.8" fill="#C05800"/>'
      + '<path d="M30 42 Q33 39 36 42 T42 42 T48 42" fill="none" stroke="#C05800" stroke-width="1.8" stroke-linecap="round"/>',
  },
  clarifier: {
    id: 'clarifier',
    label: 'Clarifier & Red Mud',
    viewBox: '0 0 80 48',
    keywords: ['clarif', 'settling', 'red mud', 'filter', 'sediment', 'residue', 'slurry'],
    markup:
      '<path d="M16 14 H64 L48 36 H32 Z" fill="#FDFBD4" stroke="#38240D" stroke-width="2" stroke-linejoin="round"/>'
      + '<path d="M25 26 H55 L48 36 H32 Z" fill="#C05800" opacity="0.75"/>'
      + '<line x1="40" y1="8" x2="40" y2="28" stroke="#713600" stroke-width="2"/>'
      + '<line x1="31" y1="28" x2="49" y2="28" stroke="#713600" stroke-width="2" stroke-linecap="round"/>',
  },
  precipitator: {
    id: 'precipitator',
    label: 'Precipitation',
    viewBox: '0 0 80 48',
    keywords: ['precipit', 'crystal', 'hydrate', 'seed', 'al(oh)'],
    markup:
      '<rect x="24" y="8" width="32" height="32" rx="6" fill="#EFF6FF" stroke="#38240D" stroke-width="2"/>'
      + '<polygon points="40,14 45,20 40,26 35,20" fill="#FFFFFF" stroke="#2563EB" stroke-width="1.5"/>'
      + '<polygon points="33,27 37,32 33,37 29,32" fill="#FFFFFF" stroke="#2563EB" stroke-width="1.4"/>'
      + '<polygon points="47,26 51,31 47,36 43,31" fill="#FFFFFF" stroke="#2563EB" stroke-width="1.4"/>',
  },
  'rotary-kiln': {
    id: 'rotary-kiln',
    label: 'Calcination Kiln',
    viewBox: '0 0 80 48',
    keywords: ['calcin', 'kiln', 'furnace', 'roast', 'alumina', 'al2o3', 'thermal'],
    markup:
      '<g transform="rotate(-8 40 24)">'
      + '<rect x="14" y="16" width="44" height="16" rx="4" fill="#FEF3C7" stroke="#38240D" stroke-width="2"/>'
      + '<line x1="26" y1="16" x2="26" y2="32" stroke="#713600" stroke-width="1.5"/>'
      + '<line x1="46" y1="16" x2="46" y2="32" stroke="#713600" stroke-width="1.5"/>'
      + '</g>'
      + '<path d="M58 24 C63 18 70 21 67 27 C64 31 60 28 58 24 Z" fill="#EA580C"/>'
      + '<path d="M60 24 C63 21 66 22 65 25 C63 27 61 26 60 24 Z" fill="#FDE047"/>',
  },
  'electrolysis-cell': {
    id: 'electrolysis-cell',
    label: 'Hall-Héroult Electrolysis Cell',
    viewBox: '0 0 80 48',
    keywords: ['hall', 'héroult', 'heroult', 'electrolys', 'cryolite', 'anode', 'cathode', 'smelt', 'potline'],
    markup:
      '<rect x="12" y="16" width="56" height="24" rx="4" fill="#38240D"/>'
      + '<rect x="16" y="19" width="48" height="13" rx="2" fill="#F59E0B" opacity="0.85"/>'
      + '<rect x="16" y="32" width="48" height="5" rx="1.5" fill="#E5E7EB"/>'
      + '<rect x="24" y="7" width="9" height="18" rx="1.5" fill="#57534E" stroke="#FDFBD4" stroke-width="1"/>'
      + '<rect x="47" y="7" width="9" height="18" rx="1.5" fill="#57534E" stroke="#FDFBD4" stroke-width="1"/>'
      + '<path d="M39 10 L35 17 H40 L37 24" fill="none" stroke="#FEF08A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  ingot: {
    id: 'ingot',
    label: 'Aluminium Ingot',
    viewBox: '0 0 80 48',
    keywords: ['ingot', 'cast', 'molten', 'alloy', 'pure al', 'primary aluminium', 'metal', 'refin'],
    markup:
      '<polygon points="14,34 22,22 58,22 66,34" fill="#D1D5DB" stroke="#38240D" stroke-width="1.8" stroke-linejoin="round"/>'
      + '<polygon points="22,22 28,14 52,14 58,22" fill="#F3F4F6" stroke="#38240D" stroke-width="1.6" stroke-linejoin="round"/>'
      + '<line x1="28" y1="18" x2="48" y2="18" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>',
  },
  recycle: {
    id: 'recycle',
    label: 'Recovery & Recycling',
    viewBox: '0 0 80 48',
    keywords: ['recycl', 'recover', 'reuse', 'emission', 'co2', 'off-gas', 'scrub'],
    markup:
      '<path d="M40 10 A14 14 0 1 1 26 24" fill="none" stroke="#15803D" stroke-width="2.6" stroke-linecap="round"/>'
      + '<polygon points="39,6 46,11 39,15" fill="#15803D"/>'
      + '<path d="M40 38 A14 14 0 0 1 28 17" fill="none" stroke="#713600" stroke-width="2" stroke-dasharray="3 3"/>',
  },
  sun: {
    id: 'sun',
    label: 'Light / Solar',
    viewBox: '0 0 80 48',
    keywords: ['light', 'sun', 'photon', 'solar', 'irradiance'],
    markup:
      '<circle cx="40" cy="24" r="9" fill="#F59E0B" stroke="#713600" stroke-width="1.8"/>'
      + '<path d="M40 7 V12 M40 36 V41 M23 24 H28 M52 24 H57 M28 12 L31.5 15.5 M48.5 32.5 L52 36 M52 12 L48.5 15.5 M31.5 32.5 L28 36" stroke="#C05800" stroke-width="2.2" stroke-linecap="round"/>',
  },
  leaf: {
    id: 'leaf',
    label: 'Chloroplast / Bio',
    viewBox: '0 0 80 48',
    keywords: ['leaf', 'photosynth', 'chloroplast', 'calvin', 'glucose', 'plant', 'bio'],
    markup:
      '<path d="M20 36 C20 18 36 10 58 12 C56 30 42 40 20 36 Z" fill="#16A34A" fill-opacity="0.85" stroke="#38240D" stroke-width="1.8"/>'
      + '<path d="M20 36 Q38 24 54 15" fill="none" stroke="#FDFBD4" stroke-width="1.8" stroke-linecap="round"/>',
  },
  beaker: {
    id: 'beaker',
    label: 'Chemistry / Reaction',
    viewBox: '0 0 80 48',
    keywords: ['chem', 'acid', 'solution', 'atp', 'nadph', 'enzyme', 'catalyst'],
    markup:
      '<path d="M32 9 H48 M35 9 V19 L23 36 C21 38 23 40 26 40 H54 C57 40 59 38 57 36 L45 19 V9" fill="#FEF3C7" stroke="#38240D" stroke-width="2" stroke-linejoin="round"/>'
      + '<path d="M27 31 H53 L56 36 C57 38 55 39 53 39 H27 C25 39 23 38 24 36 Z" fill="#C05800" opacity="0.65"/>',
  },
  bolt: {
    id: 'bolt',
    label: 'Energy / Power',
    viewBox: '0 0 80 48',
    keywords: ['power', 'energy', 'electric', 'voltage', 'current', 'battery', 'grid'],
    markup:
      '<polygon points="44,8 26,26 39,26 35,40 54,22 41,22" fill="#F59E0B" stroke="#38240D" stroke-width="1.8" stroke-linejoin="round"/>',
  },
  server: {
    id: 'server',
    label: 'Service / Compute',
    viewBox: '0 0 80 48',
    keywords: ['server', 'api', 'gateway', 'service', 'worker', 'backend', 'compute', 'node'],
    markup:
      '<rect x="20" y="10" width="40" height="12" rx="3" fill="#FDFBD4" stroke="#38240D" stroke-width="1.8"/>'
      + '<rect x="20" y="26" width="40" height="12" rx="3" fill="#FDFBD4" stroke="#38240D" stroke-width="1.8"/>'
      + '<circle cx="27" cy="16" r="2" fill="#16A34A"/><circle cx="27" cy="32" r="2" fill="#C05800"/>'
      + '<line x1="34" y1="16" x2="53" y2="16" stroke="#713600" stroke-width="2" stroke-linecap="round"/>'
      + '<line x1="34" y1="32" x2="53" y2="32" stroke="#713600" stroke-width="2" stroke-linecap="round"/>',
  },
  database: {
    id: 'database',
    label: 'Database / Storage',
    viewBox: '0 0 80 48',
    keywords: ['db', 'database', 'sql', 'redis', 'cache', 'storage', 'store', 'bucket'],
    markup:
      '<ellipse cx="40" cy="13" rx="18" ry="5.5" fill="#FEF3C7" stroke="#38240D" stroke-width="1.8"/>'
      + '<path d="M22 13 V34 C22 37 30 39.5 40 39.5 C50 39.5 58 37 58 34 V13" fill="#FDFBD4" stroke="#38240D" stroke-width="1.8"/>'
      + '<path d="M22 23.5 C22 26.5 30 29 40 29 C50 29 58 26.5 58 23.5" fill="none" stroke="#713600" stroke-width="1.5"/>',
  },
};

const ALLOWED_SVG_TAGS = new Set([
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'text',
  'tspan',
  'title',
]);

const UNSAFE_ATTR_OR_URI_PATTERN =
  /(?:[\s/]|^)on[a-z]+\s*=|(?:xlink:)?href\s*=|\bsrc\s*=|javascript:|vbscript:|data:|expression\s*\(|@import|\burl\s*\(\s*["']?\s*(?:https?:|\/\/|data:|javascript:)/i;

/**
 * Strictly validates a custom SVG fragment using an explicit safe-tag allowlist
 * and rejecting event handlers (including slash-delimited `<rect/onload=...>`),
 * external links/URIs, `<style>`, `<animate>`, `<use>`, `<image>`, and `<foreignObject>`.
 */
export function sanitizeInlineSvg(rawSvg: string): string | null {
  const trimmed = rawSvg.trim();
  if (!trimmed || trimmed.length > 8000) {
    return null;
  }
  if (UNSAFE_ATTR_OR_URI_PATTERN.test(trimmed)) {
    return null;
  }
  const stripped = trimmed
    .replace(/^<svg\b[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '')
    .trim();
  if (!stripped || UNSAFE_ATTR_OR_URI_PATTERN.test(stripped)) {
    return null;
  }

  const tagMatches = stripped.matchAll(/<\/?\s*([a-zA-Z][a-zA-Z0-9:-]*)/g);
  let sawTag = false;
  for (const match of tagMatches) {
    sawTag = true;
    const tagName = match[1].toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tagName)) {
      return null;
    }
  }
  return sawTag ? stripped : null;
}

const PRIVATE_IPV4_PATTERN =
  /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

/**
 * Ensures internet image URLs are safe public HTTPS URLs (blocking non-HTTPS,
 * credentials in URL, loopback, RFC-1918 private IPs, link-local metadata 169.254.169.254,
 * IPv6 literals, and `.local`/`.internal` hostnames).
 */
export function isSafeImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '::1' ||
      host.includes(':') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      PRIVATE_IPV4_PATTERN.test(host) ||
      /^\d+$/.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Infers a matching built-in pure-SVG sticker from a node's label, subtitle, and kind
 * so diagrams automatically look rich even when the model omits `node.visual`.
 */
export function inferStickerFromNode(node: Pick<SceneNode, 'label' | 'subtitle' | 'kind'>): BuiltinSticker | null {
  const haystack = `${node.label} ${node.subtitle ?? ''} ${node.kind}`.toLowerCase();
  for (const sticker of Object.values(BUILTIN_STICKERS)) {
    if (sticker.keywords.some((kw) => haystack.includes(kw))) {
      return sticker;
    }
  }
  return null;
}

/**
 * Returns the extra vertical banner height reserved inside `measureNodeCard`
 * when `node.visual` is explicitly attached.
 */
export function getExplicitVisualHeight(visual: NodeVisual | undefined): number {
  if (!visual) return 0;
  if (visual.type === 'image' || visual.type === 'loading') return 84;
  if (visual.type === 'sticker' || visual.type === 'svg') return 52;
  return 0;
}
