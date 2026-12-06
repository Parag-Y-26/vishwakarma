import { z } from 'zod';
import type { Context } from '@deepseek-ai/cordis';
import { attributionHeaders, LlmError } from '@deepseek-ai/dsh-llm';
import type { LlmDiscoveredModel, LlmModelDiscoveryRequest } from '@deepseek-ai/dsh-llm';
import { profileFor, type ResolvedProviderProfile } from './config.ts';
import type { ProviderId } from './presets.ts';
import { resolveApiKey } from './factory.ts';

const MAX_DISCOVERY_CHARS = 4 * 1024 * 1024;
const DiscoveryResponseSchema = z.object({
  data: z.array(z.object({
    id: z.string().min(1),
    name: z.string().optional(),
    display_name: z.string().optional(),
    context_window: z.number().int().positive().optional(),
    max_tokens: z.number().int().positive().optional(),
  }).passthrough()),
}).passthrough();

/** Discover models from a bounded OpenAI-compatible or Anthropic /models endpoint. */
export async function discoverModels(
  ctx: Context,
  profiles: () => ReadonlyMap<ProviderId, ResolvedProviderProfile>,
  request: LlmModelDiscoveryRequest,
  signal?: AbortSignal,
): Promise<readonly LlmDiscoveredModel[]> {
  const profile = request.provider ? profileFor(profiles(), request.provider) : undefined;
  const protocol = request.api === 'anthropic-messages' ? 'anthropic' : profile?.protocol ?? 'openai-compatible';
  const baseURL = (request.baseURL ?? profile?.baseURL ?? '').replace(/\/+$/, '');
  if (!baseURL) return [];
  const apiKey = request.apiKey ?? (profile ? await resolveApiKey(ctx, profile) : undefined);
  const headers: Record<string, string> = { ...attributionHeaders() };
  if (apiKey) {
    if (protocol === 'anthropic') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else {
      headers.authorization = `Bearer ${apiKey}`;
    }
  }
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch(`${baseURL}/models`, {
    headers,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    throw new LlmError(`Model discovery failed with HTTP ${response.status}`, 'DISCOVERY_FAILED', { status: response.status });
  }
  const text = await response.text();
  if (text.length > MAX_DISCOVERY_CHARS) throw new LlmError('Model discovery response exceeded 4 MiB', 'DISCOVERY_FAILED');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new LlmError('Model discovery returned invalid JSON', 'DISCOVERY_FAILED', { cause: error });
  }
  const parsed = DiscoveryResponseSchema.safeParse(json);
  if (!parsed.success) throw new LlmError('Model discovery returned an unsupported response', 'DISCOVERY_FAILED');
  return parsed.data.data.map((model) => ({
    id: model.id,
    name: model.name ?? model.display_name ?? model.id,
    ...model.context_window !== undefined ? { contextWindow: model.context_window } : {},
    ...model.max_tokens !== undefined ? { maxTokens: model.max_tokens } : {},
    inputModalities: ['text'],
  }));
}
