import { dshRuntime } from '../../../../server/dshRuntime';
import type { DshEvent } from '../../../../lib/dshEvents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: DshEvent) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      try {
        const input = await request.json();
        await dshRuntime.runPrompt(input, emit);
      } catch (error) {
        emit({
          type: 'run_error',
          error: (error instanceof Error ? error.message : 'dsh run failed').slice(0, 500),
        });
      } finally {
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    cancel() {
      closed = true;
      // SDK has no per-turn cancellation method; closing this response does not kill shared runtime work.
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
