'use client';

import { GitBranch } from 'lucide-react';

export interface TurnDiffPillProps {
  turnIndex: number;
  isCurrentTurn: boolean;
  diffSummary?: string;
  forking?: boolean;
  disabled?: boolean;
  onScrub: (turnIndex: number) => void;
  onFork: (turnIndex: number) => void;
}

/**
 * Turn replay badge with optional scene diff summary and "Fork" session trigger.
 */
export function TurnDiffPill({
  turnIndex,
  isCurrentTurn,
  diffSummary,
  forking = false,
  disabled = false,
  onScrub,
  onFork,
}: TurnDiffPillProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-1">
      <button
        type="button"
        onClick={() => onScrub(turnIndex)}
        className="px-2.5 py-0.5 text-[11px] font-mono font-semibold m3-pill transition-colors"
        style={
          isCurrentTurn
            ? { background: 'var(--espresso)', color: 'var(--cream)' }
            : { background: 'var(--tonal)', color: 'var(--espresso)' }
        }
      >
        Turn {turnIndex}
      </button>

      {diffSummary && (
        <span
          className="px-2.5 py-0.5 text-[11px] font-mono font-medium m3-pill"
          style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
        >
          {diffSummary}
        </span>
      )}

      <button
        type="button"
        disabled={disabled || forking}
        onClick={() => onFork(turnIndex)}
        aria-label={`Fork from Turn ${turnIndex}`}
        title={`Fork session from Turn ${turnIndex}`}
        className="px-2 py-0.5 text-[11px] font-medium m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-85 disabled:opacity-50"
        style={{
          background: '#FFFFFF',
          color: 'var(--cocoa)',
          border: '1px solid rgba(113, 54, 0, 0.2)',
        }}
      >
        <GitBranch className="w-3 h-3" />
        <span>{forking ? 'Forking…' : 'Fork'}</span>
      </button>
    </div>
  );
}

export default TurnDiffPill;
