'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  easeCubicOut,
  select,
  zoom,
  zoomIdentity,
  type D3ZoomEvent,
  type ZoomBehavior,
  type ZoomTransform,
} from 'd3';
import type { PositionedNode, SceneLayout } from '@/types/scene';
import type { CanvasViewportTransform } from '@/lib/nodeChips';

const DEFAULT_SVG_ID = 'vishwakarma-canvas-svg';
const DEFAULT_DOT_PATTERN_ID = 'vishwakarma-dot-grid';

const MIN_ZOOM_SCALE = 0.25;
const MAX_ZOOM_SCALE = 2.75;

const FLY_TO_MIN_SCALE = 0.45;
const FLY_TO_MAX_SCALE = 1.35;
const FIT_CONTENT_MAX_SCALE = 1.25;

const DEFAULT_CAMERA_DURATION_MS = 450;
const ZOOM_STEP_DURATION_MS = 180;
const VIEWPORT_PADDING_PX = 64;
const DOT_GRID_SPACING_PX = 20;
const CLICK_DRAG_THRESHOLD_PX = 4;

const CANVAS_CREAM_FILL = '#FDFBD4';
const COCOA_DOT_FILL = '#713600';
const DOT_OPACITY = 0.22;

/**
 * Imperative camera controls exposed by `<SvgViewport>` via `ref`.
 */
export interface SvgViewportHandle {
  flyTo: (nodeIds: string[], layoutOverride?: SceneLayout, durationMs?: number) => void;
  fitToContent: (layoutOverride?: SceneLayout, durationMs?: number) => void;
  resetZoom: (durationMs?: number) => void;
  zoomBy: (factor: number) => void;
  getZoomScale: () => number;
}

/**
 * Props accepted by `<SvgViewport>`.
 */
export interface SvgViewportProps {
  svgId?: string;
  layout: SceneLayout;
  className?: string;
  children: React.ReactNode;
  onBackgroundClick?: () => void;
  onZoomChange?: (scale: number) => void;
  onTransformChange?: (transform: CanvasViewportTransform) => void;
}

interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface ScaleOptions {
  padding: number;
  minScale: number;
  maxScale: number;
}

function isValidPositionedNode(node: PositionedNode | undefined): node is PositionedNode {
  return (
    node !== undefined &&
    Number.isFinite(node.x) &&
    Number.isFinite(node.y) &&
    Number.isFinite(node.width) &&
    Number.isFinite(node.height)
  );
}

function computeNodesBounds(nodes: PositionedNode[]): BoundingBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const node of nodes) {
    if (!isValidPositionedNode(node)) continue;
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.width);
    maxY = Math.max(maxY, node.y + node.height);
    count += 1;
  }

  if (count === 0) return null;
  return { minX, minY, maxX, maxY };
}

function computeCenteredTransform(
  bounds: BoundingBox,
  viewportWidth: number,
  viewportHeight: number,
  options: ScaleOptions,
): ZoomTransform | null {
  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return null;
  }

  const contentWidth = Math.max(bounds.maxX - bounds.minX, 1);
  const contentHeight = Math.max(bounds.maxY - bounds.minY, 1);
  const effectivePadding = Math.min(
    options.padding,
    Math.min(viewportWidth, viewportHeight) * 0.25,
  );
  const availableWidth = Math.max(1, viewportWidth - effectivePadding * 2);
  const availableHeight = Math.max(1, viewportHeight - effectivePadding * 2);

  const fitScale = Math.min(availableWidth / contentWidth, availableHeight / contentHeight);
  const targetScale = Math.max(options.minScale, Math.min(options.maxScale, fitScale));

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const translateX = viewportWidth / 2 - centerX * targetScale;
  const translateY = viewportHeight / 2 - centerY * targetScale;

  return zoomIdentity.translate(translateX, translateY).scale(targetScale);
}

function applyZoomTransform(
  svgEl: SVGSVGElement,
  zoomBehavior: ZoomBehavior<SVGSVGElement, unknown>,
  targetTransform: ZoomTransform,
  durationMs: number,
): void {
  const svgSelection = select<SVGSVGElement, unknown>(svgEl).interrupt();
  const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;

  if (safeDuration === 0) {
    svgSelection.call(zoomBehavior.transform, targetTransform);
    return;
  }

  svgSelection
    .transition()
    .duration(safeDuration)
    .ease(easeCubicOut)
    .call(zoomBehavior.transform, targetTransform);
}

