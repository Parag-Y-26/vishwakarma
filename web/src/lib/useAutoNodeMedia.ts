'use client';

import { useEffect, useRef } from 'react';
import { inferStickerFromNode, isSafeImageUrl } from '@/lib/nodeVisuals';
import { useSceneStore } from '@/store/sceneStore';
import type { NodeVisual, SceneNode, SurfaceType } from '@/types/scene';

const MAX_AUTO_MEDIA_NODES = 8;

/** Module-level cache keyed by normalized search query so re-renders never re-fetch. */
const mediaQueryCache = new Map<string, NodeVisual | null>();

function buildVisualQuery(node: SceneNode): string {
  const cleaned = node.label
    .replace(/^step\s*\d+[:.\-\s]*/i, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[/|→–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 64);
}

async function fetchMediaVisualForNode(
  node: SceneNode,
  signal: AbortSignal,
): Promise<NodeVisual | undefined> {
  const query = buildVisualQuery(node);
  if (query.length < 3) {
    const sticker = inferStickerFromNode(node);
    return sticker ? { type: 'sticker', stickerId: sticker.id } : undefined;
  }

  const cacheKey = query.toLowerCase();
  if (mediaQueryCache.has(cacheKey)) {
    const cached = mediaQueryCache.get(cacheKey);
    if (cached) return cached;
    const sticker = inferStickerFromNode(node);
    return sticker ? { type: 'sticker', stickerId: sticker.id } : undefined;
  }

  try {
    const response = await fetch(
      `/api/media/search?q=${encodeURIComponent(query)}&limit=3`,
      { signal },
    );
    if (response.ok) {
      const data = (await response.json()) as {
        items?: Array<{
          title?: string;
          thumbnailUrl?: string;
          url?: string;
          mime?: string;
        }>;
      };
      const items = data.items ?? [];
      const best =
        items.find(
          (item) =>
            item.thumbnailUrl &&
            isSafeImageUrl(item.thumbnailUrl) &&
            item.mime !== 'image/svg+xml',
        ) ?? items.find((item) => item.thumbnailUrl && isSafeImageUrl(item.thumbnailUrl));

      if (best?.thumbnailUrl) {
        const resolved: NodeVisual = {
          type: 'image',
          url: best.thumbnailUrl,
          alt: best.title || node.label,
        };
        mediaQueryCache.set(cacheKey, resolved);
        return resolved;
      }
    }
    mediaQueryCache.set(cacheKey, null);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
  }

  const fallbackSticker = inferStickerFromNode(node);
  return fallbackSticker ? { type: 'sticker', stickerId: fallbackSticker.id } : undefined;
}

/**
 * Automatically hydrates key graph nodes with real Wikimedia Commons photos (or built-in
 * SVG stickers as fallback), immediately showing an AI-style shimmer placeholder (`loading`)
 * while each visual is being fetched and decoded.
 */
export function useAutoNodeMedia(
  activeSurface: SurfaceType,
  nodes: Record<string, SceneNode>,
  nodeOrder: string[],
): void {
  const setNodeVisuals = useSceneStore((s) => s.setNodeVisuals);
  const attemptedIdsRef = useRef<Set<string>>(new Set());

  const nodeSignature = nodeOrder.join('|');

  useEffect(() => {
    if (activeSurface !== 'graph' || nodeOrder.length === 0) {
      return;
    }

    const candidates: SceneNode[] = [];
    for (const id of nodeOrder) {
      if (candidates.length >= MAX_AUTO_MEDIA_NODES) break;
      const node = nodes[id];
      if (!node || node.visual) continue;
      if (attemptedIdsRef.current.has(`${id}:${node.label}`)) continue;
      if (buildVisualQuery(node).length < 3) continue;
      candidates.push(node);
    }

    if (candidates.length === 0) {
      return;
    }

    const controller = new AbortController();

    const loadingBatch: Record<string, NodeVisual> = {};
    for (const node of candidates) {
      attemptedIdsRef.current.add(`${node.id}:${node.label}`);
      loadingBatch[node.id] = {
        type: 'loading',
        label: 'Fetching visual…',
      };
    }
    setNodeVisuals(loadingBatch);

    void Promise.all(
      candidates.map(async (node) => {
        try {
          const visual = await fetchMediaVisualForNode(node, controller.signal);
          if (controller.signal.aborted) return;
          setNodeVisuals({ [node.id]: visual });
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') return;
          const fallback = inferStickerFromNode(node);
          setNodeVisuals({
            [node.id]: fallback ? { type: 'sticker', stickerId: fallback.id } : undefined,
          });
        }
      }),
    );

    return () => {
      controller.abort();
    };
  }, [activeSurface, nodeSignature, nodes, nodeOrder, setNodeVisuals]);
}
