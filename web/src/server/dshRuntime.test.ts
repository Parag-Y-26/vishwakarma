import { describe, expect, it, vi } from 'vitest';
import type { HarnessNotification } from '@deepseek-ai/dsh-sdk-client';
import type { DshEvent } from '../lib/dshEvents';
import { DshRuntimeManager } from './dshRuntime';

describe('DshRuntimeManager cancellation', () => {
  it('closes and discards the active harness when its run signal aborts', async () => {
    const runtime = new DshRuntimeManager();
    let rejectRun!: (error: Error) => void;
    const run = vi.fn(() => new Promise<never>((_resolve, reject) => {
      rejectRun = reject;
    }));
    const close = vi.fn(async () => {
      rejectRun(new Error('runtime closed'));
    });
    Reflect.set(runtime, 'harness', { run, close });
    const controller = new AbortController();
    const events: DshEvent[] = [];

    const pending = runtime.runPrompt(
      { prompt: 'Hold this turn', sessionId: 'cancel-me' },
      (event) => events.push(event),
      controller.signal,
    );
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    controller.abort();

    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce(), { timeout: 1000 });
    await expect(pending).rejects.toThrow('runtime closed');
    expect(Reflect.get(runtime, 'harness')).toBeUndefined();
    expect(events).toEqual([]);
  });

  it('does not start a run whose signal is already aborted', async () => {
    const runtime = new DshRuntimeManager();
    const run = vi.fn();
    const close = vi.fn(async () => {});
    Reflect.set(runtime, 'harness', { run, close });
    const controller = new AbortController();
    const reason = new Error('cancelled before admission');
    controller.abort(reason);

    await expect(runtime.runPrompt(
      { prompt: 'Never start', sessionId: 'queued-cancel' },
      vi.fn(),
      controller.signal,
    )).rejects.toBe(reason);
    expect(run).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('emits run_error instead of empty run_complete when a turn ends with error finishReason', async () => {
    const runtime = new DshRuntimeManager();
    const run = vi.fn(async () => ({
      sessionId: 'err-session',
      finalResponse: '',
      finishReason: 'error',
    }));
    const close = vi.fn(async () => {});
    Reflect.set(runtime, 'harness', { run, close });
    const events: DshEvent[] = [];

    await runtime.runPrompt(
      { prompt: 'hi', sessionId: 'err-session' },
      (event) => events.push(event),
    );

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'run_error',
    });
    expect(events[0]?.type === 'run_error' && events[0].error).toContain('finishReason: error');
  });

  it('does not emit run_complete after a projected run_error notification', async () => {
    const runtime = new DshRuntimeManager();
    const run = vi.fn(async (_prompt: string, opts: { onNotification?: (n: HarnessNotification) => void }) => {
      opts.onNotification?.({
        method: 'session.event',
        params: {
          sessionId: 'err-notify',
          event: {
            type: 'llm/error',
            data: { failure: { message: 'Invalid API key' } },
          },
        },
      } as unknown as HarnessNotification);
      return {
        sessionId: 'err-notify',
        finalResponse: '',
        finishReason: 'error',
      };
    });
    const close = vi.fn(async () => {});
    Reflect.set(runtime, 'harness', { run, close });
    const events: DshEvent[] = [];

    await runtime.runPrompt(
      { prompt: 'hi', sessionId: 'err-notify' },
      (event) => events.push(event),
    );

    expect(events).toEqual([{ type: 'run_error', error: 'Invalid API key' }]);
  });

  it('emits run_complete when dsh finishes a tool-only turn with finishReason "completed" and empty text', async () => {
    const runtime = new DshRuntimeManager();
    const run = vi.fn(async () => ({
      sessionId: 'completed-tool-only',
      finalResponse: '',
      finishReason: 'completed',
    }));
    const close = vi.fn(async () => {});
    Reflect.set(runtime, 'harness', { run, close });
    const events: DshEvent[] = [];

    await runtime.runPrompt(
      { prompt: 'Patch canvas only', sessionId: 'completed-tool-only' },
      (event) => events.push(event),
    );

    expect(events).toEqual([{
      type: 'run_complete',
      sessionId: 'completed-tool-only',
      finalResponse: '',
      finishReason: 'completed',
    }]);
  });
});
