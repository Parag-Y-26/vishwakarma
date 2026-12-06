import { z } from 'zod';
import { DshEventSchema, DshRunRequestSchema, type DshEvent, type DshRunRequest } from './dshEvents';
import type { ProviderConfig } from './providers';

const DSH_API_BASE = process.env.NEXT_PUBLIC_DSH_URL ?? '/api/dsh';

const DshHealthSchema = z.object({
  connected: z.boolean(),
  endpoint: z.string(),
  error: z.string().optional(),
});

export interface DshHealthStatus {
  connected: boolean;
  endpoint: string;
  error?: string;
}

const DSH_HEALTH_TIMEOUT_MS = 32_000;

export async function checkDshHealth(): Promise<DshHealthStatus> {
  try {
    const res = await fetch(`${DSH_API_BASE}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(DSH_HEALTH_TIMEOUT_MS),
    });
    const parsed = DshHealthSchema.safeParse(await res.json());
    if (!res.ok || !parsed.success) {
      return { connected: false, endpoint: DSH_API_BASE, error: 'dsh health check failed' };
    }
    return parsed.data;
  } catch {
    return { connected: false, endpoint: DSH_API_BASE, error: 'dsh is unavailable' };
  }
}

export async function syncProviderToDsh(config: ProviderConfig): Promise<boolean> {
  try {
    const res = await fetch(`${DSH_API_BASE}/provider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: config.providerId,
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        modelId: config.modelId,
      }),
    });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return typeof body === 'object' && body !== null && 'synced' in body && body.synced === true;
  } catch {
    return false;
  }
}

function parseSseFrame(frame: string): DshEvent | null {
  const data = frame
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
  if (!data) return null;
  const parsed = DshEventSchema.safeParse(JSON.parse(data));
  if (!parsed.success) throw new Error('Received an invalid dsh stream event');
  return parsed.data;
}

async function* parseEventStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<DshEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    while (true) {
      const boundaryMatch = /\r?\n\r?\n/.exec(buffer);
      if (!boundaryMatch) break;
      const frame = buffer.slice(0, boundaryMatch.index);
      buffer = buffer.slice(boundaryMatch.index + boundaryMatch[0].length);
      const event = parseSseFrame(frame);
      if (event) yield event;
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    const event = parseSseFrame(buffer);
    if (event) yield event;
  }
}

/** Send one prompt and yield validated server-sent events until completion. */
export async function* streamDshPrompt(
  input: DshRunRequest,
  signal?: AbortSignal,
): AsyncGenerator<DshEvent> {
  const request = DshRunRequestSchema.parse(input);
  const response = await fetch(`${DSH_API_BASE}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`dsh prompt failed (${response.status}): ${detail}`);
  }
  if (!response.body) throw new Error('dsh prompt returned no event stream');
  yield* parseEventStream(response.body);
}
