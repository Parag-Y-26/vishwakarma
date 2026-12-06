import { describe, expect, it } from 'vitest';
import {
  UnlimitedSvgHttpError,
  buildGraphUpdateFromManifest,
  buildManifestReasoningPrompt,
  streamUnlimitedSvgTrace,
} from './unlimitedSvgStream';

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('streamUnlimitedSvgTrace', () => {
  it('parses SSE chunks across boundaries and throttles progress updates', async () => {
    const updates: number[] = [];
    const controller = new AbortController();

    const final = await streamUnlimitedSvgTrace({
      preparedImageDataUrl: 'data:image/png;base64,AAAA',
      endpoint: 'https://demo.trycloudflare.com/v1',
      imageMode: 'diagram',
      signal: controller.signal,
      throttleMs: 150,
      fetchImpl: async () =>
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"<svg viewBox=\\"0 0 100 100\\">"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"<rect id=\\"r1\\" width=\\"20\\" height=\\"20\\"/>"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"</svg>"}}]}\n\ndata: [DONE]\n\n',
        ]),
      onProgress: (snap) => {
        updates.push(snap.bytes);
      },
    });

    expect(final.bytes).toBeGreaterThan(40);
    expect(final.layerManifest).toEqual({
      viewBox: '0 0 100 100',
      layers: [{ id: 'r1', tag: 'rect' }],
    });
    expect(updates.length).toBeGreaterThanOrEqual(1);
  });

  it('throws UnlimitedSvgHttpError with status 503 when proxy reports tunnel offline', async () => {
    const controller = new AbortController();
    await expect(
      streamUnlimitedSvgTrace({
        preparedImageDataUrl: 'data:image/png;base64,AAAA',
        endpoint: 'https://offline.trycloudflare.com/v1',
        imageMode: 'photo',
        signal: controller.signal,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: 'Kaggle Unlimited-SVG tunnel is offline or unreachable.' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          ),
        onProgress: () => undefined,
      }),
    ).rejects.toMatchObject({
      name: 'UnlimitedSvgHttpError',
      status: 503,
    } satisfies Partial<UnlimitedSvgHttpError>);
  });
});

describe('Trace -> Reason manifest handoff', () => {
  it('includes only compact layerManifest + focusedLayerId and never raw SVG markup', () => {
    const prompt = buildManifestReasoningPrompt({
      action: 'explain',
      focusedLayerId: 'hero-box',
      layerManifest: {
        viewBox: '0 0 2048 2048',
        layers: [
          { id: 'hero-box', tag: 'g' },
          { id: 'connector-1', tag: 'path' },
        ],
      },
    });

    expect(prompt).toContain('"focusedLayerId":"hero-box"');
    expect(prompt).toContain('"viewBox":"0 0 2048 2048"');
    expect(prompt).not.toContain('<svg');
    expect(prompt).not.toContain('<path');
  });

  it('converts compact layerManifest into a valid Graph CanvasUpdate offline', () => {
    const update = buildGraphUpdateFromManifest(
      {
        viewBox: '0 0 2048 2048',
        layers: [
          { id: 'layer-a', tag: 'g' },
          { id: 'layer-b', tag: 'path' },
        ],
      },
      'layer-b',
    );

    expect(update.action).toBe('switch_surface');
    if (update.action === 'switch_surface') {
      expect(update.surface).toBe('graph');
      expect(update.payload?.nodes).toHaveLength(2);
      expect(update.payload?.edges).toHaveLength(1);
      expect(update.payload?.focusIds).toEqual(['layer-b']);
    }
  });
});
