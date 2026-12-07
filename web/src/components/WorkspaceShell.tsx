'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  GitBranch,
  ImagePlus,
  Layers,
  MessageSquareText,
  Send,
  Settings,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import { TopHeaderBar } from './TopHeaderBar';
import { ProviderSettingsModal } from './ProviderSettingsModal';
import { NodeChip } from './chat/NodeChip';
import { TurnDiffPill } from './chat/TurnDiffPill';
import { CanvasStage } from './canvas/CanvasStage';
import { PHASE1_DEMO_STEPS } from '@/engine/demoPatches';
import { downloadStandaloneSvg } from '@/engine/svgExporter';
import { formatManualEditsForPrompt } from '@/lib/canvasSync';
import { checkDshHealth, fetchDshProviderStatus, streamDshPrompt } from '@/lib/dshClient';
import { forkSessionAtTurn, type SessionBranch } from '@/lib/sessionBranching';
import {
  buildCritiqueCanvasUpdate,
  buildDeclutterCanvasUpdate,
} from '@/lib/canvasSubagents';
import {
  buildFocusedNodePrompt,
  buildNodeActionDisplayText,
  buildNodeActionPrompt,
  buildOfflineNodeActionResult,
  parseInlineNodeChips,
  type NodeActionKind,
} from '@/lib/nodeChips';
import {
  getDefaultProviderConfig,
  loadProviderConfig,
  saveProviderConfig,
  type ProviderConfig,
  type ProviderId,
} from '@/lib/providers';
import { useSceneStore } from '@/store/sceneStore';
import type { CanvasUpdate, SceneNode, SceneSnapshot } from '@/types/scene';
import {
  prepareImageForUnlimitedSvg,
  type SvgLayerManifest,
} from '@/lib/unlimitedSvgPrep';
import {
  UnlimitedSvgHttpError,
  buildGraphUpdateFromManifest,
  buildManifestReasoningPrompt,
  streamUnlimitedSvgTrace,
  type LayerReasoningAction,
} from '@/lib/unlimitedSvgStream';

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  turnIndex?: number;
  diffSummary?: string;
  imagePreview?: string;
}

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
  const pendingManualEdits = useSceneStore((s) => s.pendingManualEdits);
  const applyCanvasUpdate = useSceneStore((s) => s.applyCanvasUpdate);
  const scrubToTurn = useSceneStore((s) => s.scrubToTurn);
  const selectNode = useSceneStore((s) => s.selectNode);
  const hoverNode = useSceneStore((s) => s.hoverNode);
  const focusNodes = useSceneStore((s) => s.focusNodes);
  const clearManualEdits = useSceneStore((s) => s.clearManualEdits);
  const resetScene = useSceneStore((s) => s.resetScene);

  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(
    getDefaultProviderConfig,
  );
  const [configuredProviders, setConfiguredProviders] = useState<
    Partial<Record<ProviderId, boolean>>
  >({});
  const [hasActiveApiKey, setHasActiveApiKey] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dshConnected, setDshConnected] = useState(false);
  const [input, setInput] = useState('');
  const [pendingImage, setPendingImage] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [surfaceOverride, setSurfaceOverride] = useState<'traced_svg' | null>(null);
  const [tracedSvgHtml, setTracedSvgHtml] = useState<string | null>(null);
  const [layerManifest, setLayerManifest] = useState<SvgLayerManifest | null>(null);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [isTracing, setIsTracing] = useState(false);
  const [traceBytes, setTraceBytes] = useState(0);
  const [traceLayerCount, setTraceLayerCount] = useState(0);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [forkingTurn, setForkingTurn] = useState<number | null>(null);
  const [branches, setBranches] = useState<SessionBranch[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const sessionIdRef = useRef('');
  const liveAbortRef = useRef<AbortController | null>(null);
  const traceAbortRef = useRef<AbortController | null>(null);
  const tracedContainerRef = useRef<HTMLDivElement | null>(null);
  const objectUrlsRef = useRef<string[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'ai',
      text: 'Vishwakarma Phase 2 live dsh routing is ready when a provider is configured. Offline mode keeps the pure-SVG demo: try "next", "add Payment Service", "focus orders-db", or "reset". Upload, paste, or drop an image to trigger baidu/Unlimited-SVG on demand.',
    },
  ]);

  useEffect(() => {
    setProviderConfig(loadProviderConfig());
    void checkDshHealth().then((status) => {
      setDshConnected(status.connected);
      if (status.hasApiKey !== undefined) {
        setHasActiveApiKey(status.hasApiKey);
      }
    });
    void fetchDshProviderStatus().then((status) => {
      if (!status) return;
      setConfiguredProviders(status.configuredProviders);
      setHasActiveApiKey(status.hasActiveApiKey);
      setProviderConfig((prev) => {
        const merged: ProviderConfig = {
          ...prev,
          providerId: status.preferences.providerId,
          baseUrl: status.preferences.baseUrl,
          modelId: status.preferences.modelId,
        };
        saveProviderConfig(merged);
        return merged;
      });
    });
  }, []);

  useEffect(() => {
    return () => {
      liveAbortRef.current?.abort();
      traceAbortRef.current?.abort();
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      objectUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    const container = tracedContainerRef.current;
    if (!container) return;
    const elements = container.querySelectorAll('[data-svg-id]');
    elements.forEach((el) => {
      if (selectedLayerId && el.getAttribute('data-svg-id') === selectedLayerId) {
        el.setAttribute('data-svg-selected', 'true');
      } else {
        el.removeAttribute('data-svg-selected');
      }
    });
  }, [selectedLayerId, tracedSvgHtml]);

  const activeSurface = surfaceOverride ?? snapshot.activeSurface;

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

  const updateMessageText = (messageId: string, text: string) => {
    setMessages((prev) =>
      prev.map((message) => (message.id === messageId ? { ...message, text } : message)),
    );
  };

  const runUnlimitedSvgTrace = async (
    file: File,
    previewUrl: string,
    promptText: string,
  ) => {
    traceAbortRef.current?.abort();
    const controller = new AbortController();
    traceAbortRef.current = controller;

    const now = Date.now();
    const userMessageId = `u-svg-${now}`;
    const assistantMessageId = `a-svg-${now + 1}`;
    const displayPrompt =
      promptText.trim() || 'Convert this image into a live interactive SVG.';

    setSurfaceOverride('traced_svg');
    setSelectedLayerId(null);
    setLayerManifest(null);
    setTracedSvgHtml(null);
    setTraceError(null);
    setTraceBytes(0);
    setTraceLayerCount(0);
    setIsTracing(true);

    setMessages((prev) => [
      ...prev,
      {
        id: userMessageId,
        role: 'user',
        text: displayPrompt,
        imagePreview: previewUrl,
      },
      {
        id: assistantMessageId,
        role: 'ai',
        text: 'Preparing 2048×2048 #7F7F7F canvas for baidu/Unlimited-SVG…',
      },
    ]);

    try {
      const preparedImageDataUrl = await prepareImageForUnlimitedSvg(file);
      if (controller.signal.aborted) return;

      updateMessageText(
        assistantMessageId,
        `Streaming live SVG from baidu/Unlimited-SVG (${providerConfig.unlimitedSvg.imageMode} mode)…`,
      );

      const finalResult = await streamUnlimitedSvgTrace({
        preparedImageDataUrl,
        endpoint: providerConfig.unlimitedSvg.endpoint,
        apiKey: providerConfig.unlimitedSvg.apiKey,
        imageMode: providerConfig.unlimitedSvg.imageMode,
        signal: controller.signal,
        onProgress: (snap) => {
          if (controller.signal.aborted) return;
          setTraceBytes(snap.bytes);
          if (snap.html) {
            setTracedSvgHtml(snap.html);
            setLayerManifest(snap.layerManifest);
            setTraceLayerCount(snap.layerIds.length);
          }
        },
      });

      if (controller.signal.aborted) return;

      setTraceBytes(finalResult.bytes);
      if (finalResult.html) {
        setTracedSvgHtml(finalResult.html);
        setLayerManifest(finalResult.layerManifest);
        setTraceLayerCount(finalResult.layerIds.length);
        updateMessageText(
          assistantMessageId,
          `Traced ${finalResult.layerIds.length} interactive vector layers via baidu/Unlimited-SVG (${providerConfig.unlimitedSvg.imageMode} mode). Click any layer on the canvas to focus it.`,
        );
      } else {
        setTraceError(
          'Model finished without returning valid <svg> markup. Verify the endpoint serves baidu/Unlimited-SVG.',
        );
        updateMessageText(
          assistantMessageId,
          'Unlimited-SVG completed without valid <svg> output. Check Provider Settings.',
        );
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        updateMessageText(
          assistantMessageId,
          'Trace cancelled. Any rendered SVG layers remain interactive on the canvas.',
        );
        return;
      }

      const offlineMessage =
        error instanceof UnlimitedSvgHttpError && error.status === 503
          ? 'Kaggle Unlimited-SVG tunnel is offline or unreachable. Run scripts/kaggle_unlimited_svg.py on Kaggle and test the URL in Provider Settings.'
          : error instanceof Error
            ? error.message
            : 'Unable to stream SVG from Unlimited-SVG endpoint.';

      setTraceError(offlineMessage);
      updateMessageText(assistantMessageId, offlineMessage);
    } finally {
      if (traceAbortRef.current === controller) {
        traceAbortRef.current = null;
        setIsTracing(false);
      }
    }
  };

  const handleCancelTrace = () => {
    traceAbortRef.current?.abort();
  };

  const handleImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const previewUrl = URL.createObjectURL(file);
    objectUrlsRef.current.push(previewUrl);

    if (providerConfig.unlimitedSvg.enabled) {
      const promptText = input;
      setInput('');
      setPendingImage(null);
      void runUnlimitedSvgTrace(file, previewUrl, promptText);
      return;
    }

    setPendingImage({ file, previewUrl });
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleImageFile(file);
    }
    e.target.value = '';
  };

  const handleComposerPaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    const file = imageItem?.getAsFile() ??
      Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    handleImageFile(file);
  };

  const handleChatDragOver = (e: React.DragEvent) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleChatDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  };

  const handleChatDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith('image/'),
    );
    if (file) {
      handleImageFile(file);
    }
  };

  const handleCancelLive = () => {
    liveAbortRef.current?.abort();
  };

  const handleForkTurn = async (turnIndex: number) => {
    if (isSending || isTracing || forkingTurn !== null) return;
    if (!sessionIdRef.current) {
      sessionIdRef.current = `session-${crypto.randomUUID().replaceAll('-', '')}`;
    }
    const parentSessionId = sessionIdRef.current;
    setForkingTurn(turnIndex);

    try {
      const forked = await forkSessionAtTurn({ parentSessionId, turnIndex });
      setSurfaceOverride(null);
      scrubToTurn(turnIndex);
      sessionIdRef.current = forked.branch.id;
      setActiveBranchId(forked.branch.id);
      setBranches((prev) => {
        const rootIncluded =
          prev.length > 0
            ? prev
            : [
                {
                  id: parentSessionId,
                  label: 'Main branch',
                  parentSessionId: null,
                  forkedAtTurn: 0,
                  createdAt: Date.now(),
                },
              ];
        return [...rootIncluded, forked.branch];
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-fork-${Date.now()}`,
          role: 'ai',
          text: `Branched "${forked.branch.label}" (${forked.source === 'dsh' ? 'persisted in dsh' : 'local standby'}) from Turn ${turnIndex}. Prompts now continue on this branch.`,
          turnIndex,
        },
      ]);
    } finally {
      setForkingTurn(null);
    }
  };

  const handleLiveSend = async (promptForLlm: string, displayUserText?: string) => {
    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;

    const now = Date.now();
    const assistantId = `a-live-${now}`;
    if (!sessionIdRef.current) {
      sessionIdRef.current = `session-${crypto.randomUUID().replaceAll('-', '')}`;
    }
    const sessionId = sessionIdRef.current;
    const editsHeader = formatManualEditsForPrompt(useSceneStore.getState().pendingManualEdits);
    const effectivePrompt = editsHeader ? `${editsHeader}\n\n${promptForLlm}` : promptForLlm;
    setIsSending(true);
    setMessages((prev) => [
      ...prev,
      { id: `u-live-${now}`, role: 'user', text: displayUserText ?? promptForLlm },
      { id: assistantId, role: 'ai', text: 'Thinking with dsh…' },
    ]);

    const updateAssistant = (text: string, complete = false, diffSummary?: string) => {
      const state = useSceneStore.getState();
      setMessages((prev) =>
        prev.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                text,
                ...(complete && state.activeTurnIndex > 0
                  ? { turnIndex: state.activeTurnIndex }
                  : {}),
                ...(diffSummary ? { diffSummary } : {}),
              }
            : message,
        ),
      );
    };

    let latestText = '';
    let finalResponse = '';
    let finishReason: string | null = null;
    let hadCanvasPatch = false;
    let latestDiffSummary: string | undefined;
    try {
      for await (const event of streamDshPrompt({ prompt: effectivePrompt, sessionId }, controller.signal)) {
        if (controller.signal.aborted) break;
        if (event.type === 'run_complete') {
          finalResponse = event.finalResponse;
          finishReason = event.finishReason;
          continue;
        }
        if (event.type === 'run_error') throw new Error(event.error);
        if (event.type === 'assistant_message') {
          if (event.text.trim().length > 0) {
            latestText = event.text;
            updateAssistant(latestText, false, latestDiffSummary);
          }
          continue;
        }
        if (event.type === 'deliverable_patch') {
          setSurfaceOverride(null);
        }
        const patchResult = useSceneStore.getState().ingestCordisEvent(event);
        if (patchResult?.ok) {
          hadCanvasPatch = true;
          latestDiffSummary = patchResult.diffSummary;
        }
      }
      if (controller.signal.aborted) {
        updateAssistant(latestText || 'Turn cancelled.', true, latestDiffSummary);
        return;
      }
      if (editsHeader) {
        useSceneStore.getState().clearManualEdits();
      }
      if (finishReason === 'error') {
        updateAssistant(
          'Provider returned an error. Check your API key and model in Provider Settings.',
          true,
          latestDiffSummary,
        );
        return;
      }
      const response =
        finalResponse.trim() ||
        latestText.trim() ||
        (hadCanvasPatch
          ? 'Canvas updated.'
          : 'No response was returned by the provider. Verify your API key and model ID in Provider Settings.');
      updateAssistant(response, true, latestDiffSummary);
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        updateAssistant(latestText || 'Turn cancelled.', true, latestDiffSummary);
        return;
      }
      updateAssistant(
        error instanceof Error ? error.message : 'dsh prompt failed',
        true,
        latestDiffSummary,
      );
    } finally {
      useSceneStore.getState().clearTelemetry();
      if (liveAbortRef.current === controller) {
        liveAbortRef.current = null;
        setIsSending(false);
      }
    }
  };

  const handleLayerAction = async (action: LayerReasoningAction) => {
    if (!selectedLayerId || isSending || isTracing) return;

    const actionLabels: Record<LayerReasoningAction, string> = {
      explain: `Explain layer "${selectedLayerId}"`,
      expand: `Expand layer "${selectedLayerId}"`,
      critique: `Critique layer "${selectedLayerId}"`,
      convert_to_graph: `Convert traced SVG (focused: "${selectedLayerId}") to Graph`,
    };
    const displayText = actionLabels[action];

    if (dshConnected) {
      const llmPrompt = buildManifestReasoningPrompt({
        action,
        focusedLayerId: selectedLayerId,
        layerManifest,
      });
      await handleLiveSend(llmPrompt, displayText);
      return;
    }

    if (action === 'convert_to_graph') {
      const patch = buildGraphUpdateFromManifest(layerManifest, selectedLayerId);
      const res = applyCanvasUpdate(patch);
      const nextTurn = useSceneStore.getState().activeTurnIndex;
      setSurfaceOverride(null);
      setSelectedLayerId(null);
      appendTurnMessages(
        displayText,
        res.ok
          ? `Converted compact SVG layer manifest (${layerManifest?.layers.length ?? 0} layers) into an interactive Graph focused on "${selectedLayerId}".`
          : `Could not convert manifest: ${res.error}`,
        res.ok ? nextTurn : undefined,
        res.ok ? res.diffSummary : undefined,
      );
      return;
    }

    const layerEntry = layerManifest?.layers.find((l) => l.id === selectedLayerId);
    const layerTag = layerEntry ? `<${layerEntry.tag}>` : 'vector';
    const total = layerManifest?.layers.length ?? 0;
    appendTurnMessages(
      displayText,
      `Prepared compact layer manifest for "${selectedLayerId}" (${layerTag}, ${total} manifest layers, viewBox ${layerManifest?.viewBox ?? 'auto'})—raw SVG stays off the LLM context. Connect a primary LLM in Provider Settings for live ${action} reasoning.`,
    );
  };

  const handleFocusAndFlyToNode = (nodeId: string) => {
    setSurfaceOverride(null);
    selectNode(nodeId, false);
    focusNodes([nodeId]);
  };

  const handleCanvasNodeAction = async (action: NodeActionKind, node: SceneNode) => {
    if (isSending || isTracing) return;

    if (action === 'ask') {
      selectNode(node.id, false);
      focusNodes([node.id]);
      composerInputRef.current?.focus();
      return;
    }

    const displayText = buildNodeActionDisplayText(action, node);
    const currentSnapshot = useSceneStore.getState().snapshot;

    if (dshConnected) {
      const llmPrompt = buildNodeActionPrompt(action, node, currentSnapshot);
      await handleLiveSend(llmPrompt, displayText);
      return;
    }

    const offline = buildOfflineNodeActionResult(action, node, currentSnapshot);
    if (offline.update) {
      const res = applyCanvasUpdate(offline.update);
      const nextTurn = useSceneStore.getState().activeTurnIndex;
      appendTurnMessages(
        displayText,
        res.ok ? offline.replyText : `Could not apply canvas update: ${res.error}`,
        res.ok ? nextTurn : undefined,
        res.ok ? res.diffSummary : undefined,
      );
      return;
    }

    appendTurnMessages(displayText, offline.replyText);
  };

  const handleRunSubagentPass = async (mode: 'critique' | 'declutter' | 'parallel') => {
    if (isSending || isTracing) return;

    const currentSnapshot = useSceneStore.getState().snapshot;
    if (currentSnapshot.nodeOrder.length === 0) return;

    const displayMap: Record<'critique' | 'declutter' | 'parallel', string> = {
      critique: 'Run Critique Subagent pass on canvas',
      declutter: 'Run Declutter Subagent to cluster crowded nodes',
      parallel: 'Run parallel Critique + Declutter Subagents on canvas',
    };
    const displayText = displayMap[mode];

    if (dshConnected) {
      const promptMap: Record<'critique' | 'declutter' | 'parallel', string> = {
        critique: 'Call `critique_canvas` to inspect the current scene via the Critique Subagent and draw burnt-amber warning circles on bottlenecks or risks. Summarize findings using [Node Label] chips.',
        declutter: 'Call `declutter_canvas` to spawn the Declutter Subagent and organize ungrouped nodes into clean semantic clusters. Summarize the clusters using [Node Label] chips.',
        parallel: 'Call `review_canvas_parallel` to spawn the Critique Subagent and Declutter Subagent concurrently, adding burnt-amber warning circles and clustering >12 nodes. Summarize changes with [Node Label] chips.',
      };
      await handleLiveSend(promptMap[mode], displayText);
      return;
    }

    const patches: CanvasUpdate[] = [];
    const notes: string[] = [];

    if (mode === 'declutter' || mode === 'parallel') {
      const decluttered = buildDeclutterCanvasUpdate(currentSnapshot);
      if (decluttered) {
        patches.push(decluttered.update);
        notes.push(decluttered.summary);
      }
    }
    if (mode === 'critique' || mode === 'parallel') {
      const critiqued = buildCritiqueCanvasUpdate(currentSnapshot);
      if (critiqued) {
        patches.push(critiqued.update);
        notes.push(critiqued.summary);
      }
    }

    if (patches.length === 0) {
      appendTurnMessages(displayText, 'Canvas already looks concise — no extra clustering or warning callouts needed.');
      return;
    }

    const combinedOps = patches.flatMap((patch) =>
      patch.action === 'patch_scene' ? patch.ops : [],
    );
    const res = applyCanvasUpdate({ action: 'patch_scene', ops: combinedOps });
    const nextTurn = useSceneStore.getState().activeTurnIndex;
    appendTurnMessages(
      displayText,
      res.ok ? notes.join(' ') : `Could not apply subagent patch: ${res.error}`,
      res.ok ? nextTurn : undefined,
      res.ok ? res.diffSummary : undefined,
    );
  };

  const handleGroundedWorkflow = (kind: 'blueprint' | 'research') => {
    if (isSending || isTracing) return;
    if (kind === 'blueprint') {
      if (dshConnected) {
        void handleLiveSend(
          'Call `codebase_to_blueprint` on `web/src` (using `fs` and `lsp` symbol references) to render our live repository architecture diagram and summarize key modules with [Node Label] chips.',
          'Codebase → Living Blueprint (web/src)',
        );
      } else {
        setInput('codebase_to_blueprint on web/src — connect a primary LLM in Provider Settings to run fs + lsp scanning.');
        composerInputRef.current?.focus();
      }
      return;
    }

    if (dshConnected) {
      setInput('Compare Redis Cluster vs Dragonfly vs PostgreSQL UNLOGGED tables with research_to_decision');
      composerInputRef.current?.focus();
    } else {
      appendTurnMessages(
        'Research → Decision Matrix',
        'Live Research → Decision Matrix uses `dsh` (`ctx.web` + `ctx.mcpManager`) to fetch live sources and MCP data without fabricating scores. Connect a primary LLM & search route in Provider Settings to run `research_to_decision`.',
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending || isTracing) return;
    const trimmed = input.trim();
    if (!trimmed && !pendingImage) return;

    const currentImage = pendingImage;
    setInput('');
    setPendingImage(null);

    // On-demand activation: baidu/Unlimited-SVG runs ONLY when an image is attached
    if (currentImage) {
      if (providerConfig.unlimitedSvg.enabled) {
        await runUnlimitedSvgTrace(currentImage.file, currentImage.previewUrl, trimmed);
        return;
      }
      appendTurnMessages(
        trimmed || 'Attached image',
        'baidu/Unlimited-SVG is currently disabled in Provider Settings. Enable it to trace images on demand.',
      );
      return;
    }

    // Strict on-demand gating: text-only messages bypass /api/unlimited-svg completely
    if (dshConnected && trimmed.length > 0) {
      if (activeSurface === 'traced_svg' && (selectedLayerId || layerManifest)) {
        const llmPrompt = buildManifestReasoningPrompt({
          userText: trimmed,
          focusedLayerId: selectedLayerId,
          layerManifest,
        });
        await handleLiveSend(llmPrompt, trimmed);
        return;
      }
      const promptForLlm = focusedCanvasNode
        ? buildFocusedNodePrompt({
            userText: trimmed,
            focusedNode: focusedCanvasNode,
            snapshot: useSceneStore.getState().snapshot,
          })
        : trimmed;
      await handleLiveSend(promptForLlm, trimmed);
      return;
    }

    const lower = trimmed.toLowerCase();

    if (lower === 'reset' || lower === 'restart') {
      setSurfaceOverride(null);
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
        setSurfaceOverride(null);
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
        setSurfaceOverride(null);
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

    if (activeSurface === 'traced_svg' && selectedLayerId) {
      const layerEntry = layerManifest?.layers.find((l) => l.id === selectedLayerId);
      const layerTag = layerEntry ? `<${layerEntry.tag}>` : 'vector';
      appendTurnMessages(
        trimmed,
        `Scoped to focused layer "${selectedLayerId}" (${layerTag}, ${layerManifest?.layers.length ?? 0} manifest layers). Connect a primary LLM in Provider Settings for live AI answers.`,
      );
      return;
    }

    const storeState = useSceneStore.getState();
    const nextDemoIndex = storeState.history.length - 1;
    if (nextDemoIndex >= 0 && nextDemoIndex < PHASE1_DEMO_STEPS.length) {
      setSurfaceOverride(null);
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

    if (focusedCanvasNode) {
      const offline = buildOfflineNodeActionResult(
        'explain',
        focusedCanvasNode,
        storeState.snapshot,
      );
      appendTurnMessages(
        trimmed,
        `Scoped to [${focusedCanvasNode.label}] (standby mode). ${offline.replyText}`,
      );
      return;
    }

    appendTurnMessages(
      trimmed,
      'All 4 Phase 1 demo patches are already loaded. Connect a primary LLM for live streaming, click any [Node Chip] or canvas card for actions, or try "add <service>", "focus <node>", and "reset".',
    );
  };

  const handleExportSvg = () => {
    const candidate =
      document.getElementById('vishwakarma-canvas-svg') ??
      tracedContainerRef.current?.querySelector('svg');
    if (!candidate || !(candidate instanceof SVGSVGElement)) return;

    downloadStandaloneSvg(candidate, {
      surfaceName: activeSurface,
      embedThemeStyles: true,
      backgroundFill: '#FDFBD4',
    });
  };

  const maxTurnIndex = Math.max(0, history.length - 1);
  const selectedSet = new Set(snapshot.selection.selectedNodeIds);
  const primarySelectedNodeId =
    snapshot.selection.selectedNodeIds[snapshot.selection.selectedNodeIds.length - 1] ?? null;
  const focusedCanvasNode =
    activeSurface !== 'traced_svg' && primarySelectedNodeId
      ? snapshot.nodes[primarySelectedNodeId]
      : undefined;
  const traceKb = (traceBytes / 1024).toFixed(1);

  return (
    <div className="min-h-screen flex flex-col">
      <TopHeaderBar
        activeSurface={activeSurface}
        turnLabel={`Turn ${activeTurnIndex}/${maxTurnIndex}`}
        providerConfig={providerConfig}
        dshConnected={dshConnected}
        hasActiveApiKey={hasActiveApiKey}
        surfaceSwitchDisabled={isSending || isTracing}
        onSelectSurface={(surface) => {
          setSurfaceOverride(null);
          if (surface === snapshot.activeSurface) return;
          applyCanvasUpdate({
            action: 'switch_surface',
            surface,
            reason: `Switched view to ${surface}`,
            carryOverIds: snapshot.nodeOrder,
          });
        }}
        onOpenProviders={() => setSettingsOpen(true)}
        onExportSvg={handleExportSvg}
      />

      <main className="flex-1 px-4 pb-4 pt-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px] lg:h-[calc(100vh-76px)]">
        {/* Left Pane (38% -> 4/5 cols): Tethered Chat */}
        <section
          onDragOver={handleChatDragOver}
          onDragLeave={handleChatDragLeave}
          onDrop={handleChatDrop}
          className="relative lg:col-span-5 xl:col-span-4 bg-white m3-card flex flex-col overflow-hidden min-h-[420px]"
          style={{
            border: isDragOver
              ? '2px dashed var(--amber)'
              : '1px solid rgba(113, 54, 0, 0.09)',
          }}
        >
          {isDragOver && (
            <div
              className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2"
              style={{ background: 'rgba(253, 251, 212, 0.92)' }}
            >
              <div
                className="w-11 h-11 m3-pill flex items-center justify-center"
                style={{ background: 'var(--amber)', color: 'var(--cream)' }}
              >
                <ImagePlus className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-espresso">
                Drop image to trace live SVG
              </p>
              <p className="text-xs text-cocoa">
                Activates baidu/Unlimited-SVG on demand
              </p>
            </div>
          )}

          <div
            className="px-5 pt-4 pb-3 flex items-center justify-between"
            style={{ borderBottom: '1px solid rgba(113, 54, 0, 0.08)' }}
          >
            <div>
              <h1 className="text-sm font-semibold text-espresso">Tethered Chat</h1>
              <p className="text-xs text-cocoa mt-0.5">
                Upload, paste, or drop an image to trace SVG live
              </p>
            </div>
            <span
              className="px-2.5 py-1 text-[11px] font-mono font-medium m3-pill"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              {activeSurface}
            </span>
          </div>

          {branches.length > 0 && (
            <div
              className="px-4 py-2 flex flex-wrap items-center gap-1.5"
              style={{
                background: 'rgba(244, 239, 228, 0.45)',
                borderBottom: '1px solid rgba(113, 54, 0, 0.08)',
              }}
            >
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-cocoa">
                <GitBranch className="w-3 h-3" />
                <span>Branches:</span>
              </span>
              {branches.map((branch) => {
                const isActive = branch.id === activeBranchId;
                return (
                  <button
                    key={branch.id}
                    type="button"
                    disabled={isSending || isTracing}
                    onClick={() => {
                      sessionIdRef.current = branch.id;
                      setActiveBranchId(branch.id);
                    }}
                    className="px-2 py-0.5 text-[10.5px] font-medium m3-pill transition-colors disabled:opacity-50"
                    style={
                      isActive
                        ? { background: 'var(--espresso)', color: 'var(--cream)' }
                        : { background: 'var(--tonal)', color: 'var(--espresso)' }
                    }
                    title={`Switch active session to ${branch.id}`}
                  >
                    {branch.label}
                  </button>
                );
              })}
            </div>
          )}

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
                      <p className="whitespace-pre-wrap">
                        {parseInlineNodeChips(msg.text, snapshot).map((segment, segIdx) => {
                          if (segment.type === 'text') {
                            return <span key={`txt-${msg.id}-${segIdx}`}>{segment.value}</span>;
                          }
                          const matchedNode = snapshot.nodes[segment.nodeId];
                          return (
                            <NodeChip
                              key={`ichip-${msg.id}-${segment.nodeId}-${segIdx}`}
                              inline
                              nodeId={segment.nodeId}
                              label={segment.label}
                              status={matchedNode?.status}
                              subtitle={matchedNode?.subtitle}
                              selected={selectedSet.has(segment.nodeId)}
                              hovered={snapshot.selection.hoveredNodeId === segment.nodeId}
                              onHoverChange={hoverNode}
                              onClick={handleFocusAndFlyToNode}
                            />
                          );
                        })}
                      </p>
                    </div>
                    {turnAvailable && msgTurnIndex !== undefined && (
                      <TurnDiffPill
                        turnIndex={msgTurnIndex}
                        isCurrentTurn={isCurrentTurn}
                        diffSummary={msg.diffSummary}
                        forking={forkingTurn === msgTurnIndex}
                        disabled={isSending || isTracing}
                        onScrub={(turnIdx) => {
                          setSurfaceOverride(null);
                          scrubToTurn(turnIdx);
                        }}
                        onFork={(turnIdx) => void handleForkTurn(turnIdx)}
                      />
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
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleGroundedWorkflow('blueprint')}
                  className="px-2 py-0.5 text-[10px] font-medium m3-pill transition-opacity hover:opacity-85"
                  style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                  title="Scan codebase via fs + lsp into Living Blueprint"
                >
                  Blueprint
                </button>
                <button
                  type="button"
                  onClick={() => handleGroundedWorkflow('research')}
                  className="px-2 py-0.5 text-[10px] font-medium m3-pill transition-opacity hover:opacity-85"
                  style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                  title="Run web + mcp research into Decision Matrix"
                >
                  Research
                </button>
                {maxTurnIndex > 0 && Array.from({ length: maxTurnIndex }, (_, idx) => {
                  const turnIdx = idx + 1;
                  const active = turnIdx === activeTurnIndex;
                  return (
                    <button
                      key={`chat-turn-${turnIdx}`}
                      type="button"
                      onClick={() => {
                        setSurfaceOverride(null);
                        scrubToTurn(turnIdx);
                      }}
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
            </div>

            {snapshot.nodeOrder.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                {snapshot.nodeOrder.map((nodeId) => {
                  const node = snapshot.nodes[nodeId];
                  if (!node) return null;
                  return (
                    <NodeChip
                      key={`chip-${node.id}`}
                      nodeId={node.id}
                      label={node.label}
                      status={node.status}
                      subtitle={node.subtitle}
                      selected={selectedSet.has(node.id)}
                      hovered={snapshot.selection.hoveredNodeId === node.id}
                      onHoverChange={hoverNode}
                      onClick={handleFocusAndFlyToNode}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Floating Google-Style Pill Composer with On-Demand Image Upload */}
          <div className="p-3.5 pt-2 space-y-2">
            {(pendingImage || selectedLayerId || focusedCanvasNode || pendingManualEdits.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {pendingManualEdits.length > 0 && (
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
                      {pendingManualEdits.length}{' '}
                      {pendingManualEdits.length === 1 ? 'manual edit' : 'manual edits'} queued
                    </span>
                    <button
                      type="button"
                      onClick={() => clearManualEdits()}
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
                      onClick={() => setPendingImage(null)}
                      aria-label="Remove image"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {focusedCanvasNode && (
                  <span
                    data-focused-pin={focusedCanvasNode.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                    style={{
                      background: 'var(--espresso)',
                      color: 'var(--cream)',
                    }}
                  >
                    <span>Focused: {focusedCanvasNode.label}</span>
                    <button
                      type="button"
                      onClick={() => selectNode(null)}
                      aria-label={`Clear focused node ${focusedCanvasNode.label}`}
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
              onPaste={handleComposerPaste}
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
                ref={composerInputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  selectedLayerId && activeSurface === 'traced_svg'
                    ? `Ask primary LLM about "${selectedLayerId}" (manifest only)...`
                    : focusedCanvasNode
                      ? `Ask about "${focusedCanvasNode.label}"...`
                      : dshConnected
                        ? 'Ask dsh to build or morph a living canvas...'
                        : 'Explore patches ("next", "add cache", "focus orders-db") or upload an image...'
                }
                className="flex-1 bg-transparent text-sm outline-none text-espresso"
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
        </section>

        {/* Right Pane: Living Pure-SVG Canvas */}
        <section
          className="lg:col-span-7 xl:col-span-8 dot-grid m3-card relative flex flex-col overflow-hidden min-h-[540px]"
          style={{ border: '1px solid rgba(113, 54, 0, 0.14)' }}
        >
          {activeSurface === 'traced_svg' ? (
            <div className="relative flex-1 w-full flex flex-col min-h-[540px]">
              {/* Top HUD: Live Progress + Cancel Trace + Surface Switch */}
              <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
                <div
                  className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1.5 m3-pill shadow-sm"
                  style={{
                    background: 'rgba(255, 255, 255, 0.94)',
                    border: '1px solid rgba(113, 54, 0, 0.16)',
                    backdropFilter: 'blur(8px)',
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: isTracing ? 'var(--amber)' : '#16A34A' }}
                  />
                  <span className="font-mono text-[11px] font-medium text-espresso">
                    {isTracing
                      ? `Streaming SVG · ${traceKb} KB · ${traceLayerCount} layers`
                      : `Traced SVG · ${traceKb} KB · ${traceLayerCount} layers`}
                  </span>

                  {isTracing && (
                    <button
                      type="button"
                      onClick={handleCancelTrace}
                      className="px-3 py-1 text-[11px] font-semibold m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-90"
                      style={{ background: '#C05800', color: '#FDFBD4' }}
                    >
                      <Square className="w-2.5 h-2.5 fill-current" />
                      <span>Cancel Trace</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSurfaceOverride(null);
                    setSelectedLayerId(null);
                  }}
                  className="pointer-events-auto px-3 py-1.5 text-[11px] font-medium m3-pill shadow-sm transition-opacity hover:opacity-90"
                  style={{
                    background: 'rgba(255, 255, 255, 0.94)',
                    color: 'var(--espresso)',
                    border: '1px solid rgba(113, 54, 0, 0.16)',
                  }}
                >
                  Back to Scene
                </button>
              </div>

              {/* Non-blocking Chocolate Truffle Offline / Error Banner */}
              {traceError && (
                <div
                  role="alert"
                  className="mx-4 mt-16 z-10 p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-sm"
                  style={{
                    background: '#FFFFFF',
                    border: '1.5px solid var(--amber)',
                    color: 'var(--espresso)',
                  }}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <AlertCircle className="w-4 h-4 text-amberInk shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-espresso">
                        baidu/Unlimited-SVG Endpoint Unavailable
                      </div>
                      <p className="text-xs text-cocoa mt-0.5 leading-relaxed">
                        {traceError}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="px-3.5 py-1.5 text-xs font-semibold m3-pill inline-flex items-center gap-1.5 transition-opacity hover:opacity-90"
                      style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Open Provider Settings</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTraceError(null)}
                      className="px-2.5 py-1.5 text-xs font-medium m3-pill"
                      style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {/* Interactive Sanitized SVG Canvas */}
              <div
                className="flex-1 w-full flex items-center justify-center p-6 pt-16 pb-16 overflow-auto"
                onClick={(e) => {
                  const target = (e.target as HTMLElement).closest('[data-svg-id]');
                  if (target) {
                    setSelectedLayerId(target.getAttribute('data-svg-id'));
                  } else {
                    setSelectedLayerId(null);
                  }
                }}
              >
                {tracedSvgHtml ? (
                  <div
                    ref={tracedContainerRef}
                    className="traced-svg-canvas w-full max-w-[720px] flex items-center justify-center"
                    dangerouslySetInnerHTML={{ __html: tracedSvgHtml }}
                  />
                ) : (
                  <div className="text-center space-y-2 max-w-sm">
                    <div
                      className="w-10 h-10 m3-pill mx-auto flex items-center justify-center"
                      style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                    >
                      <Layers className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-espresso">
                      {isTracing
                        ? 'Waiting for first SVG vector stroke…'
                        : traceError
                          ? 'Check your Kaggle Cloudflare Tunnel URL in Provider Settings.'
                          : 'Upload, paste, or drop an image to render live SVG vectors.'}
                    </p>
                  </div>
                )}
              </div>

              {/* Floating Trace -> Reason Action Toolbar (sends manifest + focusedLayerId only) */}
              {selectedLayerId && !isTracing && (
                <div className="pointer-events-none absolute bottom-4 left-3 right-3 z-10 flex justify-center">
                  <div
                    className="pointer-events-auto flex flex-wrap items-center gap-1.5 px-3 py-1.5 m3-pill shadow-md"
                    style={{
                      background: 'rgba(255, 255, 255, 0.96)',
                      border: '1px solid rgba(113, 54, 0, 0.18)',
                      backdropFilter: 'blur(8px)',
                    }}
                  >
                    <span
                      className="px-2 py-0.5 text-[11px] font-mono font-semibold m3-pill"
                      style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                    >
                      {selectedLayerId}
                    </span>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => void handleLayerAction('explain')}
                      className="px-2.5 py-1 text-xs font-medium m3-pill inline-flex items-center gap-1 transition-colors hover:opacity-85 disabled:opacity-50"
                      style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                    >
                      <MessageSquareText className="w-3 h-3 text-cocoa" />
                      <span>Explain</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => void handleLayerAction('expand')}
                      className="px-2.5 py-1 text-xs font-medium m3-pill inline-flex items-center gap-1 transition-colors hover:opacity-85 disabled:opacity-50"
                      style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                    >
                      <Sparkles className="w-3 h-3 text-cocoa" />
                      <span>Expand</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => void handleLayerAction('critique')}
                      className="px-2.5 py-1 text-xs font-medium m3-pill inline-flex items-center gap-1 transition-colors hover:opacity-85 disabled:opacity-50"
                      style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                    >
                      <Wand2 className="w-3 h-3 text-amberInk" />
                      <span>Critique</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => void handleLayerAction('convert_to_graph')}
                      className="px-3 py-1 text-xs font-semibold m3-pill inline-flex items-center gap-1 transition-opacity hover:opacity-90 disabled:opacity-50"
                      style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
                    >
                      <GitBranch className="w-3 h-3" />
                      <span>Convert to Graph</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <CanvasStage
              dshConnected={dshConnected}
              actionsDisabled={isSending || isTracing}
              onNodeAction={(action, node) => void handleCanvasNodeAction(action, node)}
              onRunSubagentPass={(mode) => void handleRunSubagentPass(mode)}
            />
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
                  ? `Streaming SVG · ${traceKb} KB · ${traceLayerCount} layers`
                  : tracedSvgHtml && activeSurface !== 'traced_svg'
                    ? 'Unlimited-SVG standby ·'
                    : 'Unlimited-SVG standby (activates only on image upload)'}
              </span>
              {tracedSvgHtml && activeSurface !== 'traced_svg' && (
                <button
                  type="button"
                  onClick={() => setSurfaceOverride('traced_svg')}
                  className="px-2 py-0.5 text-[11px] font-medium m3-pill"
                  style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                >
                  View Traced SVG
                </button>
              )}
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
        configuredProviders={configuredProviders}
        onClose={() => setSettingsOpen(false)}
        onSave={(next, meta) => {
          saveProviderConfig(next);
          setProviderConfig(next);
          if (meta?.configuredProviders) {
            setConfiguredProviders(meta.configuredProviders);
          }
          if (meta?.hasActiveApiKey !== undefined) {
            setHasActiveApiKey(meta.hasActiveApiKey);
          }
          void checkDshHealth().then((status) => {
            setDshConnected(status.connected);
            if (status.hasApiKey !== undefined) {
              setHasActiveApiKey(status.hasApiKey);
            }
          });
        }}
      />
    </div>
  );
}
