import { z } from 'zod';
import type { CanvasUpdate } from '@/types/scene';
import {
  extractProgressiveSvg,
  makeSvgInteractive,
  type InteractiveSvgResult,
  type SvgLayerManifest,
} from './unlimitedSvgPrep';
import { trimToLastCompleteSvgElement } from './universalSvgPrompt';

export const STREAM_THROTTLE_MS = 150;

export type LayerReasoningAction =
  | 'explain'
  | 'expand'
  | 'critique'
  | 'convert_to_graph';

export interface TraceProgressSnapshot extends InteractiveSvgResult {
  bytes: number;
}

export class UnlimitedSvgHttpError extends Error {
  readonly status: number;
  readonly detail?: string;

  constructor(status: number, message: string, detail?: string) {
    super(message);
    this.name = 'UnlimitedSvgHttpError';
    this.status = status;
    this.detail = detail;
  }
}

const SseDeltaSchema = z.object({
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

export interface StreamUnlimitedSvgTraceParams {
  preparedImageDataUrl: string;
  endpoint?: string;
  apiKey?: string;
  imageMode: 'diagram' | 'photo';
  model?: string;
  /** Route through the active dsh provider (NIM/OpenRouter/OpenAI/etc.) instead of a Kaggle tunnel. */
  useActiveProvider?: boolean;
  /** Automatically chain follow-up takes when a complex SVG truncates before `</svg>`. */
  autoContinue?: boolean;
  /** Maximum chained takes when `autoContinue` is enabled (default 4, capped at 6). */
  maxTakes?: number;
  signal: AbortSignal;
  throttleMs?: number;
  fetchImpl?: typeof fetch;
  onProgress: (snapshot: TraceProgressSnapshot) => void;
}

function adaptiveThrottleMs(baseThrottleMs: number, bytes: number): number {
  if (bytes > 65_536) return Math.max(baseThrottleMs, 650);
  if (bytes > 24_576) return Math.max(baseThrottleMs, 350);
  return baseThrottleMs;
}

/**
 * Streams SSE tokens from `/api/unlimited-svg`, extracts progressive `<svg>` markup,
 * sanitizes via `makeSvgInteractive`, and scales DOM throttle adaptively with payload size.
 */
export async function streamUnlimitedSvgTrace(
  params: StreamUnlimitedSvgTraceParams,
): Promise<TraceProgressSnapshot> {
  const fetchFn = params.fetchImpl ?? fetch;
  const baseThrottleMs = params.throttleMs ?? STREAM_THROTTLE_MS;
  const maxTakes = params.autoContinue
    ? Math.min(6, Math.max(1, Math.round(params.maxTakes ?? 4)))
    : 1;

  const byteEncoder = new TextEncoder();
  let rawSvgText = '';
  let totalBytes = 0;
  let lastEmitAt = 0;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;

  const buildSnapshot = (complete: boolean): TraceProgressSnapshot => {
    const extracted = extractProgressiveSvg(rawSvgText, complete);
    const interactive = extracted
      ? makeSvgInteractive(extracted)
      : { html: '', layerIds: [], layerManifest: { viewBox: null, layers: [] } };
    return {
      ...interactive,
      bytes: totalBytes,
    };
  };

  const flushThrottled = () => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    lastEmitAt = Date.now();
    params.onProgress(buildSnapshot(false));
  };

  const scheduleUpdate = () => {
    const effectiveThrottle = adaptiveThrottleMs(baseThrottleMs, totalBytes);
    const elapsed = Date.now() - lastEmitAt;
    if (elapsed >= effectiveThrottle) {
      flushThrottled();
      return;
    }
    if (pendingTimer === null) {
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        if (!params.signal.aborted) {
          lastEmitAt = Date.now();
          params.onProgress(buildSnapshot(false));
        }
      }, Math.max(0, effectiveThrottle - elapsed));
    }
  };

  const processLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return false;
    const data = trimmed.slice(5).trim();
    if (!data) return false;
    if (data === '[DONE]') return true;

    try {
      const parsed = SseDeltaSchema.safeParse(JSON.parse(data));
      const delta = parsed.success ? parsed.data.choices?.[0]?.delta?.content : undefined;
      if (delta) {
        rawSvgText += delta;
        totalBytes += byteEncoder.encode(delta).byteLength;
        scheduleUpdate();
      }
    } catch {
      // Ignore partial or non-JSON SSE frames
    }
    return false;
  };

  const trimmedEndpoint = params.endpoint?.trim();

  try {
    for (let takeIndex = 1; takeIndex <= maxTakes; takeIndex += 1) {
      if (params.signal.aborted) break;
      const partialSvg = takeIndex > 1 ? trimToLastCompleteSvgElement(rawSvgText) : undefined;
      if (takeIndex > 1) {
        if (!partialSvg) break;
        rawSvgText = partialSvg;
      }

      const response = await fetchFn('/api/unlimited-svg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: params.signal,
        body: JSON.stringify({
          preparedImageDataUrl: params.preparedImageDataUrl,
          ...(trimmedEndpoint ? { endpoint: trimmedEndpoint } : {}),
          ...(params.apiKey?.trim() ? { apiKey: params.apiKey.trim() } : {}),
          imageMode: params.imageMode,
          ...(params.model ? { model: params.model } : {}),
          ...(params.useActiveProvider ? { useActiveProvider: true } : {}),
          ...(partialSvg ? { partialSvg, takeIndex } : {}),
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
          detail?: string;
        } | null;
        throw new UnlimitedSvgHttpError(
          response.status,
          payload?.error ?? `Unlimited-SVG request failed (HTTP ${response.status})`,
          payload?.detail,
        );
      }

      if (!response.body) {
        throw new UnlimitedSvgHttpError(503, 'Unlimited-SVG returned no event stream.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let doneStreaming = false;
      const lengthBeforeTake = rawSvgText.length;

      try {
        while (!doneStreaming) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });

          let newlineIndex = sseBuffer.indexOf('\n');
          while (newlineIndex !== -1) {
            const line = sseBuffer.slice(0, newlineIndex);
            sseBuffer = sseBuffer.slice(newlineIndex + 1);
            if (processLine(line)) {
              doneStreaming = true;
              break;
            }
            newlineIndex = sseBuffer.indexOf('\n');
          }
        }

        sseBuffer += decoder.decode();
        if (sseBuffer.trim().length > 0 && !doneStreaming) {
          for (const tailLine of sseBuffer.split(/\r?\n/)) {
            if (processLine(tailLine)) break;
          }
        }
      } finally {
        reader.releaseLock();
      }

      // Stop chaining if </svg> closed or the model produced no additional tokens
      if (/<\/svg>/i.test(rawSvgText) || rawSvgText.length === lengthBeforeTake) {
        break;
      }
    }

    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }

    return buildSnapshot(true);
  } catch (error) {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (params.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
      const partial = buildSnapshot(true);
      if (partial.html) {
        params.onProgress(partial);
      }
    }
    throw error;
  } finally {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }
}

