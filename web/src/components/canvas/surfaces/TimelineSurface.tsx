'use client';

import type {
  EvaluatedTimelineTask,
  TimelineSceneResult,
} from '@/engine/surfaces/timelineEngine';
import type { NodeStatus } from '@/types/scene';

export interface TimelineSvgProps {
  scene: TimelineSceneResult;
  tasks: EvaluatedTimelineTask[];
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onHoverNode: (nodeId: string | null) => void;
  onToggleTaskStatus: (taskId: string, current: NodeStatus) => void;
}

export interface TimelineHudProps {
  downstreamRiskCount: number;
  hasOverrides: boolean;
  onResetStatuses: () => void;
}

const STATUS_BAR_FILL: Record<NodeStatus, string> = {
  done: '#38240D',
  active: '#713600',
  warning: '#C05800',
  normal: '#8D5B32',
};

/**
 * Pure-SVG dependency Gantt Timeline with click-to-toggle milestone status
 * and automatic burnt-amber downstream risk propagation rings.
 */
export function TimelineSvgLayer({
  scene,
  tasks,
  selectedNodeIds,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
  onToggleTaskStatus,
}: TimelineSvgProps) {
  const selectedSet = new Set(selectedNodeIds);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const barHeight = 28;

  return (
    <g data-surface="timeline">
      <text
        x={20}
        y={32}
        fill="#38240D"
        fontSize={16}
        fontWeight={700}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {scene.title}
      </text>
      <text
        x={20}
        y={50}
        fill="#713600"
        fontSize={11}
        fontFamily="JetBrains Mono, ui-monospace, monospace"
      >
        Click any milestone bar to cycle status (Normal → Active → Risk → Done)
      </text>

      <rect
        x={12}
        y={60}
        width={scene.chartWidth}
        height={scene.chartHeight - 54}
        rx={18}
        fill="#FFFFFF"
        stroke="#713600"
        strokeOpacity={0.2}
      />

      {/* Week Gridlines */}
      {scene.weekTicks.map((tick) => (
        <g key={`wk-${tick.week}`}>
          <line
            x1={tick.x}
            y1={76}
            x2={tick.x}
            y2={scene.chartHeight - 10}
            stroke="#713600"
            strokeOpacity={0.12}
            strokeDasharray="4 4"
          />
          <text
            x={tick.x}
            y={74}
            textAnchor="middle"
            fill="#713600"
            fontSize={10}
            fontWeight={600}
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            {`W${tick.week}`}
          </text>
        </g>
      ))}

      {/* Prerequisite Dependency Connectors */}
      {tasks.map((task) =>
        task.dependsOn.map((depId) => {
          const parent = byId.get(depId);
          if (!parent) return null;
          const x1 = parent.barX + parent.barWidth;
          const y1 = parent.rowY + barHeight / 2;
          const x2 = task.barX;
          const y2 = task.rowY + barHeight / 2;
          const midX = x1 + (x2 - x1) / 2;
          const isRisk = task.atDownstreamRisk || parent.effectiveStatus === 'warning';

          return (
            <path
              key={`dep-${depId}-${task.id}`}
              d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
              fill="none"
              stroke={isRisk ? '#C05800' : '#713600'}
              strokeOpacity={isRisk ? 0.85 : 0.35}
              strokeWidth={isRisk ? 2 : 1.4}
              strokeDasharray={isRisk ? '4 3' : undefined}
            />
          );
        }),
      )}

      {/* Milestone Rows & Clickable Bars */}
      {tasks.map((task) => {
        const linked = task.linkedNodeId;
        const active =
          (linked && (selectedSet.has(linked) || hoveredNodeId === linked)) ||
          task.atDownstreamRisk;

        return (
          <g
            key={task.id}
            style={{ cursor: 'pointer', userSelect: 'none' }}
            onMouseEnter={() => linked && onHoverNode(linked)}
            onMouseLeave={() => linked && onHoverNode(null)}
            onClick={(e) => {
              e.stopPropagation();
              onToggleTaskStatus(task.id, task.effectiveStatus);
              if (linked) {
                onSelectNode(linked, e.shiftKey || e.metaKey || e.ctrlKey);
              }
            }}
          >
            <text
              x={24}
              y={task.rowY + 18}
              fill={active ? '#C05800' : '#38240D'}
              fontSize={12}
              fontWeight={600}
              fontFamily="Inter, system-ui, sans-serif"
            >
              {task.label.slice(0, 22)}
            </text>

            {task.atDownstreamRisk && (
              <rect
                x={task.barX - 4}
                y={task.rowY - 4}
                width={task.barWidth + 8}
                height={barHeight + 8}
                rx={12}
                fill="rgba(192, 88, 0, 0.1)"
                stroke="#C05800"
                strokeWidth={1.8}
                strokeDasharray="5 3"
              />
            )}

            <rect
              x={task.barX}
              y={task.rowY}
              width={task.barWidth}
              height={barHeight}
              rx={9}
              fill={STATUS_BAR_FILL[task.effectiveStatus]}
              stroke={active ? '#C05800' : 'none'}
              strokeWidth={active ? 2 : 0}
            />

            <text
              x={task.barX + 10}
              y={task.rowY + 18}
              fill="#FDFBD4"
              fontSize={10.5}
              fontWeight={700}
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {task.atDownstreamRisk
                ? `AT RISK (${task.effectiveStatus})`
                : task.effectiveStatus.toUpperCase()}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/**
 * Downstream risk propagation summary & reset controls outside `<svg>`.
 */
export function TimelineHudControls({
  downstreamRiskCount,
  hasOverrides,
  onResetStatuses,
}: TimelineHudProps) {
  return (
    <div
      data-surface-hud="timeline"
      className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1.5 m3-pill shadow-md"
      style={{
        background: 'rgba(255, 255, 255, 0.96)',
        border: '1px solid rgba(113, 54, 0, 0.18)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <span
        className="px-2.5 py-0.5 text-[11px] font-mono font-semibold m3-pill"
        style={
          downstreamRiskCount > 0
            ? { background: '#C05800', color: '#FDFBD4' }
            : { background: 'var(--tonal)', color: 'var(--espresso)' }
        }
      >
        Downstream Risks: {downstreamRiskCount}
      </span>
      {hasOverrides && (
        <button
          type="button"
          onClick={onResetStatuses}
          className="px-2.5 py-1 text-[11px] font-medium m3-pill"
          style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
        >
          Reset Milestones
        </button>
      )}
    </div>
  );
}
