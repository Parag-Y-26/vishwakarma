'use client';

import type { NodeStatus } from '@/types/scene';

const CHIP_STATUS_DOT_COLORS: Record<NodeStatus, string> = {
  normal: '#713600',
  active: '#C05800',
  warning: '#C05800',
  done: '#38240D',
};

export interface NodeChipProps {
  nodeId: string;
  label: string;
  status?: NodeStatus;
  subtitle?: string;
  selected?: boolean;
  hovered?: boolean;
  inline?: boolean;
  onHoverChange?: (nodeId: string | null) => void;
  onClick?: (nodeId: string) => void;
}

/**
 * Interactive Chocolate Truffle `[Node Chip]` pill shared between inline chat messages
 * and the scene inspector bar for bidirectional hover pulsing and click-to-fly-to camera focus.
 */
export function NodeChip({
  nodeId,
  label,
  status = 'normal',
  subtitle,
  selected = false,
  hovered = false,
  inline = false,
  onHoverChange,
  onClick,
}: NodeChipProps) {
  const dotColor = selected ? 'var(--cream)' : CHIP_STATUS_DOT_COLORS[status];

  return (
    <button
      type="button"
      data-node-chip={nodeId}
      aria-pressed={selected}
      title={subtitle ? `${label} — ${subtitle}` : `Fly to ${label} (${nodeId})`}
      onMouseEnter={() => onHoverChange?.(nodeId)}
      onMouseLeave={() => onHoverChange?.(null)}
      onFocus={() => onHoverChange?.(nodeId)}
      onBlur={() => onHoverChange?.(null)}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(nodeId);
      }}
      className={[
        'm3-pill inline-flex items-center gap-1.5 font-medium transition-all align-baseline',
        inline ? 'px-2 py-0.5 mx-0.5 text-[11.5px] leading-tight' : 'px-2.5 py-1 text-[11px]',
        hovered && !selected ? 'ring-2 ring-[#C05800]/35 scale-[1.02]' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        selected
          ? {
              background: 'var(--espresso)',
              color: 'var(--cream)',
              border: '1px solid var(--espresso)',
            }
          : hovered
            ? {
                background: 'var(--amber-soft)',
                color: 'var(--espresso)',
                border: '1px solid var(--amber)',
              }
            : {
                background: 'var(--tonal)',
                color: 'var(--espresso)',
                border: '1px solid rgba(113, 54, 0, 0.14)',
              }
      }
    >
      <span
        className={[
          'w-2 h-2 rounded-full shrink-0',
          hovered ? 'animate-pulse' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ background: dotColor }}
      />
      <span className="truncate max-w-[160px]">{label}</span>
    </button>
  );
}

export default NodeChip;
