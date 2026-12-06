'use client';

import { useId, useMemo } from 'react';
import { motion } from 'motion/react';
import { measureEdgePill, measureTextBlock } from '@/engine/pretextMeasurer';
import type { PositionedGroup, RoutedEdge } from '@/types/scene';

export interface SvgEdgeLayerProps {
  edges: RoutedEdge[];
  groups?: Record<string, PositionedGroup>;
  selectedNodeIds?: string[];
  hoveredNodeId?: string | null;
}

const EDGE_SPRING = {
  type: 'spring',
  stiffness: 240,
  damping: 26,
} as const;

const GROUP_RADIUS = 20;
const EDGE_PILL_HEIGHT = 22;
const EDGE_PILL_RADIUS = 11;
const EDGE_PILL_MIN_WIDTH = 36;

const GROUP_PILL_HEIGHT = 22;
const GROUP_PILL_RADIUS = 11;
const GROUP_PILL_MIN_WIDTH = 52;
const GROUP_PILL_PADDING_X = 12;
const GROUP_PILL_FONT = '600 11px Inter, system-ui, -apple-system, sans-serif';

const INTER_FONT_STACK = 'Inter, system-ui, -apple-system, sans-serif';
const MONO_FONT_STACK = 'JetBrains Mono, ui-monospace, monospace';

function isFinitePoint(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}

function measureGroupPillWidth(label: string): number {
  const measured = measureTextBlock(label, {
    font: GROUP_PILL_FONT,
    lineHeight: GROUP_PILL_HEIGHT,
    maxWidth: Number.POSITIVE_INFINITY,
    whiteSpace: 'normal',
  });
  return Math.max(GROUP_PILL_MIN_WIDTH, Math.ceil(measured.width) + GROUP_PILL_PADDING_X * 2);
}

function measureEdgePillWidth(label: string): number {
  const measured = measureEdgePill(label);
  return Math.max(EDGE_PILL_MIN_WIDTH, Math.ceil(measured.width));
}

function isEdgeHighlighted(
  edge: RoutedEdge,
  selectedSet: ReadonlySet<string>,
  hoveredNodeId: string | null | undefined,
): boolean {
  if (edge.status === 'warning' || edge.status === 'active') {
    return true;
  }
  if (selectedSet.has(edge.source) || selectedSet.has(edge.target)) {
    return true;
  }
  if (
    hoveredNodeId !== null &&
    hoveredNodeId !== undefined &&
    (edge.source === hoveredNodeId || edge.target === hoveredNodeId)
  ) {
    return true;
  }
  return false;
}

/**
 * Pure-SVG layer rendering group containers, arrowhead marker definitions,
 * spring-morphed edge paths, and `#38240D` espresso edge label pills.
 * Zero `<foreignObject>`.
 */
