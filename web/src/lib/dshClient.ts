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

export async function checkDshHealth(): Promise<DshHealthStatus> {
  try {
    const res = await fetch(`${DSH_API_BASE}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(3000),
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
      const boundary = buffer.indexOf('\n\n');
      if (boundary < 0) break;
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const data = frame.split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      const parsed = DshEventSchema.safeParse(JSON.parse(data));
      if (!parsed.success) throw new Error('Received an invalid dsh stream event');
      yield parsed.data;
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    const data = buffer.replace(/^data:\s*/gm, '').trim();
    if (data) {
      const parsed = DshEventSchema.parse(JSON.parse(data));
      yield parsed;
    }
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
