import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Context } from '@deepseek-ai/cordis';
import type { LlmConfigurableProvider, LlmModelDiscoveryRequest } from '@deepseek-ai/dsh-llm';
import { VercelAiSdkAdapter } from './adapter.ts';
import { resolveProfiles } from './config.ts';
import { discoverModels } from './discovery.ts';
import { apply } from './index.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('vishwakarma-providers plugin registration, adapter, and discovery', () => {
  it('registers adapters, configurable providers, and discovery inside ctx.effect', async () => {
    const cleanups = [vi.fn(), vi.fn(), vi.fn()];
    const registerAdapter = vi.fn(() => cleanups[0]);
    const registerConfigurableProviders = vi.fn(
      (_providers: LlmConfigurableProvider[]) => cleanups[1],
    );
    const registerModelDiscovery = vi.fn(() => cleanups[2]);
    let effectCleanups: Array<() => void> = [];

    const ctx = {
      effect(fn: () => Iterable<() => void>) {
        effectCleanups = [...fn()];
        return () => {};
      },
      llm: {
        registerAdapter,
        registerConfigurableProviders,
        registerModelDiscovery,
      },
    } as unknown as Context;

    apply(ctx, {
      providers: {
        custom: {
          baseURL: 'http://127.0.0.1:8080/v1',
          models: [{ id: 'local-svg', name: 'Local SVG' }],
        },
      },
    });

    expect(registerAdapter).toHaveBeenCalledWith(
      ['nvidia-nim', 'openrouter', 'openai', 'anthropic', 'custom'],
      expect.any(VercelAiSdkAdapter),
    );
    expect(registerConfigurableProviders).toHaveBeenCalledOnce();
    const providers = registerConfigurableProviders.mock.calls[0]?.[0] as LlmConfigurableProvider[] | undefined;
    expect(providers).toHaveLength(5);
    expect(registerModelDiscovery).toHaveBeenCalledWith('vishwakarma-providers', expect.any(Function));
    expect(effectCleanups).toHaveLength(3);
  });

  it('lists and resolves configured models and rejects unknown routes or models', async () => {
    const profiles = resolveProfiles({
      providers: {
        custom: {
          baseURL: 'http://127.0.0.1:8080/v1',
          models: [{ id: 'mock-model', name: 'Mock Model', contextWindow: 16_384, defaultMaxTokens: 2048 }],
        },
      },
    });
    const ctx = {} as Context;
    const adapter = new VercelAiSdkAdapter(ctx, () => profiles);

    expect(adapter.providerInfo('nvidia-nim')).toEqual({ id: 'nvidia-nim', name: 'NVIDIA NIM' });
    await expect(adapter.listModels('custom')).resolves.toEqual([
      { provider: 'custom', id: 'mock-model', name: 'Mock Model', inputModalities: ['text'] },
    ]);
    await expect(adapter.resolveModel('custom', 'mock-model')).resolves.toMatchObject({
      provider: 'custom',
      id: 'mock-model',
      context: { contextWindow: 16_384 },
      defaultMaxTokens: 2048,
    });
    await expect(adapter.prepareCall('custom', 'mock-model')).resolves.toMatchObject({
      model: { id: 'mock-model' },
      stream: expect.any(Function),
    });
    expect(() => adapter.listModels('missing')).toThrow(/does not own route/);
    expect(() => adapter.resolveModel('custom', 'unknown')).toThrow(/no configured model/);
  });

  it('discovers models using provider-specific auth headers and rejects malformed payloads', async () => {
    const profiles = resolveProfiles();
    const ctx = {
      get: (service: string) =>
        service === 'credentials'
          ? { resolve: vi.fn(async () => ({ value: 'sk-test-secret', source: 'test' })) }
          : undefined,
    } as unknown as Context;

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-api-key']).toBe('sk-test-secret');
      expect(headers['anthropic-version']).toBe('2023-06-01');
      return new Response(JSON.stringify({
        data: [{ id: 'claude-3-7-sonnet-latest', display_name: 'Claude 3.7 Sonnet', context_window: 200_000 }],
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const request: LlmModelDiscoveryRequest = { provider: 'anthropic' };
    const models = await discoverModels(ctx, () => profiles, request);
    expect(models).toEqual([
      {
        id: 'claude-3-7-sonnet-latest',
        name: 'Claude 3.7 Sonnet',
        contextWindow: 200_000,
        inputModalities: ['text'],
      },
    ]);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('Server Error', { status: 502 })));
    await expect(discoverModels(ctx, () => profiles, request)).rejects.toMatchObject({
      code: 'DISCOVERY_FAILED',
      failure: { status: 502 },
    });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{invalid', { status: 200 })));
    await expect(discoverModels(ctx, () => profiles, request)).rejects.toMatchObject({
      code: 'DISCOVERY_FAILED',
    });
  });
});