const ACTION_INSTRUCTIONS: Record<LayerReasoningAction, string> = {
  explain:
    'Explain what the focused SVG layer represents and how it relates to the surrounding layers in the manifest.',
  expand:
    'Expand on the focused SVG layer by proposing semantic sub-components or richer visual structure via update_canvas if helpful.',
  critique:
    'Critique the focused SVG layer for clarity, bottlenecks, visual balance, or missing elements based on the manifest.',
  convert_to_graph:
    'Convert this traced SVG manifest into an interactive Vishwakarma Graph surface by calling update_canvas with action="switch_surface", surface="graph", nodes derived from the manifest layers, meaningful edges, and focusIds targeting the focused layer.',
};

/**
 * Builds a compact reasoning prompt carrying ONLY `layerManifest` + `focusedLayerId`
 * (never raw 15,000-token SVG markup) for the primary chat LLM.
 */
export function buildManifestReasoningPrompt(options: {
  action?: LayerReasoningAction;
  userText?: string;
  focusedLayerId: string | null;
  layerManifest: SvgLayerManifest | null;
}): string {
  const manifest = options.layerManifest ?? { viewBox: null, layers: [] };
  const contextPayload = JSON.stringify({
    surface: 'traced_svg',
    focusedLayerId: options.focusedLayerId,
    layerManifest: manifest,
  });

  const instruction = options.action
    ? ACTION_INSTRUCTIONS[options.action]
    : options.userText?.trim() || 'Analyze the focused SVG layer.';

  return [
    instruction,
    'Use ONLY this compact traced_svg layer manifest context (raw SVG omitted):',
    contextPayload,
  ].join('\n\n');
}

/**
 * Offline fallback converting a compact `layerManifest` into a valid `switch_surface`
 * Graph update when `dsh` is in standby.
 */
export function buildGraphUpdateFromManifest(
  manifest: SvgLayerManifest | null,
  focusedLayerId: string | null,
): CanvasUpdate {
  const sourceLayers = (manifest?.layers ?? []).slice(0, 12);
  if (sourceLayers.length === 0) {
    const fallbackId = focusedLayerId || 'traced-root';
    return {
      action: 'switch_surface',
      surface: 'graph',
      reason: 'Converted traced SVG selection into an interactive Graph surface',
      payload: {
        nodes: [
          {
            id: fallbackId,
            label: fallbackId,
            subtitle: 'Traced SVG layer',
            kind: 'entity',
            status: 'active',
          },
        ],
        focusIds: [fallbackId],
      },
    };
  }

  const nodes = sourceLayers.map((layer) => ({
    id: layer.id,
    label: layer.id,
    subtitle: `<${layer.tag}> layer`,
    kind: layer.tag === 'g' ? 'group' : 'shape',
    status: (layer.id === focusedLayerId ? 'active' : 'normal') as 'active' | 'normal',
  }));

  const edges = sourceLayers.slice(1).map((layer, index) => {
    const prev = sourceLayers[index];
    return {
      id: `e-traced-${index + 1}`,
      source: prev.id,
      target: layer.id,
      label: 'layer',
    };
  });

  const focusIds =
    focusedLayerId && nodes.some((n) => n.id === focusedLayerId)
      ? [focusedLayerId]
      : [nodes[0].id];

  return {
    action: 'switch_surface',
    surface: 'graph',
    reason: 'Converted traced SVG layer manifest into interactive Graph nodes',
    payload: {
      nodes,
      edges,
      focusIds,
    },
  };
}
