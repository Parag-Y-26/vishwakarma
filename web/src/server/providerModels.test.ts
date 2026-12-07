import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  discoverProviderModels,
  ModelDiscoveryUpstreamError,
} from './providerModels';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('discoverProviderModels', () => {
  it('fetches and deduplicates OpenAI-compatible /models responses with Bearer auth', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://integrate.api.nvidia.com/v1/models');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer nvapi-test');
      return new Response(JSON.stringify({
        data: [
          { id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B', context_length: 131072 },
          { id: 'meta/llama-3.3-70b-instruct', name: 'Duplicate' },
          { id: 'nvidia/llama-3.3-nemotron-super-49b-v1' },
        ],
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const models = await discoverProviderModels({
      providerId: 'nvidia-nim',
      baseUrl: 'https://integrate.api.nvidia.com/v1/',
      apiKey: 'nvapi-test',
    });

    expect(models).toEqual([
      {
        id: 'meta/llama-3.3-70b-instruct',
        name: 'Llama 3.3 70B',
        contextWindow: 131072,
      },
      {
        id: 'nvidia/llama-3.3-nemotron-super-49b-v1',
        name: 'nvidia/llama-3.3-nemotron-super-49b-v1',
      },
    ]);
  });

  it('sends Anthropic headers and supports models array payloads', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-api-key']).toBe('sk-ant-test');
      expect(headers['anthropic-version']).toBe('2023-06-01');
      return new Response(JSON.stringify({
        data: [{ id: 'claude-3-7-sonnet-latest', display_name: 'Claude 3.7 Sonnet' }],
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(discoverProviderModels({
      providerId: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-ant-test',
    })).resolves.toEqual([
      { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet' },
    ]);

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      models: ['local-qwen', { id: 'local-llama', name: 'Local Llama' }],
    }), { status: 200 })));

    await expect(discoverProviderModels({
      providerId: 'custom',
      baseUrl: 'http://127.0.0.1:8080/v1',
    })).resolves.toEqual([
      { id: 'local-qwen', name: 'local-qwen' },
      { id: 'local-llama', name: 'Local Llama' },
    ]);
  });

  it('rejects insecure remote HTTP URLs and surfaces auth/upstream errors cleanly', async () => {
    await expect(discoverProviderModels({
      providerId: 'custom',
      baseUrl: 'http://example.com/v1',
    })).rejects.toThrow('Remote provider endpoints must use HTTPS');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('unauthorized', { status: 401 })));
    await expect(discoverProviderModels({
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    })).rejects.toBeInstanceOf(ModelDiscoveryUpstreamError);
  });
});
