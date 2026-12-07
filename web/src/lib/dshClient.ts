import { z } from 'zod';
import { DshEventSchema, DshRunRequestSchema, type DshEvent, type DshRunRequest } from './dshEvents';
import { ProviderIdSchema, type ProviderConfig, type ProviderId } from './providers';

const DSH_API_BASE = process.env.NEXT_PUBLIC_DSH_URL ?? '/api/dsh';

const DshHealthSchema = z.object({
  connected: z.boolean(),
  endpoint: z.string(),
  providerId: ProviderIdSchema.optional(),
  hasApiKey: z.boolean().optional(),
  error: z.string().optional(),
});

export interface DshHealthStatus {
  connected: boolean;
  endpoint: string;
  providerId?: ProviderId;
  hasApiKey?: boolean;
  error?: string;
}

const ConfiguredProvidersSchema = z.record(z.string(), z.boolean());

const DshProviderStatusSchema = z.object({
  preferences: z.object({
    providerId: ProviderIdSchema,
    baseUrl: z.string().url(),
    modelId: z.string().min(1),
  }),
  configuredProviders: ConfiguredProvidersSchema,
  hasActiveApiKey: z.boolean(),
});

export interface DshProviderStatus {
  preferences: {
    providerId: ProviderId;
    baseUrl: string;
    modelId: string;
  };
  configuredProviders: Partial<Record<ProviderId, boolean>>;
  hasActiveApiKey: boolean;
}

export interface DshProviderSyncResult {
  synced: boolean;
  error?: string;
  configuredProviders?: Partial<Record<ProviderId, boolean>>;
  hasActiveApiKey?: boolean;
}

const DshSessionListSchema = z.object({
  sessions: z.array(
    z.object({
      id: z.string().min(1),
      updatedAt: z.number(),
    }),
  ),
});

export interface DshSessionSummary {
  id: string;
  updatedAt: number;
}

const DshModelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  contextWindow: z.number().int().positive().optional(),
  maxTokens: z.number().int().positive().optional(),
});

const DshModelsResponseSchema = z.object({
  ok: z.boolean(),
  models: z.array(DshModelSchema),
  error: z.string().optional(),
});

export interface DshDiscoveredModel {
  id: string;
  name: string;
  contextWindow?: number;
  maxTokens?: number;
}

export interface DshModelsResult {
  ok: boolean;
  models: DshDiscoveredModel[];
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

export async function fetchDshProviderStatus(): Promise<DshProviderStatus | null> {
  try {
    const res = await fetch(`${DSH_API_BASE}/provider`, { method: 'GET' });
    if (!res.ok) return null;
    const parsed = DshProviderStatusSchema.safeParse(await res.json());
    if (!parsed.success) return null;
    return {
      preferences: parsed.data.preferences,
      configuredProviders: parsed.data.configuredProviders as Partial<Record<ProviderId, boolean>>,
      hasActiveApiKey: parsed.data.hasActiveApiKey,
    };
  } catch {
    return null;
  }
}

export async function fetchDshSessions(): Promise<DshSessionSummary[]> {
  try {
    const res = await fetch(`${DSH_API_BASE}/sessions`, { method: 'GET' });
    if (!res.ok) return [];
    const parsed = DshSessionListSchema.safeParse(await res.json());
    return parsed.success ? parsed.data.sessions : [];
  } catch {
    return [];
  }
}

export async function fetchDshModels(
  input: { providerId: ProviderId; baseUrl: string; apiKey?: string },
  signal?: AbortSignal,
): Promise<DshModelsResult> {
  try {
    const res = await fetch(`${DSH_API_BASE}/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        providerId: input.providerId,
        baseUrl: input.baseUrl.trim(),
        ...(input.apiKey?.trim() ? { apiKey: input.apiKey.trim() } : {}),
      }),
    });
    const parsed = DshModelsResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) {
      return {
        ok: false,
        models: [],
        error: `Model fetch failed (HTTP ${res.status})`,
      };
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    return {
      ok: false,
      models: [],
      error: error instanceof Error ? error.message : 'Unable to reach /api/dsh/models',
    };
  }
}

export async function syncProviderToDsh(config: ProviderConfig): Promise<DshProviderSyncResult> {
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
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const serverError =
        typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
          ? body.error
          : `Provider sync failed (HTTP ${res.status})`;
      return { synced: false, error: serverError };
    }
    const synced =
      typeof body === 'object' && body !== null && 'synced' in body && body.synced === true;
    if (!synced) {
      return { synced: false, error: 'Provider sync did not confirm completion.' };
    }
    const configuredProviders =
      typeof body === 'object' &&
      body !== null &&
      'configuredProviders' in body &&
      ConfiguredProvidersSchema.safeParse(body.configuredProviders).success
        ? (body.configuredProviders as Partial<Record<ProviderId, boolean>>)
        : undefined;
    const hasActiveApiKey =
      typeof body === 'object' &&
      body !== null &&
      'hasActiveApiKey' in body &&
      typeof body.hasActiveApiKey === 'boolean'
        ? body.hasActiveApiKey
        : undefined;
    return {
      synced: true,
      ...(configuredProviders ? { configuredProviders } : {}),
      ...(hasActiveApiKey !== undefined ? { hasActiveApiKey } : {}),
    };
  } catch {
    return { synced: false };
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

/** Submit the user's answer (or cancellation) to a pending dsh `tool-ask-user` question. */
export async function answerDshQuestion(input: {
  requestId: string;
  answers?: Array<{ id: string; selected: string[]; custom?: string }>;
  cancelled?: boolean;
}): Promise<{ ok: true; requestId: string }> {
  const response = await fetch(`${DSH_API_BASE}/question`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`dsh question reply failed (${response.status}): ${detail}`);
  }
  return (await response.json()) as { ok: true; requestId: string };
}
