'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AlertTriangle, ImagePlus, LayoutGrid, Send, Sparkles, Square, X } from 'lucide-react';
import {
  SlashCommandMenu,
  filterSlashCommands,
  type InternalSlashCommandOption,
  type SlashCommandOption,
} from './SlashCommandMenu';
import {
  SURFACE_CHOICES,
  assessSurfaceSuitability,
} from '@/lib/surfaceSuitability';
import type { SurfaceType } from '@/types/scene';

export interface ChatComposerHandle {
  focus: () => void;
  setDraft: (text: string) => void;
  consumeDraft: () => string;
}

interface PendingMismatchConfirmation {
  prompt: string;
  requested: SurfaceType;
  recommended: SurfaceType;
  reason: string;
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

const VALID_SURFACES = new Set<string>(SURFACE_CHOICES.map((c) => c.id));

/**
 * Isolated chat composer owning its own draft `input` state, `/graph` surface picker,
 * and AI suitability confirmation popup when a requested surface does not fit the prompt.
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
    const [graphPickerOpen, setGraphPickerOpen] = useState(false);
    const [requestedSurface, setRequestedSurface] = useState<SurfaceType | null>(null);
    const [mismatchPopup, setMismatchPopup] = useState<PendingMismatchConfirmation | null>(null);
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
      !graphPickerOpen &&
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

    const dispatchWithSurface = (prompt: string, surface: SurfaceType | null) => {
      setInput('');
      setSlashDismissed(false);
      setGraphPickerOpen(false);
      setMismatchPopup(null);
      setRequestedSurface(null);

      if (!surface) {
        onSubmit(prompt);
        return;
      }
      onSubmit(
        `[User requested surface: ${surface}] Render this using update_canvas with action="switch_surface" and surface="${surface}": ${prompt}`,
      );
    };

    const handleTriggerSubmit = () => {
      if (isSending || isTracing) return;
      const trimmed = input.trim();
      if (!trimmed && !pendingImage) return;

      // Support inline `/graph` or `/graph <surface> <prompt>`
      if (!pendingImage && trimmed.toLowerCase().startsWith('/graph')) {
        const parts = trimmed.split(/\s+/);
        if (parts.length === 1) {
          setInput('');
          setGraphPickerOpen(true);
          return;
        }
        const maybeSurface = parts[1]?.toLowerCase() ?? '';
        if (VALID_SURFACES.has(maybeSurface)) {
          const surface = maybeSurface as SurfaceType;
          const rest = parts.slice(2).join(' ').trim();
          if (!rest) {
            setRequestedSurface(surface);
            setInput('');
            setGraphPickerOpen(false);
            textareaRef.current?.focus();
            return;
          }
          const check = assessSurfaceSuitability(surface, rest);
          if (!check.suitable) {
            setMismatchPopup({
              prompt: rest,
              requested: surface,
              recommended: check.recommended,
              reason: check.reason,
            });
            return;
          }
          dispatchWithSurface(rest, surface);
          return;
        }
      }

      if (requestedSurface && trimmed.length > 0 && !pendingImage) {
        const check = assessSurfaceSuitability(requestedSurface, trimmed);
        if (!check.suitable) {
          setMismatchPopup({
            prompt: trimmed,
            requested: requestedSurface,
            recommended: check.recommended,
            reason: check.reason,
          });
          return;
        }
        dispatchWithSurface(trimmed, requestedSurface);
        return;
      }

      dispatchWithSurface(trimmed, null);
    };

    const handleSelectSlash = (option: InternalSlashCommandOption) => {
      setInput('');
      setSlashDismissed(false);
      if (option.id === 'graph') {
        setGraphPickerOpen(true);
        textareaRef.current?.focus();
        return;
      }
      onSlashCommand(option as SlashCommandOption);
    };

    return (
      <div className="p-3.5 pt-2 space-y-2">
        {/* Inline Chat Confirmation Popup when requested /graph type doesn't suit the prompt */}
        {mismatchPopup && (
          <div
            role="alertdialog"
            aria-label="Graph type suitability warning"
            className="rounded-2xl p-3 shadow-md space-y-2"
            style={{
              background: '#FDFBD4',
              border: '1.5px solid var(--amber)',
            }}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amberInk shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-semibold text-espresso">
                  <span className="font-mono">{mismatchPopup.requested}</span> doesn&apos;t best suit this request
                </div>
                <p className="text-[11.5px] text-cocoa leading-relaxed">
                  {mismatchPopup.reason} Recommended:{' '}
                  <span className="font-mono font-semibold text-espresso">
                    {mismatchPopup.recommended}
                  </span>
                  . Do you still want to use{' '}
                  <span className="font-mono font-semibold text-espresso">
                    {mismatchPopup.requested}
                  </span>
                  ?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMismatchPopup(null)}
                className="text-cocoa hover:text-espresso shrink-0"
                aria-label="Dismiss graph type warning"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pl-6">
              <button
                type="button"
                onClick={() => dispatchWithSurface(mismatchPopup.prompt, null)}
                className="px-3 py-1 text-[11px] font-semibold m3-pill inline-flex items-center gap-1 hover:opacity-90"
                style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
              >
                <Sparkles className="w-3 h-3" />
                <span>Auto-pick ({mismatchPopup.recommended})</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatchWithSurface(mismatchPopup.prompt, mismatchPopup.requested)
                }
                className="px-3 py-1 text-[11px] font-medium m3-pill hover:opacity-85"
                style={{
                  background: '#FFFFFF',
                  color: 'var(--espresso)',
                  border: '1px solid rgba(113, 54, 0, 0.22)',
                }}
              >
                Still use {mismatchPopup.requested}
              </button>
            </div>
          </div>
        )}

        {/* Inline /graph Surface Type Picker */}
        {graphPickerOpen && (
          <div
            role="dialog"
            aria-label="Choose graph type"
            className="rounded-2xl p-2.5 shadow-md space-y-2"
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(113, 54, 0, 0.18)',
            }}
          >
            <div className="flex items-center justify-between px-1">
              <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-cocoa">
                <LayoutGrid className="w-3 h-3 text-amberInk" />
                <span>Select Graph Type (/graph)</span>
              </span>
              <button
                type="button"
                onClick={() => setGraphPickerOpen(false)}
                className="text-cocoa hover:text-espresso"
                aria-label="Close graph type picker"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SURFACE_CHOICES.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => {
                    setRequestedSurface(choice.id);
                    setGraphPickerOpen(false);
                    setMismatchPopup(null);
                    textareaRef.current?.focus();
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-left transition-colors hover:bg-[#F4EFE4]"
                  style={{
                    background:
                      requestedSurface === choice.id ? 'var(--amber-soft)' : 'rgba(244, 239, 228, 0.5)',
                    border:
                      requestedSurface === choice.id
                        ? '1px solid var(--amber)'
                        : '1px solid rgba(113, 54, 0, 0.1)',
                  }}
                >
                  <div className="text-xs font-semibold text-espresso">{choice.label}</div>
                  <div className="text-[10px] text-cocoa truncate">{choice.hint}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {showSlashMenu && (
          <SlashCommandMenu
            matches={slashMatches}
            activeIndex={activeSlashIdx}
            onSelect={handleSelectSlash}
          />
        )}

        {(requestedSurface ||
          pendingImage ||
          selectedLayerId ||
          focusedNode ||
          pendingManualEditsCount > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {requestedSurface && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                style={{
                  background: 'var(--espresso)',
                  color: 'var(--cream)',
                }}
              >
                <LayoutGrid className="w-3 h-3" />
                <span>/graph {requestedSurface}</span>
                <button
                  type="button"
                  onClick={() => {
                    setRequestedSurface(null);
                    setMismatchPopup(null);
                  }}
                  aria-label="Clear requested graph type"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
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
              setMismatchPopup(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (mismatchPopup) {
                  e.preventDefault();
                  setMismatchPopup(null);
                  return;
                }
                if (graphPickerOpen) {
                  e.preventDefault();
                  setGraphPickerOpen(false);
                  return;
                }
              }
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
            placeholder={
              requestedSurface
                ? `Describe what to build on "${requestedSurface}"...`
                : placeholder
            }
            className="flex-1 bg-transparent text-sm outline-none text-espresso resize-none max-h-32 py-1 leading-snug"
          />

          {isSending ? (
            <button
              type="button"
              onClick={handleCancelLive}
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
