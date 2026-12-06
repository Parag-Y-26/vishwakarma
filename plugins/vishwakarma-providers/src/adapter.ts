import type { Context } from '@deepseek-ai/cordis';
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import type { GenerateOptions, LlmProviderInfo, PreparedAdapterCall, StreamChunk } from '@deepseek-ai/dsh-llm';
import { modelFor, profileFor, resolvedModelInfo, type ResolvedProviderProfile } from './config.ts';
import type { ProviderId } from './presets.ts';
import { createProviderModel, resolveApiKey } from './factory.ts';
import { streamProvider } from './stream.ts';

/** Multi-provider DSH adapter backed by direct Vercel LanguageModelV4 streams. */
export class VercelAiSdkAdapter extends LlmAdapter {
  private readonly ctx: Context;
  private readonly profiles: () => ReadonlyMap<ProviderId, ResolvedProviderProfile>;

  constructor(
    ctx: Context,
    profiles: () => ReadonlyMap<ProviderId, ResolvedProviderProfile>,
  ) {
    super();
    this.ctx = ctx;
    this.profiles = profiles;
  }

  override providerInfo(provider: string): LlmProviderInfo {
    const profile = this.profiles().get(provider as ProviderId);
    return { id: provider, name: profile?.label ?? provider };
  }

  override listModels(provider: string) {
    const profile = profileFor(this.profiles(), provider);
    return Promise.resolve(profile.models.map((model) => ({
      provider,
      id: model.id,
      name: model.name ?? model.id,
      inputModalities: model.inputModalities ?? ['text'],
    })));
  }

  override resolveModel(provider: string, model: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const profile = profileFor(this.profiles(), provider);
    modelFor(profile, model);
    return Promise.resolve(resolvedModelInfo(profile, model));
  }

  override prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    signal?.throwIfAborted();
    const profile = profileFor(this.profiles(), provider);
    modelFor(profile, model);
    return Promise.resolve({
      model: resolvedModelInfo(profile, model),
      stream: (options) => this.streamWithProfile(options, profile),
    });
  }

  stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    return this.streamWithProfile(options, profileFor(this.profiles(), options.provider));
  }

  private async * streamWithProfile(
    options: GenerateOptions,
    profile: ResolvedProviderProfile,
  ): AsyncGenerator<StreamChunk> {
    modelFor(profile, options.model);
    const apiKey = await resolveApiKey(this.ctx, profile);
    options.signal?.throwIfAborted();
    const model = createProviderModel(profile, options.model, apiKey);
    yield* streamProvider(model, options, profile, modelFor(profile, options.model).defaultMaxTokens);
  }
}