/**
 * Pure-SVG pan/zoom viewport powered by `d3-zoom` with a synchronized
 * Chocolate Truffle dot-grid pattern and standalone `.svg` export fidelity.
 */
export const SvgViewport = forwardRef<SvgViewportHandle, SvgViewportProps>(
  function SvgViewport(
    {
      svgId = DEFAULT_SVG_ID,
      layout,
      className,
      children,
      onBackgroundClick,
      onZoomChange,
      onTransformChange,
    },
    ref,
  ) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const bgRectRef = useRef<SVGRectElement | null>(null);
    const gridRectRef = useRef<SVGRectElement | null>(null);

    const zoomBehaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
    const transformRef = useRef<ZoomTransform>(zoomIdentity);
    const layoutRef = useRef<SceneLayout>(layout);
    const onZoomChangeRef = useRef<((scale: number) => void) | undefined>(onZoomChange);
    const onTransformChangeRef = useRef<((t: CanvasViewportTransform) => void) | undefined>(
      onTransformChange,
    );
    const pointerDownRef = useRef<{ x: number; y: number; fromBackground: boolean } | null>(null);

    const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);

    layoutRef.current = layout;
    onZoomChangeRef.current = onZoomChange;
    onTransformChangeRef.current = onTransformChange;

    useEffect(() => {
      const svgEl = svgRef.current;
      if (!svgEl) return;

      let active = true;
      const svgSelection = select<SVGSVGElement, unknown>(svgEl);

      const zoomBehavior = zoom<SVGSVGElement, unknown>()
        .scaleExtent([MIN_ZOOM_SCALE, MAX_ZOOM_SCALE])
        .clickDistance(CLICK_DRAG_THRESHOLD_PX)
        .extent(function (this: SVGSVGElement): [[number, number], [number, number]] {
          const rect = this.getBoundingClientRect();
          return [
            [0, 0],
            [Math.max(1, rect.width), Math.max(1, rect.height)],
          ];
        })
        .filter((event: Event) => {
          // Allow interactive child controls marked with data-no-zoom="true" to receive pointer drags.
          if (
            event.type !== 'wheel' &&
            typeof Element !== 'undefined' &&
            event.target instanceof Element &&
            event.target.closest('[data-no-zoom="true"]')
          ) {
            return false;
          }
          if (typeof MouseEvent !== 'undefined' && event instanceof MouseEvent) {
            return (!event.ctrlKey || event.type === 'wheel') && event.button === 0;
          }
          return true;
        })
        .on('zoom', (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
          if (!active) return;
          const nextTransform = event.transform;
          transformRef.current = nextTransform;
          setTransform(nextTransform);
          onZoomChangeRef.current?.(nextTransform.k);
          onTransformChangeRef.current?.({
            x: nextTransform.x,
            y: nextTransform.y,
            k: nextTransform.k,
          });
        });

      zoomBehaviorRef.current = zoomBehavior;
      svgSelection.call(zoomBehavior);

      return () => {
        active = false;
        svgSelection.interrupt();
        svgSelection.on('.zoom', null);
        zoomBehavior.on('zoom', null);
        zoomBehaviorRef.current = null;
      };
    }, []);

    const focusNodes = useCallback(
      (
        nodes: PositionedNode[],
        scaleOptions: ScaleOptions,
        durationMs: number,
      ): void => {
        const svgEl = svgRef.current;
        const zoomBehavior = zoomBehaviorRef.current;
        if (!svgEl || !zoomBehavior) return;

        const bounds = computeNodesBounds(nodes);
        if (!bounds) return;

        const rect = svgEl.getBoundingClientRect();
        const targetTransform = computeCenteredTransform(
          bounds,
          rect.width,
          rect.height,
          scaleOptions,
        );
        if (!targetTransform) return;

        applyZoomTransform(svgEl, zoomBehavior, targetTransform, durationMs);
      },
      [],
    );

    useImperativeHandle(
      ref,
      () => ({
        flyTo(
          nodeIds: string[],
          layoutOverride?: SceneLayout,
          durationMs = DEFAULT_CAMERA_DURATION_MS,
        ): void {
          if (nodeIds.length === 0) return;
          const activeLayout = layoutOverride ?? layoutRef.current;
          const targetNodes: PositionedNode[] = [];
          for (const id of nodeIds) {
            const node = activeLayout.nodes[id];
            if (isValidPositionedNode(node)) {
              targetNodes.push(node);
            }
          }
          focusNodes(
            targetNodes,
            {
              padding: VIEWPORT_PADDING_PX,
              minScale: FLY_TO_MIN_SCALE,
              maxScale: FLY_TO_MAX_SCALE,
            },
            durationMs,
          );
        },

        fitToContent(
          layoutOverride?: SceneLayout,
          durationMs = DEFAULT_CAMERA_DURATION_MS,
        ): void {
          const activeLayout = layoutOverride ?? layoutRef.current;
          focusNodes(
            Object.values(activeLayout.nodes),
            {
              padding: VIEWPORT_PADDING_PX,
              minScale: MIN_ZOOM_SCALE,
              maxScale: FIT_CONTENT_MAX_SCALE,
            },
            durationMs,
          );
        },

        resetZoom(durationMs = DEFAULT_CAMERA_DURATION_MS): void {
          const svgEl = svgRef.current;
          const zoomBehavior = zoomBehaviorRef.current;
          if (!svgEl || !zoomBehavior) return;
          applyZoomTransform(svgEl, zoomBehavior, zoomIdentity, durationMs);
        },

        zoomBy(factor: number): void {
          if (!Number.isFinite(factor) || factor <= 0) return;
          const svgEl = svgRef.current;
          const zoomBehavior = zoomBehaviorRef.current;
          if (!svgEl || !zoomBehavior) return;

          select<SVGSVGElement, unknown>(svgEl)
            .interrupt()
            .transition()
            .duration(ZOOM_STEP_DURATION_MS)
            .ease(easeCubicOut)
            .call(zoomBehavior.scaleBy, factor);
        },

        getZoomScale(): number {
          return transformRef.current.k;
        },
      }),
      [focusNodes],
    );

    const isBackgroundTarget = useCallback((target: EventTarget | null): boolean => {
      return (
        target === svgRef.current ||
        target === bgRectRef.current ||
        target === gridRectRef.current
      );
    }, []);

    const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>): void => {
      if (event.button !== 0) {
        pointerDownRef.current = null;
        return;
      }
      pointerDownRef.current = {
        x: event.clientX,
        y: event.clientY,
        fromBackground: isBackgroundTarget(event.target),
      };
    };

    const handleClick = (event: React.MouseEvent<SVGSVGElement>): void => {
      if (event.defaultPrevented || !onBackgroundClick) return;
      if (!isBackgroundTarget(event.target)) return;

      const downPos = pointerDownRef.current;
      pointerDownRef.current = null;
      if (downPos) {
        if (!downPos.fromBackground) return;
        const dragDistance = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y);
        if (dragDistance > CLICK_DRAG_THRESHOLD_PX) return;
      }

      onBackgroundClick();
    };

    const dotPatternId =
      svgId === DEFAULT_SVG_ID ? DEFAULT_DOT_PATTERN_ID : `${svgId}-dot-grid`;
    const worldTransform = `translate(${transform.x}, ${transform.y}) scale(${transform.k})`;
    const mergedClassName = [
      'w-full h-full block select-none touch-none cursor-grab active:cursor-grabbing',
      className,
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <svg
        ref={svgRef}
        id={svgId}
        xmlns="http://www.w3.org/2000/svg"
        width="100%"
        height="100%"
        className={mergedClassName}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
      >
        <defs>
          <pattern
            id={dotPatternId}
            width={DOT_GRID_SPACING_PX}
            height={DOT_GRID_SPACING_PX}
            patternUnits="userSpaceOnUse"
            patternTransform={worldTransform}
          >
            <circle
              cx={DOT_GRID_SPACING_PX / 2}
              cy={DOT_GRID_SPACING_PX / 2}
              r={1.15}
              fill={COCOA_DOT_FILL}
              fillOpacity={DOT_OPACITY}
            />
          </pattern>
        </defs>

        <rect ref={bgRectRef} x={0} y={0} width="100%" height="100%" fill={CANVAS_CREAM_FILL} />
        <rect
          ref={gridRectRef}
          x={0}
          y={0}
          width="100%"
          height="100%"
          fill={`url(#${dotPatternId})`}
        />

        <g data-vishwakarma-world="true" transform={worldTransform}>
          {children}
        </g>
      </svg>
    );
  },
);

SvgViewport.displayName = 'SvgViewport';

export default SvgViewport;
