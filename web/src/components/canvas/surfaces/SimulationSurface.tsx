'use client';

import { motion } from 'motion/react';
import type { EvaluatedSimulationNode, SimulationModelSpec } from '@/engine/surfaces/simulationEngine';
import type { SceneEdge } from '@/types/scene';

export interface SimulationSvgProps {
  spec: SimulationModelSpec;
  evaluated: EvaluatedSimulationNode[];
  edges?: SceneEdge[];
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
}

export interface SimulationHudProps {
  spec: SimulationModelSpec;
  values: Record<string, number>;
  onChangeValue: (id: string, value: number) => void;
  onReset: () => void;
}

export const SIM_CARD_W = 216;
export const SIM_CARD_H = 114;
export const SIM_COLS = 3;
export const SIM_GAP_X = 92;
export const SIM_GAP_Y = 64;
export const SIM_PAD_X = 28;
export const SIM_TOP_Y = 74;

const SIM_ARROW_ID = 'vk-sim-arrow';
const SIM_ARROW_ACCENT_ID = 'vk-sim-arrow-accent';

/**
 * Pure-SVG Capacity & Formula Simulation board powered by `mathjs` evaluations
 * with non-overlapping directed flow edges, real-time utilization bars, and pulsing overload rings.
 */
export function SimulationSvgLayer({
  spec,
  evaluated,
  edges = [],
  selectedNodeIds,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
}: SimulationSvgProps) {
  const selectedSet = new Set(selectedNodeIds);
  const cols = Math.min(SIM_COLS, Math.max(1, evaluated.length));
  const totalWidth = Math.max(520, SIM_PAD_X * 2 + cols * (SIM_CARD_W + SIM_GAP_X) - SIM_GAP_X);
  const overloadedCount = evaluated.filter((n) => n.overloaded).length;

  const cardPositions = new Map<string, { x: number; y: number; cx: number; cy: number; row: number; col: number }>();
  evaluated.forEach((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = SIM_PAD_X + col * (SIM_CARD_W + SIM_GAP_X);
    const y = SIM_TOP_Y + row * (SIM_CARD_H + SIM_GAP_Y);
    cardPositions.set(item.nodeId, {
      x,
      y,
      cx: x + SIM_CARD_W / 2,
      cy: y + SIM_CARD_H / 2,
      row,
      col,
    });
  });

  const validEdges = edges.filter(
    (edge) => cardPositions.has(edge.source) && cardPositions.has(edge.target) && edge.source !== edge.target,
  );

  // Track how many cross-row edges share the same row gap so their curves and labels stagger cleanly.
  const rowBandCounts = new Map<string, number>();

  return (
    <g data-surface="simulation">
      <defs>
        <marker
          id={SIM_ARROW_ID}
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
          id={SIM_ARROW_ACCENT_ID}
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

      <text
        x={SIM_PAD_X}
        y={34}
        fill="#38240D"
        fontSize={16}
        fontWeight={700}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {spec.title}
      </text>
      <text
        x={SIM_PAD_X}
        y={54}
        fill="#713600"
        fontSize={11.5}
        fontFamily="JetBrains Mono, ui-monospace, monospace"
      >
        {`mathjs live solver · ${evaluated.length} nodes · ${overloadedCount} overloaded`}
      </text>

      {validEdges.length > 0 && (
        <g data-layer="simulation-edges" pointerEvents="none">
          {validEdges.map((edge) => {
            const src = cardPositions.get(edge.source)!;
            const dst = cardPositions.get(edge.target)!;
            const sameRow = src.row === dst.row;
            const adjacentHorizontal = sameRow && Math.abs(src.col - dst.col) === 1;

            let startX: number;
            let startY: number;
            let endX: number;
            let endY: number;
            let d: string;
            let labelX: number;
            let labelY: number;

            if (adjacentHorizontal) {
              const goingRight = src.x < dst.x;
              startX = goingRight ? src.x + SIM_CARD_W : src.x;
              startY = src.cy;
              endX = goingRight ? dst.x : dst.x + SIM_CARD_W;
              endY = dst.cy;
              labelX = (startX + endX) / 2;
              labelY = startY;
              d = `M ${startX} ${startY} L ${endX} ${endY}`;
            } else {
              const goingDown = src.row <= dst.row;
              const bandKey = `${Math.min(src.row, dst.row)}-${Math.max(src.row, dst.row)}`;
              const bandIdx = rowBandCounts.get(bandKey) ?? 0;
              rowBandCounts.set(bandKey, bandIdx + 1);
              const stagger = ((bandIdx % 3) - 1) * 14;

              startX = src.cx + stagger * 0.6;
              startY = goingDown ? src.y + SIM_CARD_H : src.y;
              endX = dst.cx + stagger * 0.6;
              endY = goingDown ? dst.y : dst.y + SIM_CARD_H;
              const midY = (startY + endY) / 2 + stagger * 0.7;
              labelX = (startX + endX) / 2;
              labelY = midY;
              d = `M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}`;
            }

            const highlighted =
              edge.status === 'active' ||
              edge.status === 'warning' ||
              selectedSet.has(edge.source) ||
              selectedSet.has(edge.target) ||
              hoveredNodeId === edge.source ||
              hoveredNodeId === edge.target;
            const rawLabel = edge.label?.trim() ?? '';
            const maxChars = adjacentHorizontal ? 11 : 18;
            const displayLabel =
              rawLabel.length > maxChars ? `${rawLabel.slice(0, maxChars - 1)}…` : rawLabel;
            const pillW = displayLabel
              ? Math.min(adjacentHorizontal ? SIM_GAP_X - 14 : 132, Math.max(38, displayLabel.length * 6.1 + 14))
              : 0;

            return (
              <g key={edge.id} data-sim-edge-id={edge.id}>
                {rawLabel && <title>{rawLabel}</title>}
                <path
                  d={d}
                  fill="none"
                  stroke={highlighted ? '#C05800' : '#713600'}
                  strokeWidth={highlighted ? 2.2 : 1.6}
                  strokeOpacity={highlighted ? 0.95 : 0.65}
                  strokeDasharray={edge.dashed ? '6 4' : undefined}
                  markerEnd={`url(#${highlighted ? SIM_ARROW_ACCENT_ID : SIM_ARROW_ID})`}
                />
                {displayLabel && (
                  <g transform={`translate(${labelX}, ${labelY})`}>
                    <rect
                      x={-pillW / 2}
                      y={-9}
                      width={pillW}
                      height={18}
                      rx={9}
                      fill="#38240D"
                    />
                    <text
                      x={0}
                      y={3}
                      textAnchor="middle"
                      fill="#FDFBD4"
                      fontSize={9}
                      fontWeight={500}
                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                    >
                      {displayLabel}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      )}

      {evaluated.length === 0 ? (
        <g>
          <rect
            x={SIM_PAD_X}
            y={SIM_TOP_Y}
            width={420}
            height={88}
            rx={16}
            fill="#FFFFFF"
            stroke="#713600"
            strokeWidth={1.3}
            strokeDasharray="5 4"
          />
          <text x={SIM_PAD_X + 20} y={SIM_TOP_Y + 48} fill="#713600" fontSize={12.5} fontFamily="Inter, sans-serif">
            Add nodes or specify simulation formulas in payload.config.
          </text>
        </g>
      ) : (
        evaluated.map((item) => {
          const pos = cardPositions.get(item.nodeId)!;
          const x = pos.x;
          const y = pos.y;
          const isSelected = selectedSet.has(item.nodeId);
          const isHovered = hoveredNodeId === item.nodeId;
          const fillRatio = Math.min(1, Math.max(0.03, item.utilization));
          const pctText = `${Math.round(item.utilization * 100)}%`;

          return (
            <motion.g
              key={item.nodeId}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 240, damping: 24 }}
              data-node-id={item.nodeId}
              style={{ cursor: 'pointer', userSelect: 'none' }}
              onMouseEnter={() => onHoverNode(item.nodeId)}
              onMouseLeave={() => onHoverNode(null)}
              onClick={(e) => {
                e.stopPropagation();
                onSelectNode(item.nodeId, e.shiftKey || e.metaKey || e.ctrlKey);
              }}
            >
              {item.overloaded && (
                <motion.rect
                  x={x - 6}
                  y={y - 6}
                  width={SIM_CARD_W + 12}
                  height={SIM_CARD_H + 12}
                  rx={22}
                  fill="rgba(192, 88, 0, 0.08)"
                  stroke="#C05800"
                  strokeWidth={2}
                  animate={{ strokeOpacity: [0.3, 0.95, 0.3] }}
                  transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                  pointerEvents="none"
                />
              )}

              <rect
                x={x}
                y={y + 3}
                width={SIM_CARD_W}
                height={SIM_CARD_H}
                rx={16}
                fill="#38240D"
                fillOpacity={0.07}
              />

              <rect
                x={x}
                y={y}
                width={SIM_CARD_W}
                height={SIM_CARD_H}
                rx={16}
                fill="#FFFFFF"
                stroke={isSelected || isHovered || item.overloaded ? '#C05800' : '#713600'}
                strokeWidth={isSelected || isHovered || item.overloaded ? 2.4 : 1.4}
              />

              <text
                x={x + 14}
                y={y + 24}
                fill="#38240D"
                fontSize={13.5}
                fontWeight={600}
                fontFamily="Inter, system-ui, sans-serif"
              >
                {item.label.length > 22 ? `${item.label.slice(0, 21)}…` : item.label}
              </text>

              <circle
                cx={x + SIM_CARD_W - 16}
                cy={y + 20}
                r={4.5}
                fill={item.overloaded ? '#C05800' : '#38240D'}
              />

              <text
                x={x + 14}
                y={y + 42}
                fill="#713600"
                fontSize={10.5}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {`= ${item.formula}`.slice(0, 26)}
              </text>

              <rect
                x={x + 14}
                y={y + 56}
                width={SIM_CARD_W - 28}
                height={10}
                rx={5}
                fill="#F4EFE4"
              />
              <rect
                x={x + 14}
                y={y + 56}
                width={Math.round((SIM_CARD_W - 28) * fillRatio)}
                height={10}
                rx={5}
                fill={item.overloaded ? '#C05800' : '#713600'}
              />

              <text
                x={x + 14}
                y={y + 84}
                fill="#38240D"
                fontSize={12}
                fontWeight={700}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {item.error ? `ERR: ${item.error.slice(0, 18)}` : `${item.computedLoad} / ${item.capacity} ${item.unit}`}
              </text>

              <text
                x={x + SIM_CARD_W - 14}
                y={y + 101}
                textAnchor="end"
                fill={item.overloaded ? '#C05800' : '#713600'}
                fontSize={10.5}
                fontWeight={700}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {item.overloaded ? `OVERLOAD ${pctText}` : `LOAD ${pctText}`}
              </text>
            </motion.g>
          );
        })
      )}

      {totalWidth > 0 && evaluated.length > 1 && (
        <line
          x1={SIM_PAD_X}
          y1={62}
          x2={totalWidth - SIM_PAD_X}
          y2={62}
          stroke="#713600"
          strokeOpacity={0.18}
          strokeWidth={1}
        />
      )}
    </g>
  );
}

/**
 * Interactive variable slider HUD rendered outside `<svg>` so SVG exports stay pure.
 */
export function SimulationHudControls({
  spec,
  values,
  onChangeValue,
  onReset,
}: SimulationHudProps) {
  return (
    <div
      data-surface-hud="simulation"
      className="pointer-events-auto flex flex-wrap items-center gap-3 px-3.5 py-2 m3-card shadow-md"
      style={{
        background: 'rgba(255, 255, 255, 0.96)',
        border: '1px solid rgba(113, 54, 0, 0.16)',
        backdropFilter: 'blur(8px)',
      }}
    >
      {spec.variables.map((variable) => {
        const current = values[variable.id] ?? variable.value;
        return (
          <label key={variable.id} className="flex flex-col gap-0.5 min-w-[138px]">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-espresso">{variable.label}</span>
              <span className="font-mono font-semibold text-amberInk">
                {Number(current.toFixed(2))} {variable.unit}
              </span>
            </div>
            <input
              type="range"
              min={variable.min}
              max={variable.max}
              step={variable.step}
              value={current}
              onChange={(e) => onChangeValue(variable.id, Number(e.target.value))}
              className="accent-[#C05800] cursor-pointer h-1.5"
            />
          </label>
        );
      })}
      <button
        type="button"
        onClick={onReset}
        className="px-2.5 py-1 text-[11px] font-medium m3-pill"
        style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
      >
        Reset Vars
      </button>
    </div>
  );
}
