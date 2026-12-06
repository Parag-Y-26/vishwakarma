import { z } from 'zod';
import {
  MAX_MANIFEST_LAYERS,
  buildLayerManifest,
  extractProgressiveSvg,
  type SvgLayerManifest,
  type SvgLayerSummary,
} from '../../../web/src/lib/unlimitedSvgCore.ts';

export {
  MAX_MANIFEST_LAYERS,
  buildLayerManifest,
  extractProgressiveSvg,
  type SvgLayerManifest,
  type SvgLayerSummary,
};

/**
 * Vishwakarma Cordis Plugin for baidu/Unlimited-SVG
 * Repo: https://github.com/baidu/Unlimited-SVG
 * Model: https://huggingface.co/baidu/Unlimited-SVG
 *
 * Activates ONLY when a chat turn includes an image attachment.
 * Zero overhead on text-only turns.
 */

export const UnlimitedSvgConfigSchema = z.object({
  enabled: z.boolean().default(true),
  activateOnImageOnly: z.literal(true).default(true),
  model: z.string().default('baidu/Unlimited-SVG'),
  endpoint: z.string().url().default('http://127.0.0.1:8000/v1'),
  apiKey: z.string().optional(),
  diagramTemperature: z.number().min(0).max(1).default(0.1),
  photoTemperature: z.number().min(0).max(1).default(0.6),
  maxTokens: z.number().int().positive().default(16384),
});

export type UnlimitedSvgConfig = z.infer<typeof UnlimitedSvgConfigSchema>;

export interface ImageTurnPayload {
  /** Base64 data URL already padded to 2048x2048 gray (#7F7F7F) with white alpha composite */
  preparedImageDataUrl: string;
  imageKind: 'diagram' | 'photo';
  userPrompt?: string;
}

export interface StreamSvgCallbacks {
  onToken: (chunk: string, accumulatedSvg: string) => void;
  onComplete: (finalSvg: string, layerManifest: SvgLayerManifest) => void;
  onError: (err: Error) => void;
}

export interface UnlimitedSvgDeliverable {
  id: string;
  surface: 'traced_svg';
  svg: string;
  layerManifest: SvgLayerManifest;
  imageMode: 'diagram' | 'photo';
  createdAt: number;
}

export interface UnlimitedSvgContextSummary {
  surface: 'traced_svg';
  layerManifest: SvgLayerManifest;
  deliverableId?: string;
  focusedLayerId?: string | null;
}

export interface UnlimitedSvgPluginContext {
  effect?: (fn: () => () => void) => void;
  on?: (event: string, listener: (...args: unknown[]) => unknown) => () => void;
  deliverables?: {
    store?: (record: UnlimitedSvgDeliverable) => void;
    set?: (key: string, value: unknown) => void;
  };
  context?: {
    expose?: (key: string, value: unknown) => void;
    setSummary?: (summary: UnlimitedSvgContextSummary) => void;
  };
}

/**
 * Persists full traced SVG in `deliverables` while exposing ONLY the compact
 * `layerManifest` summary to LLM `context`.
 */
export function storeTracedSvgResult(
  ctx: UnlimitedSvgPluginContext,
  input: {
    svg: string;
    imageMode?: 'diagram' | 'photo';
    deliverableId?: string;
    focusedLayerId?: string | null;
  },
): {
  deliverable: UnlimitedSvgDeliverable;
  contextSummary: UnlimitedSvgContextSummary;
} {
  const finalSvg = extractProgressiveSvg(input.svg, true) || input.svg;
  const layerManifest = buildLayerManifest(finalSvg);
  const deliverableId =
    input.deliverableId ?? `traced-svg-${Date.now()}`;

  const deliverable: UnlimitedSvgDeliverable = {
    id: deliverableId,
    surface: 'traced_svg',
    svg: finalSvg,
    layerManifest,
    imageMode: input.imageMode ?? 'diagram',
    createdAt: Date.now(),
  };

  const contextSummary: UnlimitedSvgContextSummary = {
    surface: 'traced_svg',
    layerManifest,
    deliverableId,
    ...(input.focusedLayerId !== undefined
      ? { focusedLayerId: input.focusedLayerId }
      : {}),
  };

  ctx.deliverables?.store?.(deliverable);
  ctx.deliverables?.set?.(deliverableId, deliverable);
  ctx.context?.setSummary?.(contextSummary);
  ctx.context?.expose?.('unlimitedSvg', contextSummary);

  return { deliverable, contextSummary };
}

