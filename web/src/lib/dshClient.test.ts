import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkDshHealth, streamDshPrompt, syncProviderToDsh } from './dshClient';
import { getDefaultProviderConfig } from './providers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dshClient', () => {
  it('validates health responses and degrades cleanly on network or schema failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ connected: true, endpoint: '/api/dsh' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )));
    await expect(checkDshHealth()).resolves.toEqual({ connected: true, endpoint: '/api/dsh' });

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

  it('syncs only accepted provider fields and handles failures', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({
        providerId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'sk-test',
        modelId: 'anthropic/claude-3.7-sonnet',
      });
      return new Response(JSON.stringify({ synced: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const config = { ...getDefaultProviderConfig(), apiKey: 'sk-test' };
    await expect(syncProviderToDsh(config)).resolves.toBe(true);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 400 })));
    await expect(syncProviderToDsh(config)).resolves.toBe(false);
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
