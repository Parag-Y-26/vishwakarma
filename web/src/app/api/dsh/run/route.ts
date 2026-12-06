import { dshRuntime } from '../../../../server/dshRuntime';
import type { DshEvent } from '../../../../lib/dshEvents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const encoder = new TextEncoder();
  const abortController = new AbortController();
  let closed = false;

  const abortRun = () => {
    if (!abortController.signal.aborted) {
      abortController.abort(request.signal.reason ?? new Error('Client cancelled dsh stream'));
    }
  };

  if (request.signal.aborted) {
    abortRun();
  } else {
    request.signal.addEventListener('abort', abortRun, { once: true });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: DshEvent) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      try {
        const input = await request.json();
        await dshRuntime.runPrompt(input, emit, abortController.signal);
      } catch (error) {
        if (!closed && !abortController.signal.aborted) {
          emit({
            type: 'run_error',
            error: (error instanceof Error ? error.message : 'dsh run failed').slice(0, 500),
          });
        }
      } finally {
        request.signal.removeEventListener('abort', abortRun);
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    cancel() {
      closed = true;
      abortRun();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