/**
 * Calls a vLLM / SGLang OpenAI-compatible baidu/Unlimited-SVG endpoint
 * using the official "<image> SVG:" contract and streams SVG chunks live.
 */
export async function streamUnlimitedSvg(
  config: UnlimitedSvgConfig,
  payload: ImageTurnPayload,
  callbacks: StreamSvgCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const temperature =
    payload.imageKind === 'diagram'
      ? config.diagramTemperature
      : config.photoTemperature;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  try {
    const res = await fetch(`${config.endpoint.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: config.model,
        stream: true,
        temperature,
        max_tokens: config.maxTokens,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: payload.preparedImageDataUrl } },
              { type: 'text', text: '<image> SVG:' },
            ],
          },
        ],
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Unlimited-SVG endpoint error (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let raw = '';

    const processLine = (line: string): boolean => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return false;
      const data = trimmed.slice(5).trim();
      if (!data) return false;
      if (data === '[DONE]') return true;
      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed?.choices?.[0]?.delta?.content ?? '';
        if (delta) {
          raw += delta;
          callbacks.onToken(delta, extractProgressiveSvg(raw));
        }
      } catch {
        // Ignore partial SSE JSON frames
      }
      return false;
    };

    let doneStreaming = false;
    while (!doneStreaming) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        if (processLine(line)) {
          doneStreaming = true;
          break;
        }
        newlineIndex = buffer.indexOf('\n');
      }
    }

    buffer += decoder.decode();
    if (buffer.trim() && !doneStreaming) {
      for (const tail of buffer.split(/\r?\n/)) {
        if (processLine(tail)) break;
      }
    }

    const finalSvg = extractProgressiveSvg(raw, true);
    callbacks.onComplete(finalSvg, buildLayerManifest(finalSvg));
  } catch (err) {
    callbacks.onError(err instanceof Error ? err : new Error(String(err)));
  }
}

export const name = 'vishwakarma-unlimited-svg';

export function apply(
  ctx: UnlimitedSvgPluginContext,
  rawConfig: Partial<UnlimitedSvgConfig> = {},
) {
  const config = UnlimitedSvgConfigSchema.parse(rawConfig);
  if (!config.enabled) return;

  // Mount conditionally: activates ONLY when an incoming turn has an image attachment
  ctx.effect?.(() => {
    const disposeTurn = ctx.on?.('turn/before-llm', (turn: unknown) => {
      const t = turn as {
        attachments?: Array<{ mimeType?: string }>;
        layerManifest?: SvgLayerManifest;
        focusedLayerId?: string | null;
      };
      const hasImage = Boolean(
        t?.attachments?.some((att) => att.mimeType?.startsWith('image/')),
      );
      if (!hasImage) {
        // Bypass completely on text-only turns; expose only compact layerManifest if reasoning over traced_svg
        if (t?.layerManifest) {
          const summary: UnlimitedSvgContextSummary = {
            surface: 'traced_svg',
            layerManifest: t.layerManifest,
            ...(t.focusedLayerId !== undefined
              ? { focusedLayerId: t.focusedLayerId }
              : {}),
          };
          ctx.context?.setSummary?.(summary);
          ctx.context?.expose?.('unlimitedSvg', summary);
        }
        return undefined;
      }

      if (!config.activateOnImageOnly) return undefined;

      // Route image attachment to streamUnlimitedSvg and emit surface: "traced_svg"
      return {
        specialist: 'vishwakarma-unlimited-svg',
        activateOnImageOnly: config.activateOnImageOnly,
        model: config.model,
        surface: 'traced_svg' as const,
      };
    });

    const disposeComplete = ctx.on?.('unlimited-svg/complete', (event: unknown) => {
      const payload = event as {
        svg?: string;
        imageMode?: 'diagram' | 'photo';
        deliverableId?: string;
        focusedLayerId?: string | null;
      };
      if (!payload?.svg) return undefined;
      return storeTracedSvgResult(ctx, {
        svg: payload.svg,
        imageMode: payload.imageMode,
        deliverableId: payload.deliverableId,
        focusedLayerId: payload.focusedLayerId,
      });
    });

    return () => {
      disposeTurn?.();
      disposeComplete?.();
    };
  });
}
