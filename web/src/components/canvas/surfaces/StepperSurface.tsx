'use client';

import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import type { StepperFrame, StepperSpec } from '@/engine/surfaces/stepperEngine';

export interface StepperSvgProps {
  spec: StepperSpec;
  frame: StepperFrame;
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
}

export interface StepperHudProps {
  spec: StepperSpec;
  frameIndex: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
}

const CELL_W = 92;
const CELL_H = 64;
const CELL_GAP = 10;

/**
 * Pure-SVG Stepper trace showing animated array/state cells, pointer badges,
 * and synchronized execution code trace lines.
 */
export function StepperSvgLayer({
  spec,
  frame,
  selectedNodeIds,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
}: StepperSvgProps) {
  const selectedSet = new Set(selectedNodeIds);
  const startX = 28;
  const cellsY = 98;
  const cellsRowWidth = Math.max(460, frame.cells.length * (CELL_W + CELL_GAP) - CELL_GAP);
  const svgWidth = Math.max(660, cellsRowWidth + startX * 2);
  const codeTopY = cellsY + CELL_H + 56;

  return (
    <g data-surface="stepper">
      <text
        x={startX}
        y={34}
        fill="#38240D"
        fontSize={16}
        fontWeight={700}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {spec.title}
      </text>
      <text
        x={startX}
        y={54}
        fill="#713600"
        fontSize={12}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {`${frame.title}${frame.description ? ` — ${frame.description.slice(0, 74)}` : ''}`}
      </text>

      {/* Array / State Cells */}
      {frame.cells.map((cell, idx) => {
        const cx = startX + idx * (CELL_W + CELL_GAP);
        const linked = cell.linkedNodeId;
        const isSelected = linked ? selectedSet.has(linked) : false;
        const isHovered = linked ? hoveredNodeId === linked : false;
        const active = cell.highlighted || isSelected || isHovered;

        return (
          <motion.g
            key={cell.id}
            animate={{ y: active ? -4 : 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            style={{ cursor: linked ? 'pointer' : 'default', userSelect: 'none' }}
            onMouseEnter={() => linked && onHoverNode(linked)}
            onMouseLeave={() => linked && onHoverNode(null)}
            onClick={(e) => {
              if (!linked) return;
              e.stopPropagation();
              onSelectNode(linked, e.shiftKey || e.metaKey || e.ctrlKey);
            }}
          >
            <rect
              x={cx}
              y={cellsY}
              width={CELL_W}
              height={CELL_H}
              rx={12}
              fill={active ? '#FFF9EC' : '#FFFFFF'}
              stroke={active ? '#C05800' : '#713600'}
              strokeWidth={active ? 2.4 : 1.3}
            />
            <text
              x={cx + CELL_W / 2}
              y={cellsY + 20}
              textAnchor="middle"
              fill="#713600"
              fontSize={10}
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {cell.label.slice(0, 11)}
            </text>
            <text
              x={cx + CELL_W / 2}
              y={cellsY + 45}
              textAnchor="middle"
              fill="#38240D"
              fontSize={13.5}
              fontWeight={700}
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {cell.value.slice(0, 10)}
            </text>
          </motion.g>
        );
      })}

      {/* Pointer Badges */}
      {frame.pointers.map((ptr, pIdx) => {
        const clampedIdx = Math.min(Math.max(0, ptr.index), Math.max(0, frame.cells.length - 1));
        const targetX = startX + clampedIdx * (CELL_W + CELL_GAP) + CELL_W / 2;
        const badgeY = cellsY + CELL_H + 16 + pIdx * 18;
        const color = ptr.color ?? '#C05800';

        return (
          <motion.g
            key={ptr.name}
            initial={{ x: targetX }}
            animate={{ x: targetX }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
          >
            <rect x={-28} y={badgeY} width={56} height={16} rx={8} fill={color} />
            <text
              x={0}
              y={badgeY + 11.5}
              textAnchor="middle"
              fill="#FDFBD4"
              fontSize={9.5}
              fontWeight={700}
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {`↑ ${ptr.name}`}
            </text>
          </motion.g>
        );
      })}

      {/* Synchronized Code Trace */}
      <g>
        <rect
          x={startX}
          y={codeTopY}
          width={svgWidth - startX * 2}
          height={spec.codeLines.length * 22 + 24}
          rx={14}
          fill="#FFFFFF"
          stroke="#713600"
          strokeOpacity={0.22}
        />
        {spec.codeLines.map((lineText, idx) => {
          const lineNo = idx + 1;
          const isCurrent = lineNo === frame.activeLine;
          const ly = codeTopY + 14 + idx * 22;
          return (
            <g key={`code-${lineNo}`}>
              {isCurrent && (
                <rect
                  x={startX + 6}
                  y={ly - 3}
                  width={svgWidth - startX * 2 - 12}
                  height={20}
                  rx={6}
                  fill="rgba(192, 88, 0, 0.14)"
                />
              )}
              <text
                x={startX + 18}
                y={ly + 11}
                fill={isCurrent ? '#C05800' : '#713600'}
                fontSize={10.5}
                fontWeight={isCurrent ? 700 : 400}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {String(lineNo).padStart(2, '0')}
              </text>
              <text
                x={startX + 46}
                y={ly + 11}
                fill="#38240D"
                fontSize={11.5}
                fontWeight={isCurrent ? 600 : 400}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {lineText}
              </text>
            </g>
          );
        })}
      </g>
    </g>
  );
}

/**
 * Interactive Play / Prev / Next scrubber and live variable pills outside `<svg>`.
 */
export function StepperHudControls({
  spec,
  frameIndex,
  isPlaying,
  onTogglePlay,
  onStep,
}: StepperHudProps) {
  const frame = spec.frames[frameIndex];
  return (
    <div
      data-surface-hud="stepper"
      className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1.5 m3-pill shadow-md"
      style={{
        background: 'rgba(255, 255, 255, 0.96)',
        border: '1px solid rgba(113, 54, 0, 0.18)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <button
        type="button"
        onClick={() => onStep(-1)}
        disabled={frameIndex <= 0}
        className="px-2 py-1 text-xs font-medium m3-pill inline-flex items-center gap-0.5 disabled:opacity-40"
        style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
      >
        <ChevronLeft className="w-3.5 h-3.5" />
        <span>Prev</span>
      </button>
      <button
        type="button"
        onClick={onTogglePlay}
        className="px-3 py-1 text-xs font-semibold m3-pill inline-flex items-center gap-1"
        style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
      >
        {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        <span>{isPlaying ? 'Pause' : 'Play'}</span>
      </button>
      <button
        type="button"
        onClick={() => onStep(1)}
        disabled={frameIndex >= spec.frames.length - 1}
        className="px-2 py-1 text-xs font-medium m3-pill inline-flex items-center gap-0.5 disabled:opacity-40"
        style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
      >
        <span>Next</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
      <span className="font-mono text-[11px] font-semibold text-cocoa px-1">
        Step {frameIndex + 1}/{spec.frames.length}
      </span>
      {frame?.variables.slice(0, 3).map((v) => (
        <span
          key={v.name}
          className="px-2 py-0.5 text-[10.5px] font-mono m3-pill"
          style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
        >
          {v.name}={v.value}
        </span>
      ))}
    </div>
  );
}
