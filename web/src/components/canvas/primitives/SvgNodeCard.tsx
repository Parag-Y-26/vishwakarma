'use client';

import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { motion } from 'motion/react';
import { measureTextBlock } from '@/engine/pretextMeasurer';
import {
  BUILTIN_STICKERS,
  getExplicitVisualHeight,
  inferStickerFromNode,
  isSafeImageUrl,
  sanitizeInlineSvg,
} from '@/lib/nodeVisuals';
import type {
  MeasuredLine,
  MeasuredText,
  NodeStatus,
  PositionedNode,
  SceneNode,
} from '@/types/scene';

export interface SvgNodeCardProps {
  node: SceneNode;
  positioned: PositionedNode;
  measured: MeasuredText;
  selected?: boolean;
  hovered?: boolean;
  focused?: boolean;
  onSelect?: (id: string, additive: boolean) => void;
  onHoverChange?: (id: string | null) => void;
}

const NODE_SPRING = {
  type: 'spring',
  stiffness: 240,
  damping: 26,
} as const;

const CARD_RADIUS = 17;
const PADDING_X = 16;
const PADDING_Y = 14;
const SUBTITLE_GAP = 6;
const TITLE_FONT_SIZE = 14;
const SUBTITLE_FONT_SIZE = 12;
const DEFAULT_TITLE_LINE_HEIGHT = 20;
const DEFAULT_SUBTITLE_LINE_HEIGHT = 17;
const INTER_FONT_STACK = 'Inter, system-ui, -apple-system, sans-serif';
const MONO_FONT_STACK = 'JetBrains Mono, ui-monospace, monospace';
const KIND_PILL_HEIGHT = 16;
const KIND_PILL_PADDING_X = 7;
const KIND_PILL_MIN_WIDTH = 40;
const KIND_PILL_FONT = '500 9.5px "JetBrains Mono", monospace';
const MAX_KIND_LABEL_LENGTH = 18;

const STATUS_DOT_COLORS: Record<NodeStatus, string> = {
  normal: '#713600',
  active: '#C05800',
  warning: '#C05800',
  done: '#38240D',
};

