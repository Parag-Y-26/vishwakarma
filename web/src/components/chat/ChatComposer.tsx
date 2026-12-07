'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ImagePlus, Send, Square, X } from 'lucide-react';
import {
  SlashCommandMenu,
  filterSlashCommands,
  type SlashCommandOption,
} from './SlashCommandMenu';

export interface ChatComposerHandle {
  focus: () => void;
  setDraft: (text: string) => void;
  consumeDraft: () => string;
}

interface ChatComposerProps {
  placeholder: string;
  isSending: boolean;
  isTracing: boolean;
  pendingImage: boolean;
  selectedLayerId: string | null;
  focusedNode: { id: string; label: string } | undefined;
  pendingManualEditsCount: number;
  onClearManualEdits: () => void;
  onClearPendingImage: () => void;
  onClearFocusedNode: () => void;
  onClearSelectedLayer: () => void;
  onImagePick: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  onCancelLive: () => void;
  onSlashCommand: (option: SlashCommandOption) => void;
  onSubmit: (trimmedText: string) => void;
}

/**
 * Isolated chat composer owning its own draft `input` state so keystrokes never
 * re-render the parent message history or canvas stage.
 */
export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(
  function ChatComposer(
    {
      placeholder,
      isSending,
      isTracing,
      pendingImage,
      selectedLayerId,
      focusedNode,
      pendingManualEditsCount,
      onClearManualEdits,
      onClearPendingImage,
      onClearFocusedNode,
      onClearSelectedLayer,
      onImagePick,
      onPaste,
      onCancelLive,
      onSlashCommand,
      onSubmit,
    },
    ref,
  ) {
    const [input, setInput] = useState('');
    const [slashDismissed, setSlashDismissed] = useState(false);
    const [activeSlashIdx, setActiveSlashIdx] = useState(0);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    useImperativeHandle(ref, () => ({
      focus: () => textareaRef.current?.focus(),
      setDraft: (text: string) => {
        setInput(text);
        setSlashDismissed(false);
        textareaRef.current?.focus();
      },
      consumeDraft: () => {
        const current = input;
        setInput('');
        setSlashDismissed(false);
        return current;
      },
    }));

    const slashMatches =
      !slashDismissed &&
      !isSending &&
      !isTracing &&
      input.startsWith('/') &&
      !input.includes(' ')
        ? filterSlashCommands(input)
        : [];
    const showSlashMenu = slashMatches.length > 0;

    useEffect(() => {
      setActiveSlashIdx(0);
    }, [input]);

    const handleTriggerSubmit = () => {
      if (isSending || isTracing) return;
      const trimmed = input.trim();
      if (!trimmed && !pendingImage) return;
      setInput('');
      setSlashDismissed(false);
      onSubmit(trimmed);
    };

    const handleSelectSlash = (option: SlashCommandOption) => {
      setInput('');
      setSlashDismissed(false);
      onSlashCommand(option);
    };

    return (
      <div className="p-3.5 pt-2 space-y-2">
        {showSlashMenu && (
          <SlashCommandMenu
            matches={slashMatches}
            activeIndex={activeSlashIdx}
            onSelect={handleSelectSlash}
          />
        )}

        {(pendingImage || selectedLayerId || focusedNode || pendingManualEditsCount > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {pendingManualEditsCount > 0 && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                style={{
                  background: 'var(--amber-soft)',
                  color: 'var(--amber)',
                  border: '1px solid rgba(192, 88, 0, 0.25)',
                }}
                title="Manual canvas edits will be synced on the next live AI turn"
              >
                <span>
                  {pendingManualEditsCount}{' '}
                  {pendingManualEditsCount === 1 ? 'manual edit' : 'manual edits'} queued
                </span>
                <button
                  type="button"
                  onClick={onClearManualEdits}
                  aria-label="Clear queued manual canvas edits"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {pendingImage && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
              >
                Image attached → Unlimited-SVG
                <button
                  type="button"
                  onClick={onClearPendingImage}
                  aria-label="Remove image"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {focusedNode && (
              <span
                data-focused-pin={focusedNode.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                style={{
                  background: 'var(--espresso)',
                  color: 'var(--cream)',
                }}
              >
                <span>Focused: {focusedNode.label}</span>
                <button
                  type="button"
                  onClick={onClearFocusedNode}
                  aria-label={`Clear focused node ${focusedNode.label}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedLayerId && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                style={{
                  background: 'var(--amber-soft)',
                  color: 'var(--amber)',
                  border: '1px solid rgba(192, 88, 0, 0.25)',
                }}
              >
                Focused: {selectedLayerId}
                <button
                  type="button"
                  onClick={onClearSelectedLayer}
                  aria-label="Clear focused layer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleTriggerSubmit();
          }}
          onPaste={onPaste}
          className="flex items-end gap-2 px-3 py-2 rounded-3xl"
          style={{
            background: 'var(--backdrop)',
            border: '1.5px solid rgba(113, 54, 0, 0.22)',
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={onImagePick}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-8 h-8 m3-pill flex items-center justify-center shrink-0 hover:opacity-80"
            style={{ background: 'var(--tonal)', color: 'var(--cocoa)' }}
            title="Upload image for baidu/Unlimited-SVG"
            aria-label="Upload image"
          >
            <ImagePlus className="w-4 h-4" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setSlashDismissed(false);
            }}
            onKeyDown={(e) => {
              if (showSlashMenu) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveSlashIdx((prev) => (prev + 1) % slashMatches.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveSlashIdx((prev) => (prev - 1 + slashMatches.length) % slashMatches.length);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSlashDismissed(true);
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  const selected = slashMatches[activeSlashIdx];
                  if (selected) handleSelectSlash(selected);
                  return;
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleTriggerSubmit();
              }
            }}
            placeholder={placeholder}
            className="flex-1 bg-transparent text-sm outline-none text-espresso resize-none max-h-32 py-1 leading-snug"
          />

          {isSending ? (
            <button
              type="button"
              onClick={onCancelLive}
              className="w-8 h-8 m3-pill flex items-center justify-center shrink-0 transition-transform active:scale-95"
              style={{ background: '#C05800', color: 'var(--cream)' }}
              title="Stop live dsh turn"
              aria-label="Stop response"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={isTracing}
              className="w-8 h-8 m3-pill flex items-center justify-center shrink-0 transition-transform active:scale-95 disabled:opacity-50"
              style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
              aria-label="Send message"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </form>
      </div>
    );
  },
);
