'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  MessageCircleQuestion,
  MessageSquareText,
  Pencil,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { FloatingBarPosition, NodeActionKind } from '@/lib/nodeChips';
import type { SceneNode } from '@/types/scene';

export interface FloatingActionBarProps {
  node: SceneNode;
  position: FloatingBarPosition | null;
  hasSurfaceHud?: boolean;
  disabled?: boolean;
  onAction: (action: NodeActionKind, node: SceneNode) => void;
  onRenameNode?: (nodeId: string, nextLabel: string) => void;
  onDeleteNode?: (nodeId: string) => void;
  onClearSelection: () => void;
}

interface ActionSpec {
  id: NodeActionKind;
  label: string;
  icon: ReactNode;
}

const NODE_ACTION_ITEMS: readonly ActionSpec[] = [
  { id: 'explain', label: 'Explain', icon: <MessageSquareText className="w-3 h-3 text-cocoa" /> },
  { id: 'expand', label: 'Expand', icon: <Sparkles className="w-3 h-3 text-cocoa" /> },
  { id: 'critique', label: 'Critique', icon: <Wand2 className="w-3 h-3 text-amberInk" /> },
  { id: 'ask', label: 'Ask', icon: <MessageCircleQuestion className="w-3 h-3 text-cream" /> },
];

/**
 * Floating Material 3 contextual action pill anchored to the active canvas node.
 * Kept strictly outside `<svg>` so SVG exports remain pure vectors.
 */
export function FloatingActionBar({
  node,
  position,
  hasSurfaceHud = false,
  disabled = false,
  onAction,
  onRenameNode,
  onDeleteNode,
  onClearSelection,
}: FloatingActionBarProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftLabel, setDraftLabel] = useState(node.label);

  useEffect(() => {
    setIsRenaming(false);
    setDraftLabel(node.label);
  }, [node.id, node.label]);

  const commitRename = () => {
    const trimmed = draftLabel.trim();
    if (trimmed.length > 0 && trimmed !== node.label) {
      onRenameNode?.(node.id, trimmed);
    }
    setIsRenaming(false);
  };

  const inlinePosStyle = position
    ? {
        left: `${position.left}px`,
        top: `${position.top}px`,
      }
    : undefined;
  const fallbackBottomClass = hasSurfaceHud ? 'bottom-32' : 'bottom-16';

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: position?.placement === 'below' ? -4 : 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 280, damping: 26 }}
      data-node-action-bar={node.id}
      className={
        position
          ? 'pointer-events-auto absolute z-20 flex flex-wrap items-center gap-1 px-2.5 py-1.5 m3-pill shadow-md max-w-[calc(100%-24px)]'
          : `pointer-events-auto absolute ${fallbackBottomClass} left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-1 px-2.5 py-1.5 m3-pill shadow-md max-w-[calc(100%-24px)]`
      }
      style={{
        ...inlinePosStyle,
        background: 'rgba(255, 255, 255, 0.96)',
        border: '1px solid rgba(113, 54, 0, 0.18)',
        backdropFilter: 'blur(8px)',
      }}
    >
      {isRenaming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            commitRename();
          }}
          className="inline-flex items-center gap-1"
        >
          <input
            type="text"
            autoFocus
            value={draftLabel}
            onChange={(e) => setDraftLabel(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                setDraftLabel(node.label);
                setIsRenaming(false);
              }
            }}
            aria-label={`Rename ${node.label}`}
            className="px-2 py-0.5 text-[11px] font-mono font-semibold m3-pill w-28 focus:outline-none"
            style={{
              background: 'var(--amber-soft)',
              color: 'var(--espresso)',
              border: '1px solid rgba(192, 88, 0, 0.45)',
            }}
          />
          <button
            type="submit"
            aria-label={`Save name for ${node.label}`}
            className="w-6 h-6 m3-pill inline-flex items-center justify-center transition-opacity hover:opacity-80"
            style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
          >
            <Check className="w-3 h-3" />
          </button>
        </form>
      ) : (
        <span
          className="px-2 py-0.5 text-[11px] font-mono font-semibold m3-pill truncate max-w-[120px]"
          style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
          title={node.label}
        >
          {node.label}
        </span>
      )}

      {NODE_ACTION_ITEMS.map((item) => {
        const isAsk = item.id === 'ask';
        return (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              onAction(item.id, node);
            }}
            className="px-2.5 py-1 text-xs font-medium m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-85 disabled:opacity-50"
            style={
              isAsk
                ? { background: 'var(--espresso)', color: 'var(--cream)' }
                : { background: 'var(--tonal)', color: 'var(--espresso)' }
            }
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}

      {onRenameNode && !isRenaming && (
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            setDraftLabel(node.label);
            setIsRenaming(true);
          }}
          aria-label={`Rename node ${node.label}`}
          title="Rename node"
          className="w-6 h-6 m3-pill inline-flex items-center justify-center transition-opacity hover:opacity-80 disabled:opacity-50"
          style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
        >
          <Pencil className="w-3 h-3" />
        </button>
      )}

      {onDeleteNode && (
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onDeleteNode(node.id);
          }}
          aria-label={`Delete node ${node.label}`}
          title="Delete node"
          className="w-6 h-6 m3-pill inline-flex items-center justify-center transition-opacity hover:opacity-80 disabled:opacity-50"
          style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClearSelection();
        }}
        aria-label={`Clear selection for ${node.label}`}
        className="w-6 h-6 m3-pill inline-flex items-center justify-center transition-opacity hover:opacity-75"
        style={{ color: 'var(--cocoa)' }}
      >
        <X className="w-3 h-3" />
      </button>
    </motion.div>
  );
}

export default FloatingActionBar;
