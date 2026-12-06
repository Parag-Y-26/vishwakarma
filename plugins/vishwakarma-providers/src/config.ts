import z from '@deepseek-ai/schemastery';
import { credentialRef, type CredentialRef } from '@deepseek-ai/dsh-credentials';
import { LlmError } from '@deepseek-ai/dsh-llm';
import type { LlmConfigurableProvider, LlmModelInfo, ModelModality } from '@deepseek-ai/dsh-llm';
import { PROVIDER_IDS, V1_PROVIDER_PRESETS, type ProviderId } from './presets.ts';

export interface ProviderModelConfig {
  id: string;
  name?: string;
  contextWindow?: number;
  defaultMaxTokens?: number;
  inputModalities?: ModelModality[];
}

export interface ProviderProfileConfig {
  apiKeyEnv?: string;
  displayName?: string;
  baseURL?: string;
  models?: ProviderModelConfig[];
  headers?: Record<string, string>;
  streamIdleTimeoutMs?: number;
}

export interface Config {
  providers?: Record<string, ProviderProfileConfig>;
  streamIdleTimeoutMs?: number;
}

const ProviderModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  contextWindow: z.number(),
  defaultMaxTokens: z.number(),
  inputModalities: z.array(z.union(['text', 'image'])),
});

const ProviderProfileSchema = z.object({
  apiKeyEnv: z.string(),
  displayName: z.string(),
  baseURL: z.string(),
  models: z.array(ProviderModelSchema),
  headers: z.dict(z.string()),
  streamIdleTimeoutMs: z.number(),
});

export const Config: z<Config> = z.object({
  providers: z.dict(ProviderProfileSchema).default({}),
  streamIdleTimeoutMs: z.number().default(300_000),
});

export interface ResolvedProviderModel extends ProviderModelConfig {
  id: string;
}

export interface ResolvedProviderProfile {
  id: ProviderId;
  label: string;
  protocol: 'openai-compatible' | 'openai' | 'anthropic';
  baseURL: string;
  credentialRef: CredentialRef;
  requireApiKey: boolean;
  models: ResolvedProviderModel[];
  headers: Readonly<Record<string, string>>;
  streamIdleTimeoutMs: number;
}

function positiveTimeout(value: number | undefined, fallback: number): number {
  const resolved = value ?? fallback;
  if (!Number.isFinite(resolved) || resolved <= 0) {
    throw new LlmError('streamIdleTimeoutMs must be a positive finite number', 'INVALID_CONFIG');
  }
  return resolved;
}

function modelInfo(provider: ProviderId, model: ResolvedProviderModel): LlmModelInfo {
  return {
    provider,
    id: model.id,
    name: model.name ?? model.id,
    inputModalities: model.inputModalities ?? ['text'],
  };
}

/** Resolve and validate one immutable configuration generation. */
export function resolveProfiles(config: Config = {}): ReadonlyMap<ProviderId, ResolvedProviderProfile> {
  for (const id of Object.keys(config.providers ?? {})) {
    if (!(PROVIDER_IDS as readonly string[]).includes(id)) {
      throw new LlmError(`Unknown provider "${id}"`, 'INVALID_CONFIG');
    }
  }
  const profiles = new Map<ProviderId, ResolvedProviderProfile>();
  for (const id of PROVIDER_IDS) {
    const preset = V1_PROVIDER_PRESETS[id];
    const input = config.providers?.[id];
    const baseURL = input?.baseURL ?? preset.defaultBaseUrl;
    const models = input?.models ?? (preset.defaultModel
      ? [{ id: preset.defaultModel, name: preset.defaultModel }]
      : []);
    if (baseURL.length === 0 || models.length === 0) {
      if (id === 'custom') continue;
      throw new LlmError(`${preset.label} requires a baseURL and at least one model`, 'INVALID_CONFIG');
    }
    try {
      new URL(baseURL);
    } catch (error) {
      throw new LlmError(`${preset.label} has an invalid baseURL`, 'INVALID_CONFIG', { cause: error });
    }
    for (const model of models) {
      if (model.id.trim().length === 0) {
        throw new LlmError(`${preset.label} contains an empty model id`, 'INVALID_CONFIG');
      }
      if (model.contextWindow !== undefined && (!Number.isSafeInteger(model.contextWindow) || model.contextWindow <= 0)) {
        throw new LlmError(`${preset.label} model ${model.id} has an invalid contextWindow`, 'INVALID_MODEL_CONTEXT');
      }
      if (model.defaultMaxTokens !== undefined && (!Number.isSafeInteger(model.defaultMaxTokens) || model.defaultMaxTokens <= 0)) {
        throw new LlmError(`${preset.label} model ${model.id} has an invalid defaultMaxTokens`, 'INVALID_MODEL_MAX_TOKENS');
      }
    }
    profiles.set(id, {
      id,
      label: input?.displayName ?? preset.label,
      protocol: preset.protocol,
      baseURL: baseURL.replace(/\/+$/, ''),
      credentialRef: credentialRef(input?.apiKeyEnv ?? preset.credentialEnv),
      requireApiKey: id !== 'custom',
      models,
      headers: Object.freeze({ ...input?.headers }),
      streamIdleTimeoutMs: positiveTimeout(input?.streamIdleTimeoutMs, config.streamIdleTimeoutMs ?? 300_000),
    });
  }
  return profiles;
}

export function profileFor(
  profiles: ReadonlyMap<ProviderId, ResolvedProviderProfile>,
  provider: string,
): ResolvedProviderProfile {
  const profile = profiles.get(provider as ProviderId);
  if (!profile) throw new LlmError(`vishwakarma-providers does not own route "${provider}"`, 'NO_ADAPTER');
  return profile;
}

export function modelFor(profile: ResolvedProviderProfile, modelId: string): ResolvedProviderModel {
  const model = profile.models.find((entry) => entry.id === modelId);
  if (!model) throw new LlmError(`${profile.label} has no configured model "${modelId}"`, 'UNKNOWN_MODEL');
  return model;
}

export function resolvedModelInfo(profile: ResolvedProviderProfile, modelId: string) {
  const model = modelFor(profile, modelId);
  return {
    ...modelInfo(profile.id, model),
    ...model.contextWindow !== undefined ? { context: { contextWindow: model.contextWindow } } : {},
    ...model.defaultMaxTokens !== undefined ? { defaultMaxTokens: model.defaultMaxTokens } : {},
  };
}

export function configurableProviders(
  profiles: ReadonlyMap<ProviderId, ResolvedProviderProfile>,
  settingsNs: string,
): LlmConfigurableProvider[] {
  return PROVIDER_IDS.map((id) => {
    const preset = V1_PROVIDER_PRESETS[id];
    const profile = profiles.get(id);
    return {
      provider: id,
      displayName: profile?.label ?? preset.label,
      settingsNs,
      settingsPath: ['providers', id],
      ...id === 'custom' ? { declared: true } : {},
      defaultBaseURL: profile?.baseURL ?? preset.defaultBaseUrl,
      nativeAuth: { env: [profile?.credentialRef ?? preset.credentialEnv], oauth: false },
      ...profile === undefined ? { error: 'Custom Endpoint requires baseURL and at least one model before activation.' } : {},
    };
  });
}
