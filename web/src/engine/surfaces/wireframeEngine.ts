import type { SceneSnapshot } from '@/types/scene';
import {
  asArray,
  asRecord,
  asString,
  buildRoughLinePaths,
  buildRoughRectPaths,
  orderedNodes,
  type RoughSvgPath,
} from './shared';

export type WireframeLayoutVariant = 'split' | 'stacked' | 'grid';
export type WireframeViewport = 'desktop' | 'mobile';

export interface WireframeBlock {
  id: string;
  label: string;
  role: string;
  x: number;
  y: number;
  width: number;
  height: number;
  strokePaths: RoughSvgPath[];
  linkedNodeId?: string;
}

export interface WireframeSceneResult {
  title: string;
  viewport: WireframeViewport;
  layoutVariant: WireframeLayoutVariant;
  frameWidth: number;
  frameHeight: number;
  framePaths: RoughSvgPath[];
  dividerPaths: RoughSvgPath[];
  blocks: WireframeBlock[];
}

function inferRole(kind: string, id: string, index: number): string {
  const lower = `${kind} ${id}`.toLowerCase();
  if (lower.includes('nav') || lower.includes('header')) return 'header';
  if (lower.includes('side') || lower.includes('menu')) return 'sidebar';
  if (lower.includes('footer') || lower.includes('cta')) return 'footer';
  if (index === 0) return 'header';
  if (index === 1) return 'sidebar';
  return 'content';
}

/**
 * Generates deterministic `roughjs` sketchy wireframe geometry for `desktop` or `mobile`
 * viewports across clickable layout variants (`split` | `stacked` | `grid`).
 */
export function buildWireframeScene(params: {
  snapshot: SceneSnapshot;
  viewportOverride?: WireframeViewport;
  variantOverride?: WireframeLayoutVariant;
}): WireframeSceneResult {
  const { snapshot, viewportOverride, variantOverride } = params;
  const config = asRecord(snapshot.payload?.config);
  const title =
    asString(config?.title) ||
    snapshot.payload?.title ||
    'Low-Fidelity Interface Wireframe';

  const cfgViewport = asString(config?.viewport) === 'mobile' ? 'mobile' : 'desktop';
  const cfgVariantRaw = asString(config?.layoutVariant);
  const cfgVariant: WireframeLayoutVariant =
    cfgVariantRaw === 'stacked' || cfgVariantRaw === 'grid' ? cfgVariantRaw : 'split';

  const viewport = viewportOverride ?? cfgViewport;
  const layoutVariant = variantOverride ?? cfgVariant;

  const sceneNodes = orderedNodes(snapshot);
  const regions: { id: string; label: string; role: string; linkedNodeId?: string }[] = [];

  for (const [idx, raw] of asArray(config?.regions).entries()) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const id = asString(rec.id, `region-${idx + 1}`);
    regions.push({
      id,
      label: asString(rec.label, id),
      role: asString(rec.role, inferRole('', id, idx)),
      linkedNodeId: asString(rec.nodeId) || undefined,
    });
  }

  if (regions.length === 0) {
    if (sceneNodes.length > 0) {
      sceneNodes.slice(0, 7).forEach((node, idx) => {
        regions.push({
          id: node.id,
          label: node.label,
          role: inferRole(node.kind, node.id, idx),
          linkedNodeId: node.id,
        });
      });
    } else {
      regions.push(
        { id: 'wf-nav', label: 'Top Bar & Search', role: 'header' },
        { id: 'wf-nav-rail', label: 'Filters / Rail', role: 'sidebar' },
        { id: 'wf-hero', label: 'Primary Canvas Card', role: 'content' },
        { id: 'wf-actions', label: 'Primary Action CTA', role: 'footer' },
      );
    }
  }

  const frameWidth = viewport === 'mobile' ? 320 : 680;
  const pad = 20;
  const headerItem = regions.find((r) => r.role === 'header') ?? regions[0];
  const sidebarItem = regions.find((r) => r.role === 'sidebar' && r.id !== headerItem.id);
  const bodyItems = regions.filter((r) => r.id !== headerItem.id && r.id !== sidebarItem?.id);

  const blocks: WireframeBlock[] = [];
  const topY = 58;
  const innerWidth = frameWidth - pad * 2;

  const pushBlock = (
    item: { id: string; label: string; role: string; linkedNodeId?: string },
    x: number,
    y: number,
    width: number,
    height: number,
    fill?: string,
  ) => {
    blocks.push({
      id: item.id,
      label: item.label,
      role: item.role,
      x,
      y,
      width,
      height,
      strokePaths: buildRoughRectPaths({
        x,
        y,
        width,
        height,
        seedKey: `${item.id}-${viewport}-${layoutVariant}`,
        stroke: item.role === 'footer' ? '#C05800' : '#713600',
        strokeWidth: item.role === 'footer' ? 2 : 1.5,
        fill,
      }),
      ...(item.linkedNodeId ? { linkedNodeId: item.linkedNodeId } : {}),
    });
  };

  pushBlock(headerItem, pad, topY, innerWidth, 46, '#F4EFE4');
  let cursorY = topY + 60;

  if (viewport === 'mobile' || layoutVariant === 'stacked') {
    const stackedList = [...(sidebarItem ? [sidebarItem] : []), ...bodyItems];
    for (const item of stackedList) {
      const h = item.role === 'footer' ? 48 : 82;
      pushBlock(item, pad, cursorY, innerWidth, h);
      cursorY += h + 14;
    }
  } else if (layoutVariant === 'grid') {
    const gridList = [...(sidebarItem ? [sidebarItem] : []), ...bodyItems];
    const cols = 2;
    const gap = 14;
    const colW = Math.floor((innerWidth - gap) / cols);
    for (let i = 0; i < gridList.length; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const bx = pad + col * (colW + gap);
      const by = cursorY + row * 102;
      pushBlock(gridList[i], bx, by, colW, 88);
    }
    cursorY += Math.ceil(gridList.length / cols) * 102;
  } else {
    const sideW = sidebarItem ? 168 : 0;
    const gap = sidebarItem ? 16 : 0;
    const mainX = pad + sideW + gap;
    const mainW = innerWidth - sideW - gap;

    let mainY = cursorY;
    for (const item of bodyItems.length > 0 ? bodyItems : [regions[regions.length - 1]]) {
      const h = item.role === 'footer' ? 50 : 94;
      pushBlock(item, mainX, mainY, mainW, h);
      mainY += h + 14;
    }
    const contentBottom = Math.max(cursorY + 120, mainY - 14);
    if (sidebarItem) {
      pushBlock(sidebarItem, pad, cursorY, sideW, contentBottom - cursorY, '#F4EFE4');
    }
    cursorY = contentBottom + 18;
  }

  const frameHeight = Math.max(280, cursorY + 16);
  const framePaths = buildRoughRectPaths({
    x: 0,
    y: 0,
    width: frameWidth,
    height: frameHeight,
    seedKey: `frame-${viewport}-${layoutVariant}`,
    stroke: '#38240D',
    strokeWidth: 2,
    roughness: 0.9,
  });

  const dividerPaths = buildRoughLinePaths({
    x1: 6,
    y1: 42,
    x2: frameWidth - 6,
    y2: 42,
    seedKey: `chrome-${viewport}`,
    stroke: '#713600',
    strokeWidth: 1.3,
  });

  return {
    title,
    viewport,
    layoutVariant,
    frameWidth,
    frameHeight,
    framePaths,
    dividerPaths,
    blocks,
  };
}