export function SvgEdgeLayer({
  edges,
  groups,
  selectedNodeIds,
  hoveredNodeId = null,
}: SvgEdgeLayerProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const normalMarkerId = `vk-arrow-normal-${rawId}`;
  const accentMarkerId = `vk-arrow-accent-${rawId}`;

  const selectedSet = useMemo(() => new Set(selectedNodeIds ?? []), [selectedNodeIds]);

  const groupList = useMemo(() => {
    if (!groups) {
      return [];
    }
    return Object.values(groups).filter(
      (group) =>
        isFinitePoint(group.x, group.y) &&
        Number.isFinite(group.width) &&
        Number.isFinite(group.height) &&
        group.width > 0 &&
        group.height > 0,
    );
  }, [groups]);

  const validEdges = useMemo(
    () => edges.filter((edge) => edge.path.trim().length > 0),
    [edges],
  );

  return (
    <g data-layer="edges" pointerEvents="none" style={{ userSelect: 'none' }}>
      <defs>
        <marker
          id={normalMarkerId}
          viewBox="0 0 10 10"
          refX={8.5}
          refY={5}
          markerWidth={6}
          markerHeight={6}
          orient="auto"
        >
          <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="#713600" />
        </marker>
        <marker
          id={accentMarkerId}
          viewBox="0 0 10 10"
          refX={8.5}
          refY={5}
          markerWidth={6}
          markerHeight={6}
          orient="auto"
        >
          <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="#C05800" />
        </marker>
      </defs>

      {/* 1. Group containers rendered behind edges and labels */}
      {groupList.length > 0 && (
        <g data-layer="groups">
          {groupList.map((group) => {
            const label = group.label.trim();
            const pillWidth = label.length > 0 ? measureGroupPillWidth(label) : 0;

            return (
              <motion.g
                key={group.id}
                initial={{ x: group.x, y: group.y }}
                animate={{ x: group.x, y: group.y }}
                transition={EDGE_SPRING}
                data-group-id={group.id}
              >
                <rect
                  x={0}
                  y={0}
                  width={group.width}
                  height={group.height}
                  rx={GROUP_RADIUS}
                  fill="rgba(113, 54, 0, 0.04)"
                  stroke="#713600"
                  strokeWidth={1.35}
                  strokeOpacity={0.38}
                  strokeDasharray="6 4"
                />
                {label.length > 0 && (
                  <g>
                    <rect
                      x={16}
                      y={-GROUP_PILL_HEIGHT / 2}
                      width={pillWidth}
                      height={GROUP_PILL_HEIGHT}
                      rx={GROUP_PILL_RADIUS}
                      fill="#FFFFFF"
                      stroke="#713600"
                      strokeWidth={1.1}
                      strokeOpacity={0.35}
                    />
                    <text
                      x={16 + pillWidth / 2}
                      y={3.8}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fontFamily={INTER_FONT_STACK}
                      fill="#38240D"
                      textRendering="geometricPrecision"
                    >
                      {label}
                    </text>
                  </g>
                )}
              </motion.g>
            );
          })}
        </g>
      )}

      {/* 2. Routed edge paths */}
      <g data-layer="edge-paths">
        {validEdges.map((edge) => {
          const highlighted = isEdgeHighlighted(edge, selectedSet, hoveredNodeId);
          const strokeColor = highlighted ? '#C05800' : '#713600';
          const strokeWidth = highlighted ? 2.4 : 1.8;

          return (
            <motion.path
              key={edge.id}
              initial={false}
              animate={{
                d: edge.path,
                stroke: strokeColor,
                strokeWidth,
              }}
              transition={EDGE_SPRING}
              data-edge-id={edge.id}
              data-edge-source={edge.source}
              data-edge-target={edge.target}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeOpacity={highlighted ? 1 : 0.85}
              strokeDasharray={edge.dashed ? '6 4' : undefined}
              markerEnd={`url(#${highlighted ? accentMarkerId : normalMarkerId})`}
            />
          );
        })}
      </g>

      {/* 3. Espresso edge label pills rendered above paths so crossings stay legible */}
      <g data-layer="edge-labels">
        {validEdges.map((edge) => {
          const trimmedLabel = edge.label?.trim();
          if (
            !trimmedLabel ||
            !edge.labelPosition ||
            !isFinitePoint(edge.labelPosition.x, edge.labelPosition.y)
          ) {
            return null;
          }

          const highlighted = isEdgeHighlighted(edge, selectedSet, hoveredNodeId);
          const pillWidth = measureEdgePillWidth(trimmedLabel);

          return (
            <motion.g
              key={`${edge.id}-label`}
              initial={{ x: edge.labelPosition.x, y: edge.labelPosition.y }}
              animate={{ x: edge.labelPosition.x, y: edge.labelPosition.y }}
              transition={EDGE_SPRING}
              data-edge-label-id={edge.id}
            >
              <rect
                x={-pillWidth / 2}
                y={-EDGE_PILL_HEIGHT / 2}
                width={pillWidth}
                height={EDGE_PILL_HEIGHT}
                rx={EDGE_PILL_RADIUS}
                fill="#38240D"
                stroke={highlighted ? '#C05800' : undefined}
                strokeWidth={highlighted ? 1.25 : undefined}
              />
              <text
                x={0}
                y={3.5}
                textAnchor="middle"
                fontSize={10.5}
                fontWeight={500}
                fontFamily={MONO_FONT_STACK}
                fill="#FDFBD4"
                textRendering="geometricPrecision"
              >
                {trimmedLabel}
              </text>
            </motion.g>
          );
        })}
      </g>
    </g>
  );
}
