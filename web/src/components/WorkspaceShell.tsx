'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Send, X } from 'lucide-react';
import { TopHeaderBar } from './TopHeaderBar';
import { ProviderSettingsModal } from './ProviderSettingsModal';
import { CanvasStage } from './canvas/CanvasStage';
import { PHASE1_DEMO_STEPS } from '@/engine/demoPatches';
import { checkDshHealth, streamDshPrompt } from '@/lib/dshClient';
import {
  getDefaultProviderConfig,
  loadProviderConfig,
  saveProviderConfig,
  type ProviderConfig,
} from '@/lib/providers';
import { useSceneStore } from '@/store/sceneStore';
import type { CanvasUpdate, NodeStatus, SceneSnapshot } from '@/types/scene';
import {
  makeSvgInteractive,
  prepareImageForUnlimitedSvg,
} from '@/lib/unlimitedSvgPrep';

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  turnIndex?: number;
  diffSummary?: string;
  imagePreview?: string;
}

const CHIP_STATUS_DOT_COLORS: Record<NodeStatus, string> = {
  normal: '#713600',
  active: '#C05800',
  warning: '#C05800',
  done: '#38240D',
};

function slugifyNodeId(label: string, existingNodes: SceneSnapshot['nodes']): string {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const root = base.length > 0 ? base : 'node';
  if (!existingNodes[root]) return root;

  let suffix = 2;
  while (existingNodes[`${root}-${suffix}`]) {
    suffix += 1;
  }
  return `${root}-${suffix}`;
}

function buildLocalAddNodeUpdate(rawLabel: string, snapshot: SceneSnapshot): CanvasUpdate {
  const cleanLabel = rawLabel.trim().slice(0, 60) || 'Custom Service';
  const nodeId = slugifyNodeId(cleanLabel, snapshot.nodes);
  const anchorId =
    snapshot.selection.selectedNodeIds[0] ??
    snapshot.selection.focusedNodeIds[0] ??
    snapshot.nodeOrder[snapshot.nodeOrder.length - 1];

  const ops: Extract<CanvasUpdate, { action: 'patch_scene' }>['ops'] = [
    {
      op: 'add_node',
      node: {
        id: nodeId,
        label: cleanLabel,
        subtitle: 'Phase 1 local patch',
        kind: 'service',
        status: 'active',
      },
    },
  ];

  if (anchorId && snapshot.nodes[anchorId]) {
    ops.push({
      op: 'add_edge',
      edge: {
        id: `e-${anchorId}-${nodeId}`,
        source: anchorId,
        target: nodeId,
        label: 'RPC',
      },
    });
  }

  ops.push({
    op: 'focus',
    nodeIds: [nodeId],
  });

  return {
    action: 'patch_scene',
    ops,
  };
}

