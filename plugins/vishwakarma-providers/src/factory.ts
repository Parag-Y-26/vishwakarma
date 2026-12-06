import type { LanguageModelV4, LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { Context } from '@deepseek-ai/cordis';
import { normalizeApiKey, resolveCredentialRef } from '@deepseek-ai/dsh-credentials';
import { attributionHeaders, LlmError } from '@deepseek-ai/dsh-llm';
import type { GenerateOptions } from '@deepseek-ai/dsh-llm';
import type { ResolvedProviderProfile } from './config.ts';
import { toV4Prompt, toV4Tools } from './context.ts';

const REASONING_EFFORTS = ['provider-default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
type V4Reasoning = (typeof REASONING_EFFORTS)[number];

function reasoning(value: GenerateOptions['reasoningEffort']): V4Reasoning | undefined {
  if (value === undefined) return undefined;
  const candidate = String(value) as V4Reasoning;
  if (!REASONING_EFFORTS.includes(candidate)) {
    throw new LlmError(`Unsupported reasoning effort "${candidate}"`, 'UNSUPPORTED_REASONING_EFFORT');
  }
  return candidate;
}

/** Resolve a route credential for exactly one operation. */
export async function resolveApiKey(ctx: Context, profile: ResolvedProviderProfile): Promise<string | undefined> {
  const raw = await resolveCredentialRef(ctx, profile.credentialRef);
  if (raw === undefined) {
    if (profile.requireApiKey) {
      throw new LlmError(`${profile.label} requires credential ${profile.credentialRef}`, 'MISSING_CREDENTIAL');
    }
    return undefined;
  }
  const checked = normalizeApiKey(raw);
  if (!checked.ok) {
    throw new LlmError(`${profile.label} credential ${profile.credentialRef} is ${checked.reason === 'empty' ? 'empty' : 'not a valid HTTP header value'}`, 'INVALID_CREDENTIAL');
  }
  return checked.value;
}

/** Build a fresh V4 model with immutable endpoint, credential, and headers. */
export function createProviderModel(
  profile: ResolvedProviderProfile,
  modelId: string,
  apiKey: string | undefined,
): LanguageModelV4 {
  const headers = { ...profile.headers, ...attributionHeaders() };
  switch (profile.protocol) {
    case 'openai-compatible': {
      const provider = createOpenAICompatible({
        name: profile.id,
        baseURL: profile.baseURL,
        includeUsage: true,
        headers,
        ...apiKey !== undefined ? { apiKey } : {},
      });
      return provider.chatModel(modelId);
    }
    case 'openai': {
      const provider = createOpenAI({
        baseURL: profile.baseURL,
        headers,
        ...apiKey !== undefined ? { apiKey } : {},
      });
      return provider.responses(modelId);
    }
    case 'anthropic': {
      const provider = createAnthropic({
        baseURL: profile.baseURL,
        apiKey,
        headers,
      });
      return provider.messages(modelId);
    }
  }
}

/** Convert one DSH request into direct V4 doStream options. */
export function createV4CallOptions(options: GenerateOptions, abortSignal: AbortSignal, defaultMaxTokens?: number): LanguageModelV4CallOptions {
  return {
    prompt: toV4Prompt(options),
    tools: toV4Tools(options),
    maxOutputTokens: options.maxTokens ?? defaultMaxTokens,
    temperature: options.temperature,
    stopSequences: options.stop,
    reasoning: reasoning(options.reasoningEffort),
    abortSignal,
    headers: attributionHeaders(),
  };
}
