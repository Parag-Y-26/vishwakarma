import { z } from 'zod';
import { ProviderIdSchema, type ProviderId } from '../lib/providers';

const MAX_DISCOVERY_CHARS = 4 * 1024 * 1024;
const DISCOVERY_TIMEOUT_MS = 10_000;

export const ModelDiscoveryRequestSchema = z.object({
  providerId: ProviderIdSchema,
  baseUrl: z.string().trim().url(),
  apiKey: z.string().trim().optional(),
});

export interface DiscoveredProviderModel {
  id: string;
  name: string;
  contextWindow?: number;
  maxTokens?: number;
}

const ModelEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  display_name: z.string().optional(),
  context_window: z.number().int().positive().optional(),
  context_length: z.number().int().positive().optional(),
  max_tokens: z.number().int().positive().optional(),
});

type ModelEntry = z.infer<typeof ModelEntrySchema>;

const DiscoveryPayloadSchema = z.union([
  z.object({ data: z.array(ModelEntrySchema) }),
  z.object({
    models: z.array(z.union([z.string().min(1), ModelEntrySchema])),
  }),
]);

/** Ensure remote provider endpoints use HTTPS while allowing localhost HTTP in dev. */
export function assertSecureEndpoint(baseUrl: string): void {
  const endpoint = new URL(baseUrl);
  const local = ['localhost', '127.0.0.1', '::1'].includes(endpoint.hostname);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && local)) {
    throw new Error('Remote provider endpoints must use HTTPS; HTTP is allowed only on localhost.');
  }
}

function buildHeaders(providerId: ProviderId, apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const trimmed = apiKey?.trim();
  if (!trimmed) return headers;
  if (/[\r\n\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('API key contains invalid HTTP header characters.');
  }
  if (providerId === 'anthropic') {
    headers['x-api-key'] = trimmed;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

function normalizeModels(payload: unknown): DiscoveredProviderModel[] {
  const parsed = DiscoveryPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error('Provider /models endpoint returned an unsupported JSON shape.');
  }

  const rawEntries: ModelEntry[] = 'data' in parsed.data
    ? parsed.data.data
    : parsed.data.models.map((entry) => (typeof entry === 'string' ? { id: entry } : entry));

  const seen = new Set<string>();
  const models: DiscoveredProviderModel[] = [];
  for (const entry of rawEntries) {
    const id = entry.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = entry.name?.trim() || entry.display_name?.trim() || id;
    const contextWindow = entry.context_window ?? entry.context_length;
    models.push({
      id,
      name: label,
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(entry.max_tokens !== undefined ? { maxTokens: entry.max_tokens } : {}),
    });
  }
  return models;
}

export class ModelDiscoveryUpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelDiscoveryUpstreamError';
  }
}

/** Fetch and validate available models from a provider `/models` HTTP endpoint. */
export async function discoverProviderModels(options: {
  providerId: ProviderId;
  baseUrl: string;
  apiKey?: string;
  signal?: AbortSignal;
}): Promise<DiscoveredProviderModel[]> {
  assertSecureEndpoint(options.baseUrl);
  const headers = buildHeaders(options.providerId, options.apiKey);
  const timeoutSignal = AbortSignal.timeout(DISCOVERY_TIMEOUT_MS);
  const signal = options.signal && typeof AbortSignal.any === 'function'
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  const url = `${options.baseUrl.replace(/\/+$/, '')}/models`;
  let response: Response;
  try {
    response = await fetch(url, { method: 'GET', headers, signal });
  } catch (error) {
    if (options.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw error;
    }
    const message = error instanceof Error && error.name === 'TimeoutError'
      ? 'Timed out waiting for provider /models response'
      : error instanceof Error
        ? error.message
        : 'Unable to reach provider /models endpoint';
    throw new ModelDiscoveryUpstreamError(message);
  }

  if (!response.ok) {
    if ((response.status === 401 || response.status === 403) && !options.apiKey?.trim()) {
      throw new ModelDiscoveryUpstreamError('Enter or save an API key to fetch models for this provider.');
    }
    throw new ModelDiscoveryUpstreamError(`Provider /models returned HTTP ${response.status}`);
  }

  const text = await response.text();
  if (text.length > MAX_DISCOVERY_CHARS) {
    throw new ModelDiscoveryUpstreamError('Provider /models response exceeded 4 MiB limit.');
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ModelDiscoveryUpstreamError('Provider /models endpoint returned invalid JSON.');
  }

  return normalizeModels(json);
}