export function WorkspaceShell() {
  const snapshot = useSceneStore((s) => s.snapshot);
  const history = useSceneStore((s) => s.history);
  const activeTurnIndex = useSceneStore((s) => s.activeTurnIndex);
  const applyCanvasUpdate = useSceneStore((s) => s.applyCanvasUpdate);
  const scrubToTurn = useSceneStore((s) => s.scrubToTurn);
  const selectNode = useSceneStore((s) => s.selectNode);
  const hoverNode = useSceneStore((s) => s.hoverNode);
  const focusNodes = useSceneStore((s) => s.focusNodes);
  const resetScene = useSceneStore((s) => s.resetScene);

  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(
    getDefaultProviderConfig,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dshConnected, setDshConnected] = useState(false);
  const [input, setInput] = useState('');
  const [pendingImage, setPendingImage] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [tracedSvgHtml, setTracedSvgHtml] = useState<string | null>(null);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [isTracing, setIsTracing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sessionIdRef = useRef('');

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'ai',
      text: 'Vishwakarma Phase 2 live dsh routing is ready when a provider is configured. Offline mode keeps the pure-SVG demo: try "next", "add Payment Service", "focus orders-db", or "reset". Upload an image to trigger baidu/Unlimited-SVG on demand.',
    },
  ]);

  useEffect(() => {
    setProviderConfig(loadProviderConfig());
    checkDshHealth().then((status) => setDshConnected(status.connected));
  }, []);

  const appendTurnMessages = (
    userText: string,
    aiText: string,
    turnIndex?: number,
    diffSummary?: string,
  ) => {
    const now = Date.now();
    setMessages((prev) => [
      ...prev,
      { id: `u-${now}`, role: 'user', text: userText },
      {
        id: `a-${now + 1}`,
        role: 'ai',
        text: aiText,
        ...(turnIndex !== undefined ? { turnIndex } : {}),
        ...(diffSummary !== undefined ? { diffSummary } : {}),
      },
    ]);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setPendingImage({ file, previewUrl: URL.createObjectURL(file) });
    e.target.value = '';
  };

  const handleLiveSend = async (prompt: string) => {
    const now = Date.now();
    const assistantId = `a-live-${now}`;
    if (!sessionIdRef.current) {
      sessionIdRef.current = `session-${crypto.randomUUID().replaceAll('-', '')}`;
    }
    const sessionId = sessionIdRef.current;
    setIsSending(true);
    setMessages((prev) => [
      ...prev,
      { id: `u-live-${now}`, role: 'user', text: prompt },
      { id: assistantId, role: 'ai', text: 'Thinking with dsh…' },
    ]);

    const updateAssistant = (text: string, complete = false) => {
      const state = useSceneStore.getState();
      setMessages((prev) => prev.map((message) => message.id === assistantId
        ? {
            ...message,
            text,
            ...(complete && state.activeTurnIndex > 0 ? { turnIndex: state.activeTurnIndex } : {}),
          }
        : message));
    };

    let latestText = '';
    let finalResponse = '';
    try {
      for await (const event of streamDshPrompt({ prompt, sessionId })) {
        if (event.type === 'run_complete') {
          finalResponse = event.finalResponse;
          continue;
        }
        if (event.type === 'run_error') throw new Error(event.error);
        if (event.type === 'assistant_message') {
          latestText = event.text;
          updateAssistant(latestText || 'Canvas updated.');
          continue;
        }
        useSceneStore.getState().ingestCordisEvent(event);
      }
      const response = finalResponse || latestText || 'Turn complete.';
      updateAssistant(response, true);
    } catch (error) {
      updateAssistant(error instanceof Error ? error.message : 'dsh prompt failed', true);
    } finally {
      setIsSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending) return;
    const trimmed = input.trim();
    if (!trimmed && !pendingImage) return;

    const currentImage = pendingImage;
    setInput('');
    setPendingImage(null);

    // On-demand activation: baidu/Unlimited-SVG runs ONLY when an image is attached
    if (currentImage && providerConfig.unlimitedSvg.enabled) {
      setIsTracing(true);
      try {
        await prepareImageForUnlimitedSvg(currentImage.file);
        // Phase 2 connects this prepared 2048x2048 payload directly to dsh plugin streamUnlimitedSvg
        const demoTraced = `<svg viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg">
          <g id="traced-frame"><rect x="90" y="55" width="460" height="250" rx="22" fill="#FFFFFF" stroke="#713600" stroke-width="2"/></g>
          <g id="traced-subject"><circle cx="240" cy="180" r="64" fill="rgba(192,88,0,0.14)" stroke="#C05800" stroke-width="2.5"/><text x="240" y="185" text-anchor="middle" font-size="13" font-weight="600" fill="#38240D">Traced Vector</text></g>
          <g id="traced-callout"><rect x="340" y="135" width="180" height="90" rx="16" fill="#FDFBD4" stroke="#38240D" stroke-width="1.5"/><text x="430" y="174" text-anchor="middle" font-size="12" font-weight="600" fill="#38240D">baidu/Unlimited-SVG</text><text x="430" y="196" text-anchor="middle" font-size="10.5" font-family="JetBrains Mono, monospace" fill="#C05800">2048x2048 Ready</text></g>
        </svg>`;
        const { html } = makeSvgInteractive(demoTraced);
        setTracedSvgHtml(html);
        setMessages((prev) => [
          ...prev,
          {
            id: `u-${Date.now()}`,
            role: 'user',
            text: trimmed || 'Convert this image into a live interactive SVG.',
            imagePreview: currentImage.previewUrl,
          },
          {
            id: `a-${Date.now() + 1}`,
            role: 'ai',
            text: `Activated baidu/Unlimited-SVG (${providerConfig.unlimitedSvg.imageMode} mode). Image padded to 2048×2048 gray canvas and mounted on the interactive traced_svg surface—click any vector layer to focus it.`,
          },
        ]);
      } finally {
        setIsTracing(false);
      }
      return;
    }

    if (dshConnected && trimmed.length > 0) {
      await handleLiveSend(trimmed);
      return;
    }

    const lower = trimmed.toLowerCase();

    if (lower === 'reset' || lower === 'restart') {
      resetScene('graph');
      const res = applyCanvasUpdate(PHASE1_DEMO_STEPS[0].update);
      const nextTurn = useSceneStore.getState().activeTurnIndex;
      const now = Date.now();
      setMessages((prev) => [
        ...prev.map(({ turnIndex: _droppedTurn, ...rest }) => rest),
        { id: `u-${now}`, role: 'user', text: trimmed },
        {
          id: `a-${now + 1}`,
          role: 'ai',
          text: `Reset canvas to Step 1 (${PHASE1_DEMO_STEPS[0].title}).`,
          turnIndex: nextTurn,
          diffSummary: res.ok ? res.diffSummary : res.error,
        },
      ]);
      return;
    }

    if (lower.startsWith('add ')) {
      const nodeLabel = trimmed.slice(4).trim();
      if (nodeLabel.length > 0) {
        const patch = buildLocalAddNodeUpdate(nodeLabel, useSceneStore.getState().snapshot);
        const res = applyCanvasUpdate(patch);
        const nextTurn = useSceneStore.getState().activeTurnIndex;
        appendTurnMessages(
          trimmed,
          res.ok
            ? `Applied local Phase 1 node patch for "${nodeLabel}". Phase 2 will stream full multi-op updates from dsh.`
            : `Could not apply patch: ${res.error}`,
          res.ok ? nextTurn : undefined,
          res.ok ? res.diffSummary : undefined,
        );
        return;
      }
    }

    if (lower.startsWith('focus ')) {
      const query = lower.slice(6).trim();
      const currentSnap = useSceneStore.getState().snapshot;
      const match = currentSnap.nodeOrder
        .map((id) => currentSnap.nodes[id])
        .find(
          (node) =>
            node !== undefined &&
            (node.id.toLowerCase().includes(query) ||
              node.label.toLowerCase().includes(query)),
        );

      if (match) {
        const res = applyCanvasUpdate({
          action: 'patch_scene',
          ops: [{ op: 'focus', nodeIds: [match.id] }],
        });
        selectNode(match.id, false);
        const nextTurn = useSceneStore.getState().activeTurnIndex;
        appendTurnMessages(
          trimmed,
          `Focused camera on "${match.label}".`,
          res.ok ? nextTurn : undefined,
          res.ok ? res.diffSummary : undefined,
        );
        return;
      }
    }

    const storeState = useSceneStore.getState();
    const nextDemoIndex = storeState.history.length - 1;
    if (nextDemoIndex >= 0 && nextDemoIndex < PHASE1_DEMO_STEPS.length) {
      const step = PHASE1_DEMO_STEPS[nextDemoIndex];
      const res = applyCanvasUpdate(step.update);
      const nextTurn = useSceneStore.getState().activeTurnIndex;
      appendTurnMessages(
        trimmed,
        `${step.title} — ${step.description} (Phase 2 connects live dsh LLM streaming.)`,
        res.ok ? nextTurn : undefined,
        res.ok ? res.diffSummary : undefined,
      );
      return;
    }

    appendTurnMessages(
      trimmed,
      'All 4 Phase 1 demo patches are already loaded. Phase 2 connects live dsh LLM streaming—meanwhile try "add <service>", "focus <node>", "reset", or click any Turn pill and Node Chip below.',
    );
  };

  const handleExportSvg = () => {
    const svg = document.getElementById('vishwakarma-canvas-svg');
    if (!svg || !(svg instanceof SVGSVGElement)) return;

    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

    const rect = svg.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      clone.setAttribute('width', String(w));
      clone.setAttribute('height', String(h));
      if (!clone.getAttribute('viewBox')) {
        clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
      }
    }

    const serializer = new XMLSerializer();
    const serialized = serializer.serializeToString(clone);
    const svgDocument = `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`;

    const blob = new Blob([svgDocument], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vishwakarma-${snapshot.activeSurface}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const maxTurnIndex = Math.max(0, history.length - 1);
  const selectedSet = new Set(snapshot.selection.selectedNodeIds);

  return (
    <div className="min-h-screen flex flex-col">
      <TopHeaderBar
        activeSurface={snapshot.activeSurface}
        turnLabel={`Turn ${activeTurnIndex}/${maxTurnIndex}`}
        providerConfig={providerConfig}
        dshConnected={dshConnected}
        onOpenProviders={() => setSettingsOpen(true)}
        onExportSvg={handleExportSvg}
      />

      <main className="flex-1 px-4 pb-4 pt-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px] lg:h-[calc(100vh-76px)]">
        {/* Left Pane (38% -> 4/5 cols): Tethered Chat */}
        <section
          className="lg:col-span-5 xl:col-span-4 bg-white m3-card flex flex-col overflow-hidden min-h-[420px]"
          style={{ border: '1px solid rgba(113, 54, 0, 0.09)' }}
        >
          <div
            className="px-5 pt-4 pb-3 flex items-center justify-between"
            style={{ borderBottom: '1px solid rgba(113, 54, 0, 0.08)' }}
          >
            <div>
              <h1 className="text-sm font-semibold text-espresso">Tethered Chat</h1>
              <p className="text-xs text-cocoa mt-0.5">
                Upload an image to trigger baidu/Unlimited-SVG live
              </p>
            </div>
            <span
              className="px-2.5 py-1 text-[11px] font-mono font-medium m3-pill"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              {snapshot.activeSurface}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {messages.map((msg) => {
              const msgTurnIndex = msg.turnIndex;
              const turnAvailable =
                msgTurnIndex !== undefined && msgTurnIndex < history.length;
              const isCurrentTurn = turnAvailable && msgTurnIndex === activeTurnIndex;

              return (
                <div key={msg.id} className="flex items-start gap-2.5">
                  <div
                    className="w-7 h-7 m3-pill shrink-0 flex items-center justify-center text-[11px] font-bold"
                    style={
                      msg.role === 'user'
                        ? { background: 'var(--espresso)', color: 'var(--cream)' }
                        : { background: 'var(--amber-soft)', color: 'var(--amber)' }
                    }
                  >
                    {msg.role === 'user' ? 'U' : 'V'}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div
                      className="px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed"
                      style={
                        msg.role === 'user'
                          ? { background: 'var(--tonal)', color: 'var(--espresso)' }
                          : { color: 'var(--espresso)' }
                      }
                    >
                      {msg.imagePreview && (
                        <img
                          src={msg.imagePreview}
                          alt="Uploaded reference"
                          className="max-h-36 rounded-xl border border-cocoa/15 object-contain bg-white"
                        />
                      )}
                      <p>{msg.text}</p>
                    </div>
                    {turnAvailable && msgTurnIndex !== undefined && (
                      <div className="flex flex-wrap items-center gap-1.5 px-1">
                        <button
                          type="button"
                          onClick={() => scrubToTurn(msgTurnIndex)}
                          className="px-2.5 py-0.5 text-[11px] font-mono font-semibold m3-pill transition-colors"
                          style={
                            isCurrentTurn
                              ? { background: 'var(--espresso)', color: 'var(--cream)' }
                              : { background: 'var(--tonal)', color: 'var(--espresso)' }
                          }
                        >
                          Turn {msgTurnIndex}
                        </button>
                        {msg.diffSummary && (
                          <span
                            className="px-2.5 py-0.5 text-[11px] font-mono font-medium m3-pill"
                            style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                          >
                            {msg.diffSummary}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Tethered Scene Inspector & Node Chips */}
          <div
            className="px-4 py-2.5 space-y-2"
            style={{
              background: 'rgba(244, 239, 228, 0.55)',
              borderTop: '1px solid rgba(113, 54, 0, 0.08)',
            }}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-cocoa truncate">
                {snapshot.surfaceReason ?? 'Active scene entities'}
              </span>
              {maxTurnIndex > 0 && (
                <div className="flex items-center gap-1 shrink-0">
                  {Array.from({ length: maxTurnIndex }, (_, idx) => {
                    const turnIdx = idx + 1;
                    const active = turnIdx === activeTurnIndex;
                    return (
                      <button
                        key={`chat-turn-${turnIdx}`}
                        type="button"
                        onClick={() => scrubToTurn(turnIdx)}
                        className="px-2 py-0.5 font-mono text-[10px] font-semibold m3-pill transition-colors"
                        style={
                          active
                            ? { background: 'var(--espresso)', color: 'var(--cream)' }
                            : { background: 'var(--tonal)', color: 'var(--cocoa)' }
                        }
                      >
                        T{turnIdx}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {snapshot.nodeOrder.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                {snapshot.nodeOrder.map((nodeId) => {
                  const node = snapshot.nodes[nodeId];
                  if (!node) return null;
                  const isSelected = selectedSet.has(node.id);
                  const isHovered = snapshot.selection.hoveredNodeId === node.id;

                  return (
                    <button
                      key={`chip-${node.id}`}
                      type="button"
                      onMouseEnter={() => hoverNode(node.id)}
                      onMouseLeave={() => hoverNode(null)}
                      onClick={() => {
                        selectNode(node.id, false);
                        focusNodes([node.id]);
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium m3-pill inline-flex items-center gap-1.5 transition-colors"
                      style={
                        isSelected
                          ? { background: 'var(--espresso)', color: 'var(--cream)' }
                          : isHovered
                            ? {
                                background: 'var(--amber-soft)',
                                color: 'var(--espresso)',
                                border: '1px solid var(--amber)',
                              }
                            : {
                                background: 'var(--tonal)',
                                color: 'var(--espresso)',
                                border: '1px solid transparent',
                              }
                      }
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          background: isSelected
                            ? 'var(--cream)'
                            : CHIP_STATUS_DOT_COLORS[node.status],
                        }}
                      />
                      <span className="truncate max-w-[140px]">{node.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Floating Google-Style Pill Composer with On-Demand Image Upload */}
          <div className="p-3.5 pt-2 space-y-2">
            {(pendingImage || selectedLayerId) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {pendingImage && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                    style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                  >
                    Image attached → Unlimited-SVG
                    <button
                      type="button"
                      onClick={() => setPendingImage(null)}
                      aria-label="Remove image"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {selectedLayerId && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                    style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                  >
                    Focused: {selectedLayerId}
                    <button
                      type="button"
                      onClick={() => setSelectedLayerId(null)}
                      aria-label="Clear focused layer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 px-3 py-2 m3-pill"
              style={{
                background: 'var(--backdrop)',
                border: '1.5px solid rgba(113, 54, 0, 0.22)',
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImagePick}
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

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={dshConnected
                  ? 'Ask dsh to build or morph a living canvas...'
                  : 'Explore patches ("next", "add cache", "focus orders-db") or upload an image...'}

                className="flex-1 bg-transparent text-sm outline-none text-espresso"
              />

              <button
                type="submit"
                disabled={isTracing || isSending}
                className="w-8 h-8 m3-pill flex items-center justify-center shrink-0 transition-transform active:scale-95"
                style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </section>

        {/* Right Pane: Living Pure-SVG Canvas */}
        <section
          className="lg:col-span-7 xl:col-span-8 dot-grid m3-card relative flex flex-col overflow-hidden min-h-[540px]"
          style={{ border: '1px solid rgba(113, 54, 0, 0.14)' }}
        >
          {tracedSvgHtml ? (
            <div
              className="flex-1 w-full flex items-center justify-center p-6"
              onClick={(e) => {
                const target = (e.target as HTMLElement).closest('[data-svg-id]');
                if (target) {
                  setSelectedLayerId(target.getAttribute('data-svg-id'));
                }
              }}
            >
              <div
                className="w-full max-w-[700px]"
                dangerouslySetInnerHTML={{ __html: tracedSvgHtml }}
              />
            </div>
          ) : (
            <CanvasStage dshConnected={dshConnected} />
          )}

          <div
            className="px-4 py-2.5 flex items-center justify-between text-xs"
            style={{
              background: 'rgba(253, 251, 212, 0.85)',
              borderTop: '1px solid rgba(113, 54, 0, 0.1)',
            }}
          >
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: 'var(--amber)' }}
              />
              <span className="font-medium text-cocoa">
                {isTracing
                  ? 'baidu/Unlimited-SVG streaming vector layers...'
                  : 'Unlimited-SVG standby (activates only on image upload)'}
              </span>
            </div>
            <span className="font-mono text-[11px] text-cocoa">
              dsh: {dshConnected ? 'connected' : 'standby'}
            </span>
          </div>
        </section>
      </main>

      <ProviderSettingsModal
        open={settingsOpen}
        config={providerConfig}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          saveProviderConfig(next);
          setProviderConfig(next);
          void checkDshHealth().then((status) => setDshConnected(status.connected));
        }}
      />
    </div>
  );
}
