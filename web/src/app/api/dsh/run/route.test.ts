import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshEvent } from '../../../../lib/dshEvents';

const { runPrompt } = vi.hoisted(() => ({
  runPrompt: vi.fn(),
}));

vi.mock('../../../../server/dshRuntime', () => ({
  dshRuntime: { runPrompt },
}));

import { POST } from './route';

beforeEach(() => {
  runPrompt.mockReset();
});

describe('POST /api/dsh/run cancellation', () => {
  it('aborts the runtime operation when the response stream is cancelled', async () => {
    let runSignal: AbortSignal | undefined;
    runPrompt.mockImplementation((
      _input: unknown,
      _emit: (event: DshEvent) => void,
      signal?: AbortSignal,
    ) => {
      runSignal = signal;
      return new Promise<void>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
      });
    });
    const request = new Request('http://localhost/api/dsh/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Hold this turn', sessionId: 'cancel-me' }),
    });

    const response = await POST(request);
    await vi.waitFor(() => expect(runPrompt).toHaveBeenCalledOnce());
    expect(runSignal?.aborted).toBe(false);
    await response.body?.cancel();

    expect(runSignal?.aborted).toBe(true);
  });

  it('forwards request signal cancellation while a prompt is active and emits run_error on runtime failure', async () => {
    let runSignal: AbortSignal | undefined;
    runPrompt.mockImplementation((
      _input: unknown,
      _emit: (event: DshEvent) => void,
      signal?: AbortSignal,
    ) => {
      runSignal = signal;
      return new Promise<void>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('request aborted')), { once: true });
      });
    });

    const controller = new AbortController();
    const request = new Request('http://localhost/api/dsh/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Draw API', sessionId: 's-1' }),
      signal: controller.signal,
    });

    const response = await POST(request);
    await vi.waitFor(() => expect(runPrompt).toHaveBeenCalledOnce());
    expect(runSignal?.aborted).toBe(false);
    controller.abort();
    expect(runSignal?.aborted).toBe(true);
    await response.text();

    runPrompt.mockRejectedValueOnce(new Error('provider key missing'));
    const failing = await POST(new Request('http://localhost/api/dsh/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Draw API', sessionId: 's-2' }),
    }));
    const body = await failing.text();
    expect(body).toContain('"type":"run_error"');
    expect(body).toContain('provider key missing');
  });
});
