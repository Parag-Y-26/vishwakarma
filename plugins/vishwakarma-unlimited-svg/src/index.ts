import { z } from 'zod';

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
  maxTokens: z.number().int().positive().default(30000),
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
  onComplete: (finalSvg: string) => void;
  onError: (err: Error) => void;
}

/**
 * Calls a vLLM / SGLang OpenAI-compatible baidu/Unlimited-SVG endpoint
 * using the official "<image> SVG:" contract and streams SVG chunks live.
 */
export async function streamUnlimitedSvg(
  config: UnlimitedSvgConfig,
  payload: ImageTurnPayload,
  callbacks: StreamSvgCallbacks,
  signal?: AbortSignal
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
    const res = await fetch(`${config.endpoint.replace(/\/$/, '')}/chat/completions`, {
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
    let raw = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim();
        if (data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data);
          const delta: string = parsed?.choices?.[0]?.delta?.content ?? '';
          if (delta) {
            raw += delta;
            callbacks.onToken(delta, extractProgressiveSvg(raw));
          }
        } catch {
          // Ignore partial SSE JSON frames
        }
      }
    }

    callbacks.onComplete(extractProgressiveSvg(raw, true));
  } catch (err) {
    callbacks.onError(err instanceof Error ? err : new Error(String(err)));
  }
}

/**
 * Extracts valid progressive <svg>...</svg> markup during streaming
 * so the frontend can paint vector strokes in real time.
 */
export function extractProgressiveSvg(raw: string, complete = false): string {
  const start = raw.indexOf('<svg');
  if (start === -1) return '';
  let body = raw.slice(start);
  const end = body.indexOf('</svg>');
  if (end !== -1) {
    return body.slice(0, end + 6);
  }
  if (!complete) {
    // Close any open SVG safely for live progressive preview
    const lastClosedTag = body.lastIndexOf('>');
    if (lastClosedTag > 0) {
      body = body.slice(0, lastClosedTag + 1);
    }
    return `${body}</svg>`;
  }
  return `${body}</svg>`;
}

export const name = 'vishwakarma-unlimited-svg';

export function apply(
  ctx: {
    effect?: (fn: () => () => void) => void;
    on?: (event: string, listener: (...args: unknown[]) => unknown) => () => void;
  },
  rawConfig: Partial<UnlimitedSvgConfig> = {}
) {
  const config = UnlimitedSvgConfigSchema.parse(rawConfig);
  if (!config.enabled) return;

  // Mount conditionally: activates ONLY when an incoming turn has an image attachment
  ctx.effect?.(() => {
    const dispose = ctx.on?.('turn/before-llm', (turn: unknown) => {
      const t = turn as { attachments?: Array<{ mimeType?: string }> };
      const hasImage = Boolean(
        t?.attachments?.some((att) => att.mimeType?.startsWith('image/'))
      );
      if (!hasImage) {
        // Bypass completely on text-only turns
        return;
      }
      // Route image attachment to streamUnlimitedSvg and emit surface: "traced_svg"
      return { specialist: 'vishwakarma-unlimited-svg', model: config.model };
    });

    return () => {
      dispose?.();
    };
  });
}