function sanitizeCoord(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function sanitizeDimension(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function formatKindTag(kind: string, maxChars: number): string {
  const trimmed = kind.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return `${trimmed.slice(0, Math.max(1, maxChars - 1))}…`;
}

function resolveKindPill(
  kind: string,
  cardWidth: number,
): { display: string; width: number } | null {
  const normalized = kind.trim();
  if (normalized.length === 0 || normalized === 'default' || cardWidth < 56) {
    return null;
  }

  const maxPillWidth = Math.max(KIND_PILL_MIN_WIDTH, cardWidth - 28);
  const measureKind = (text: string): number =>
    Math.ceil(
      measureTextBlock(text, {
        font: KIND_PILL_FONT,
        lineHeight: KIND_PILL_HEIGHT,
        maxWidth: Number.POSITIVE_INFINITY,
        whiteSpace: 'normal',
      }).width,
    ) +
    KIND_PILL_PADDING_X * 2;

  let candidate = formatKindTag(normalized, MAX_KIND_LABEL_LENGTH);
  let pillWidth = measureKind(candidate);

  while (pillWidth > maxPillWidth && candidate.length > 2) {
    const base = candidate.endsWith('…') ? candidate.slice(0, -2) : candidate.slice(0, -1);
    if (base.length === 0) {
      break;
    }
    candidate = `${base}…`;
    pillWidth = measureKind(candidate);
  }

  return {
    display: candidate,
    width: Math.min(Math.max(KIND_PILL_MIN_WIDTH, pillWidth), maxPillWidth),
  };
}

function resolveTitleLines(node: SceneNode, measured: MeasuredText): MeasuredLine[] {
  if (measured.lines.length > 0) {
    return measured.lines;
  }
  return node.label ? [{ text: node.label, width: 0 }] : [];
}

function resolveSubtitleLines(node: SceneNode, measured: MeasuredText): MeasuredLine[] {
  if (measured.subtitleLines && measured.subtitleLines.length > 0) {
    return measured.subtitleLines;
  }
  if (node.subtitle && node.subtitle.trim().length > 0) {
    return [{ text: node.subtitle, width: 0 }];
  }
  return [];
}

/**
 * Pure-SVG Chocolate Truffle node card backed by Pretext line arrays and
 * Material 3 spring morphing via `motion.g`. Zero `<foreignObject>`.
 */
export function SvgNodeCard({
  node,
  positioned,
  measured,
  selected = false,
  hovered = false,
  focused = false,
  onSelect,
  onHoverChange,
}: SvgNodeCardProps) {
  const x = sanitizeCoord(positioned.x);
  const y = sanitizeCoord(positioned.y);
  const width = sanitizeDimension(positioned.width);
  const height = sanitizeDimension(positioned.height);

  const lineHeight =
    Number.isFinite(measured.lineHeight) && measured.lineHeight > 0
      ? measured.lineHeight
      : DEFAULT_TITLE_LINE_HEIGHT;
  const subtitleLineHeight =
    measured.subtitleLineHeight &&
    Number.isFinite(measured.subtitleLineHeight) &&
    measured.subtitleLineHeight > 0
      ? measured.subtitleLineHeight
      : DEFAULT_SUBTITLE_LINE_HEIGHT;

  const isWarning = node.status === 'warning';
  const isActive = node.status === 'active';
  const isEmphasized = hovered || selected || focused || isWarning;
  const showHalo = focused || selected;

  const borderColor = isEmphasized ? '#C05800' : '#713600';
  const borderWidth = isEmphasized ? 2.5 : 1.4;
  const statusColor = STATUS_DOT_COLORS[node.status];

  const titleLines = resolveTitleLines(node, measured);
  const subtitleLines = resolveSubtitleLines(node, measured);

  const visualHeaderHeight = getExplicitVisualHeight(node.visual);
  const inferredSticker = !node.visual ? inferStickerFromNode(node) : null;
  const clipId = `vk-node-media-${node.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const shimmerId = `vk-node-shimmer-${node.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const imageUrl = node.visual?.type === 'image' ? node.visual.url : null;
  const [imageLoadState, setImageLoadState] = useState<'loading' | 'loaded' | 'error'>('loading');

  useEffect(() => {
    setImageLoadState('loading');
  }, [imageUrl]);

  const titleStartY = visualHeaderHeight + PADDING_Y + lineHeight / 2 + TITLE_FONT_SIZE * 0.35;
  const titleBlockHeight = Math.max(1, titleLines.length) * lineHeight;
  const subtitleTop = visualHeaderHeight + PADDING_Y + titleBlockHeight + SUBTITLE_GAP;
  const subtitleStartY = subtitleTop + subtitleLineHeight / 2 + SUBTITLE_FONT_SIZE * 0.35;

  const kindPill = resolveKindPill(node.kind, width);
  const showKindTag = kindPill !== null;
  const kindDisplay = kindPill?.display ?? '';
  const kindPillWidth = kindPill?.width ?? 0;

  const dotCx = Math.max(12, width - 12);
  const dotCy = 12;

  const handleClick = (event: MouseEvent<SVGGElement>) => {
    event.stopPropagation();
    onSelect?.(node.id, event.shiftKey || event.metaKey || event.ctrlKey);
  };

  const handleKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      onSelect?.(node.id, event.shiftKey || event.metaKey || event.ctrlKey);
    }
  };

  return (
    <motion.g
      initial={{ x, y }}
      animate={{ x, y }}
      transition={NODE_SPRING}
      data-node-id={node.id}
      data-node-status={node.status}
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-label={node.subtitle ? `${node.label}: ${node.subtitle}` : node.label}
      aria-pressed={onSelect ? selected : undefined}
      onClick={handleClick}
      onKeyDown={onSelect ? handleKeyDown : undefined}
      onMouseEnter={() => onHoverChange?.(node.id)}
      onMouseLeave={() => onHoverChange?.(null)}
      style={{
        cursor: onSelect ? 'pointer' : 'default',
        outline: 'none',
        userSelect: 'none',
      }}
    >
      {/* Subtle outer focus/selection halo */}
      {showHalo && (
        <rect
          x={-5}
          y={-5}
          width={width + 10}
          height={height + 10}
          rx={CARD_RADIUS + 5}
          fill="rgba(192, 88, 0, 0.08)"
          stroke="#C05800"
          strokeWidth={1.5}
          strokeOpacity={focused ? 0.65 : 0.45}
          pointerEvents="none"
        />
      )}

      {/* Bidirectional hover pulse ring when hovered on canvas or from chat [Node Chips] */}
      {hovered && (
        <motion.rect
          x={-7}
          y={-7}
          width={width + 14}
          height={height + 14}
          rx={CARD_RADIUS + 7}
          fill="none"
          stroke="#C05800"
          strokeWidth={2}
          initial={{ strokeOpacity: 0.35 }}
          animate={{ strokeOpacity: [0.3, 0.9, 0.3] }}
          transition={{ duration: 1.15, repeat: Infinity, ease: 'easeInOut' }}
          pointerEvents="none"
        />
      )}

      {/* Soft espresso elevation shadow (pure SVG for clean standalone export) */}
      <rect
        x={0}
        y={hovered || selected ? 4 : 3}
        width={width}
        height={height}
        rx={CARD_RADIUS}
        fill="#38240D"
        fillOpacity={hovered || selected ? 0.11 : 0.07}
        pointerEvents="none"
      />

      {/* Primary card surface */}
      <rect
        x={0}
        y={0}
        width={width}
        height={height}
        rx={CARD_RADIUS}
        fill="#FFFFFF"
        stroke={borderColor}
        strokeWidth={borderWidth}
      />

      {/* Explicit visual header: AI shimmer placeholder, internet photo, vector sticker, or custom SVG */}
      {node.visual && visualHeaderHeight > 0 && (() => {
        const mediaW = Math.max(24, width - 2);
        const mediaH = visualHeaderHeight - 2;

        const renderShimmerPlaceholder = (statusText: string) => (
          <g pointerEvents="none" data-node-visual="loading">
            <defs>
              <clipPath id={`${clipId}-shimmer`}>
                <rect x={1} y={1} width={mediaW} height={mediaH} rx={CARD_RADIUS - 1} />
              </clipPath>
              <linearGradient id={shimmerId} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#FDFBD4" stopOpacity="0.1" />
                <stop offset="50%" stopColor="#C05800" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#FDFBD4" stopOpacity="0.1" />
              </linearGradient>
            </defs>
            <rect x={1} y={1} width={mediaW} height={mediaH} rx={CARD_RADIUS - 1} fill="#F9F4D8" />
            <g clipPath={`url(#${clipId}-shimmer)`}>
              <motion.rect
                x={-mediaW}
                y={1}
                width={mediaW}
                height={mediaH}
                fill={`url(#${shimmerId})`}
                animate={{ x: [-mediaW, mediaW * 1.4] }}
                transition={{ duration: 1.45, repeat: Infinity, ease: 'easeInOut' }}
              />
            </g>
            {/* Pulsing AI sparkle icon */}
            <motion.path
              d={`M ${width / 2} ${mediaH / 2 - 16} L ${width / 2 + 3.5} ${mediaH / 2 - 7.5} L ${width / 2 + 12} ${mediaH / 2 - 4} L ${width / 2 + 3.5} ${mediaH / 2 - 0.5} L ${width / 2} ${mediaH / 2 + 8} L ${width / 2 - 3.5} ${mediaH / 2 - 0.5} L ${width / 2 - 12} ${mediaH / 2 - 4} L ${width / 2 - 3.5} ${mediaH / 2 - 7.5} Z`}
              fill="#C05800"
              animate={{ opacity: [0.35, 0.9, 0.35] }}
              transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
            />
            <text
              x={width / 2}
              y={mediaH / 2 + 23}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={500}
              fontFamily={MONO_FONT_STACK}
              fill="#713600"
              fillOpacity={0.8}
            >
              {statusText}
            </text>
            <line x1={1} y1={visualHeaderHeight} x2={width - 1} y2={visualHeaderHeight} stroke="#713600" strokeOpacity={0.16} strokeWidth={1} />
          </g>
        );

        if (node.visual.type === 'loading') {
          return renderShimmerPlaceholder(node.visual.label || 'Generating visual…');
        }

        if (node.visual.type === 'image' && isSafeImageUrl(node.visual.url)) {
          if (imageLoadState === 'error') {
            const fallbackSticker = inferStickerFromNode(node);
            if (fallbackSticker) {
              return (
                <g pointerEvents="none" data-node-visual="sticker-fallback">
                  <rect x={1} y={1} width={mediaW} height={mediaH} rx={CARD_RADIUS - 1} fill="#FDFBD4" fillOpacity={0.65} />
                  <svg
                    x={Math.max(8, (width - 88) / 2)}
                    y={Math.max(8, (mediaH - 52) / 2)}
                    width={88}
                    height={52}
                    viewBox={fallbackSticker.viewBox}
                    dangerouslySetInnerHTML={{ __html: fallbackSticker.markup }}
                  />
                  <line x1={1} y1={visualHeaderHeight} x2={width - 1} y2={visualHeaderHeight} stroke="#713600" strokeOpacity={0.16} strokeWidth={1} />
                </g>
              );
            }
            return null;
          }

          return (
            <g pointerEvents="none" data-node-visual="image">
              <defs>
                <clipPath id={clipId}>
                  <rect x={1} y={1} width={mediaW} height={mediaH} rx={CARD_RADIUS - 1} />
                </clipPath>
              </defs>
              {imageLoadState !== 'loaded' && renderShimmerPlaceholder('Loading visual…')}
              <motion.image
                href={node.visual.url}
                x={1}
                y={1}
                width={mediaW}
                height={mediaH}
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#${clipId})`}
                initial={{ opacity: 0 }}
                animate={{ opacity: imageLoadState === 'loaded' ? 1 : 0 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                onLoad={() => setImageLoadState('loaded')}
                onError={() => setImageLoadState('error')}
              />
              <line x1={1} y1={visualHeaderHeight} x2={width - 1} y2={visualHeaderHeight} stroke="#713600" strokeOpacity={0.18} strokeWidth={1} />
            </g>
          );
        }
        if (node.visual.type === 'sticker') {
          const sticker = BUILTIN_STICKERS[node.visual.stickerId] ?? inferStickerFromNode(node);
          if (!sticker) return null;
          return (
            <g pointerEvents="none" data-node-visual="sticker">
              <rect x={1} y={1} width={mediaW} height={mediaH} rx={CARD_RADIUS - 1} fill="#FDFBD4" fillOpacity={0.65} />
              <svg
                x={Math.max(8, (width - 76) / 2)}
                y={4}
                width={76}
                height={44}
                viewBox={sticker.viewBox}
                dangerouslySetInnerHTML={{ __html: sticker.markup }}
              />
              <line x1={1} y1={visualHeaderHeight} x2={width - 1} y2={visualHeaderHeight} stroke="#713600" strokeOpacity={0.15} strokeWidth={1} />
            </g>
          );
        }
        if (node.visual.type === 'svg') {
          const safeMarkup = sanitizeInlineSvg(node.visual.svg);
          if (!safeMarkup) return null;
          return (
            <g pointerEvents="none" data-node-visual="svg">
              <rect x={1} y={1} width={mediaW} height={mediaH} rx={CARD_RADIUS - 1} fill="#FDFBD4" fillOpacity={0.65} />
              <svg
                x={Math.max(8, (width - 80) / 2)}
                y={4}
                width={80}
                height={44}
                viewBox={node.visual.viewBox || '0 0 80 48'}
                dangerouslySetInnerHTML={{ __html: safeMarkup }}
              />
              <line x1={1} y1={visualHeaderHeight} x2={width - 1} y2={visualHeaderHeight} stroke="#713600" strokeOpacity={0.15} strokeWidth={1} />
            </g>
          );
        }
        return null;
      })()}

      {/* Auto-inferred compact pure-SVG sticker badge straddling top-right border (zero text overlap) */}
      {!node.visual && inferredSticker && width >= 120 && (
        <g pointerEvents="none" data-node-visual="auto-sticker">
          <rect
            x={width - 52}
            y={-11}
            width={34}
            height={20}
            rx={10}
            fill="#FDFBD4"
            stroke={isEmphasized ? '#C05800' : '#713600'}
            strokeOpacity={0.45}
            strokeWidth={1}
          />
          <svg
            x={width - 50}
            y={-10}
            width={30}
            height={18}
            viewBox={inferredSticker.viewBox}
            dangerouslySetInnerHTML={{ __html: inferredSticker.markup }}
          />
        </g>
      )}

      {/* Optional node.kind monospace micro-tag straddling top-left border */}
      {showKindTag && (
        <g pointerEvents="none">
          <rect
            x={14}
            y={-8}
            width={kindPillWidth}
            height={16}
            rx={8}
            fill="#FDFBD4"
            stroke={isEmphasized ? '#C05800' : '#713600'}
            strokeWidth={1}
            strokeOpacity={0.65}
          />
          <text
            x={14 + kindPillWidth / 2}
            y={3.2}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight={500}
            fontFamily={MONO_FONT_STACK}
            fill={isEmphasized ? '#C05800' : '#713600'}
          >
            {kindDisplay}
          </text>
        </g>
      )}

      {/* Subtle semantic status indicator */}
      {(isActive || isWarning) && (
        <circle
          cx={dotCx}
          cy={dotCy}
          r={6}
          fill="#C05800"
          fillOpacity={0.18}
          pointerEvents="none"
        />
      )}
      <circle
        cx={dotCx}
        cy={dotCy}
        r={3.5}
        fill={statusColor}
        pointerEvents="none"
      />

      {/* Pretext-measured title lines */}
      {titleLines.length > 0 && (
        <text
          x={PADDING_X}
          y={titleStartY}
          fill="#38240D"
          fontSize={TITLE_FONT_SIZE}
          fontWeight={600}
          fontFamily={INTER_FONT_STACK}
          textRendering="geometricPrecision"
        >
          {titleLines.map((line, index) => (
            <tspan
              key={`${node.id}-line-${index}`}
              x={PADDING_X}
              dy={index === 0 ? 0 : lineHeight}
            >
              {line.text}
            </tspan>
          ))}
        </text>
      )}

      {/* Pretext-measured subtitle lines */}
      {subtitleLines.length > 0 && (
        <text
          x={PADDING_X}
          y={subtitleStartY}
          fill="#713600"
          fontSize={SUBTITLE_FONT_SIZE}
          fontWeight={400}
          fontFamily={INTER_FONT_STACK}
          textRendering="geometricPrecision"
        >
          {subtitleLines.map((line, index) => (
            <tspan
              key={`${node.id}-sub-${index}`}
              x={PADDING_X}
              dy={index === 0 ? 0 : subtitleLineHeight}
            >
              {line.text}
            </tspan>
          ))}
        </text>
      )}
    </motion.g>
  );
}
