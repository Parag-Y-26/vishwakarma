import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkDshHealth,
  fetchDshProviderStatus,
  streamDshPrompt,
  syncProviderToDsh,
} from './dshClient';
import { getDefaultProviderConfig } from './providers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dshClient', () => {
  it('validates health responses and degrades cleanly on network or schema failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ connected: true, endpoint: '/api/dsh', providerId: 'nvidia-nim', hasApiKey: true }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )));
    await expect(checkDshHealth()).resolves.toEqual({
      connected: true,
      endpoint: '/api/dsh',
      providerId: 'nvidia-nim',
      hasApiKey: true,
    });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(checkDshHealth()).resolves.toMatchObject({ connected: false });

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('offline');
    }));
    await expect(checkDshHealth()).resolves.toEqual({
      connected: false,
      endpoint: '/api/dsh',
      error: 'dsh is unavailable',
    });
  });

  it('fetches saved provider status booleans from GET /api/dsh/provider', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({
        preferences: {
          providerId: 'nvidia-nim',
          baseUrl: 'https://integrate.api.nvidia.com/v1',
          modelId: 'meta/llama-3.3-70b-instruct',
        },
        configuredProviders: { 'nvidia-nim': true, openrouter: false },
        hasActiveApiKey: true,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )));

    await expect(fetchDshProviderStatus()).resolves.toEqual({
      preferences: {
        providerId: 'nvidia-nim',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        modelId: 'meta/llama-3.3-70b-instruct',
      },
      configuredProviders: { 'nvidia-nim': true, openrouter: false },
      hasActiveApiKey: true,
    });
  });

  it('syncs only accepted provider fields and preserves server HTTP 400 error messages', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({
        providerId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'sk-test',
        modelId: 'anthropic/claude-3.7-sonnet',
      });
      return new Response(
        JSON.stringify({
          synced: true,
          configuredProviders: { openrouter: true },
          hasActiveApiKey: true,
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const config = { ...getDefaultProviderConfig(), apiKey: 'sk-test' };
    await expect(syncProviderToDsh(config)).resolves.toEqual({
      synced: true,
      configuredProviders: { openrouter: true },
      hasActiveApiKey: true,
    });

    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ synced: false, error: 'Remote provider endpoints must use HTTPS' }),
      { status: 400, headers: { 'content-type': 'application/json' } },
    )));
    await expect(syncProviderToDsh(config)).resolves.toEqual({
      synced: false,
      error: 'Remote provider endpoints must use HTTPS',
    });
  });

  it('parses SSE events including CRLF framing and rejects HTTP errors', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(
          'data: {"type":"tool_start","toolName":"update_canvas"}\r\n\r\n',
        ));
        controller.enqueue(encoder.encode(
          'data: {"type":"run_complete","sessionId":"s1","finalResponse":"Done","finishReason":"stop"}',
        ));
        controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200 })));

    const events = [];
    for await (const event of streamDshPrompt({ prompt: 'Build graph', sessionId: 's1' })) {
      events.push(event);
    }
    expect(events).toEqual([
      { type: 'tool_start', toolName: 'update_canvas' },
      { type: 'run_complete', sessionId: 's1', finalResponse: 'Done', finishReason: 'stop' },
    ]);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('broken', { status: 500 })));
    const drain = async () => {
      for await (const _event of streamDshPrompt({ prompt: 'Fail' })) {
        // Expect throw before yielding.
      }
    };
    await expect(drain()).rejects.toThrow('dsh prompt failed (500): broken');
  });
});
