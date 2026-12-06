'use client';

import { motion } from 'motion/react';
import type {
  DecisionMatrixSpec,
  EvaluatedDecisionOption,
} from '@/engine/surfaces/decisionEngine';

export interface DecisionSvgProps {
  spec: DecisionMatrixSpec;
  options: EvaluatedDecisionOption[];
  plotBox: { x: number; y: number; width: number; height: number };
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
}

export interface DecisionHudProps {
  spec: DecisionMatrixSpec;
  weights: Record<string, number>;
  onChangeWeight: (criterionId: string, weight: number) => void;
}

/**
 * Pure-SVG `d3-scale` 2x2 Quadrant Decision Matrix with live spring-repositioned bubbles,
 * pulsing Winner Ring, and evidence-score ranking summary.
 */
export function DecisionSvgLayer({
  spec,
  options,
  plotBox,
  selectedNodeIds,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
}: DecisionSvgProps) {
  const selectedSet = new Set(selectedNodeIds);
  const midX = plotBox.x + plotBox.width / 2;
  const midY = plotBox.y + plotBox.height / 2;
  const listLeft = plotBox.x + plotBox.width + 24;

  const sorted = [...options].sort((a, b) => b.weightedScore - a.weightedScore);

  return (
    <g data-surface="decision">
      <text
        x={plotBox.x}
        y={34}
        fill="#38240D"
        fontSize={16}
        fontWeight={700}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {spec.title}
      </text>
      <text
        x={plotBox.x}
        y={52}
        fill="#713600"
        fontSize={11}
        fontFamily="JetBrains Mono, ui-monospace, monospace"
      >
        {`${spec.criteria.length} weighted criteria · ${spec.sources.length} citations`}
      </text>

      {/* 2x2 Quadrant Plot Box */}
      <rect
        x={plotBox.x}
        y={plotBox.y}
        width={plotBox.width}
        height={plotBox.height}
        rx={18}
        fill="#FFFFFF"
        stroke="#713600"
        strokeOpacity={0.28}
        strokeWidth={1.4}
      />

      {/* Top-right "Invest / Recommended" subtle warm tint */}
      <rect
        x={midX}
        y={plotBox.y}
        width={plotBox.width / 2}
        height={plotBox.height / 2}
        fill="rgba(192, 88, 0, 0.06)"
      />

      <line
        x1={midX}
        y1={plotBox.y + 8}
        x2={midX}
        y2={plotBox.y + plotBox.height - 8}
        stroke="#713600"
        strokeOpacity={0.32}
        strokeDasharray="5 4"
      />
      <line
        x1={plotBox.x + 8}
        y1={midY}
        x2={plotBox.x + plotBox.width - 8}
        y2={midY}
        stroke="#713600"
        strokeOpacity={0.32}
        strokeDasharray="5 4"
      />

      <text x={plotBox.x + 12} y={plotBox.y + 20} fill="#713600" fontSize={10} fontFamily="JetBrains Mono, monospace">
        Quick Wins
      </text>
      <text x={plotBox.x + plotBox.width - 12} y={plotBox.y + 20} textAnchor="end" fill="#C05800" fontSize={10} fontWeight={700} fontFamily="JetBrains Mono, monospace">
        Strong Lead
      </text>
      <text x={plotBox.x + 12} y={plotBox.y + plotBox.height - 10} fill="#713600" fontSize={10} fontFamily="JetBrains Mono, monospace">
        Defer
      </text>
      <text x={plotBox.x + plotBox.width - 12} y={plotBox.y + plotBox.height - 10} textAnchor="end" fill="#713600" fontSize={10} fontFamily="JetBrains Mono, monospace">
        Targeted Fit
      </text>

      {/* Axis labels */}
      <text
        x={midX}
        y={plotBox.y + plotBox.height + 22}
        textAnchor="middle"
        fill="#38240D"
        fontSize={11.5}
        fontWeight={600}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {`${spec.xAxisLabel} →`}
      </text>
      <text
        x={plotBox.x - 12}
        y={midY}
        textAnchor="middle"
        transform={`rotate(-90 ${plotBox.x - 12} ${midY})`}
        fill="#38240D"
        fontSize={11.5}
        fontWeight={600}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {`${spec.yAxisLabel} →`}
      </text>

      {/* Plotted Options */}
      {options.map((opt) => {
        const active = selectedSet.has(opt.id) || hoveredNodeId === opt.id;
        return (
          <motion.g
            key={opt.id}
            initial={{ x: opt.plotX, y: opt.plotY }}
            animate={{ x: opt.plotX, y: opt.plotY }}
            transition={{ type: 'spring', stiffness: 220, damping: 24 }}
            style={{ cursor: 'pointer', userSelect: 'none' }}
            onMouseEnter={() => onHoverNode(opt.id)}
            onMouseLeave={() => onHoverNode(null)}
            onClick={(e) => {
              e.stopPropagation();
              onSelectNode(opt.id, e.shiftKey || e.metaKey || e.ctrlKey);
            }}
          >
            {opt.isWinner && (
              <motion.circle
                cx={0}
                cy={0}
                r={26}
                fill="none"
                stroke="#C05800"
                strokeWidth={2.2}
                strokeDasharray="5 3"
                animate={{ scale: [1, 1.09, 1], strokeOpacity: [0.45, 0.95, 0.45] }}
                transition={{ duration: 1.7, repeat: Infinity, ease: 'easeInOut' }}
              />
            )}
            <circle
              cx={0}
              cy={0}
              r={opt.isWinner ? 17 : 13}
              fill={opt.isWinner || active ? '#C05800' : '#38240D'}
              stroke="#FDFBD4"
              strokeWidth={2}
            />
            <text
              x={0}
              y={4}
              textAnchor="middle"
              fill="#FDFBD4"
              fontSize={10}
              fontWeight={700}
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {opt.weightedScore.toFixed(1)}
            </text>
            <text
              x={0}
              y={-22}
              textAnchor="middle"
              fill="#38240D"
              fontSize={11}
              fontWeight={opt.isWinner ? 700 : 600}
              fontFamily="Inter, system-ui, sans-serif"
            >
              {opt.label.slice(0, 18)}
            </text>
          </motion.g>
        );
      })}

      {/* Right Score Ranking & Winner Panel */}
      <g>
        <text
          x={listLeft}
          y={plotBox.y + 14}
          fill="#38240D"
          fontSize={12.5}
          fontWeight={700}
          fontFamily="Inter, system-ui, sans-serif"
        >
          Weighted Ranking
        </text>
        {sorted.map((opt, idx) => {
          const ry = plotBox.y + 28 + idx * 54;
          const active = selectedSet.has(opt.id) || hoveredNodeId === opt.id;
          return (
            <g
              key={`rank-${opt.id}`}
              style={{ cursor: 'pointer', userSelect: 'none' }}
              onMouseEnter={() => onHoverNode(opt.id)}
              onMouseLeave={() => onHoverNode(null)}
              onClick={(e) => {
                e.stopPropagation();
                onSelectNode(opt.id, e.shiftKey || e.metaKey || e.ctrlKey);
              }}
            >
              <rect
                x={listLeft}
                y={ry}
                width={210}
                height={44}
                rx={12}
                fill={opt.isWinner ? '#FFF8EB' : '#FFFFFF'}
                stroke={opt.isWinner || active ? '#C05800' : '#713600'}
                strokeWidth={opt.isWinner || active ? 2 : 1.1}
              />
              <text
                x={listLeft + 12}
                y={ry + 18}
                fill="#38240D"
                fontSize={12}
                fontWeight={600}
                fontFamily="Inter, system-ui, sans-serif"
              >
                {`${idx + 1}. ${opt.label.slice(0, 18)}`}
              </text>
              <text
                x={listLeft + 12}
                y={ry + 34}
                fill={opt.isWinner ? '#C05800' : '#713600'}
                fontSize={10.5}
                fontWeight={600}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {`${opt.isWinner ? 'WINNER · ' : ''}${opt.weightedScore.toFixed(2)} / 10`}
              </text>
            </g>
          );
        })}
      </g>
    </g>
  );
}

/**
 * Interactive criterion priority weight sliders outside `<svg>`.
 */
export function DecisionHudControls({
  spec,
  weights,
  onChangeWeight,
}: DecisionHudProps) {
  return (
    <div
      data-surface-hud="decision"
      className="pointer-events-auto flex flex-wrap items-center gap-3 px-3.5 py-2 m3-card shadow-md"
      style={{
        background: 'rgba(255, 255, 255, 0.96)',
        border: '1px solid rgba(113, 54, 0, 0.16)',
        backdropFilter: 'blur(8px)',
      }}
    >
      {spec.criteria.map((crit) => {
        const val = weights[crit.id] ?? crit.weight;
        return (
          <label key={crit.id} className="flex flex-col gap-0.5 min-w-[130px]">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-espresso truncate max-w-[96px]">{crit.label}</span>
              <span className="font-mono font-semibold text-amberInk">
                {Math.round(val * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={val}
              onChange={(e) => onChangeWeight(crit.id, Number(e.target.value))}
              className="accent-[#C05800] cursor-pointer h-1.5"
            />
          </label>
        );
      })}
    </div>
  );
}
