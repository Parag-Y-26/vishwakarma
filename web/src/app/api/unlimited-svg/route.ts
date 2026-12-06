import { NextResponse } from 'next/server';
import { z } from 'zod';
import { HttpEndpointSchema } from './validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_TOKENS = 16384;
const MAX_IMAGE_DATA_URL_LENGTH = 28_000_000;

const UnlimitedSvgRequestSchema = z.object({
  preparedImageDataUrl: z
    .string()
    .min(20)
    .max(MAX_IMAGE_DATA_URL_LENGTH)
    .refine(
      (value) => /^data:image\/(png|jpeg|webp);base64,/i.test(value),
      'preparedImageDataUrl must be a base64-encoded PNG, JPEG, or WebP data URL',
    ),
  endpoint: HttpEndpointSchema,
  apiKey: z.string().optional(),
  imageMode: z.enum(['diagram', 'photo']),
  model: z.string().trim().min(1).optional(),
});

function isTunnelOfflineStatus(status: number): boolean {
  return status >= 500 || status === 404;
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400 },
    );
  }

  const parsed = UnlimitedSvgRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? 'Invalid Unlimited-SVG trace request',
      },
      { status: 400 },
    );
  }

  const body = parsed.data;
  const baseUrl = body.endpoint.replace(/\/+$/, '');
  const model = body.model || 'baidu/Unlimited-SVG';
  const temperature = body.imageMode === 'diagram' ? 0.1 : 0.6;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  const trimmedKey = body.apiKey?.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }

  const upstreamAbort = new AbortController();
  const handleClientAbort = () => {
    upstreamAbort.abort();
  };
  if (request.signal.aborted) {
    upstreamAbort.abort();
  } else {
    request.signal.addEventListener('abort', handleClientAbort, { once: true });
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      signal: upstreamAbort.signal,
      body: JSON.stringify({
        model,
        stream: true,
        temperature,
        max_tokens: MAX_TOKENS,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image_url',
                image_url: { url: body.preparedImageDataUrl },
              },
              {
                type: 'text',
                text: '<image> SVG:',
              },
            ],
          },
        ],
      }),
    });
  } catch (error) {
    request.signal.removeEventListener('abort', handleClientAbort);
    if (request.signal.aborted || upstreamAbort.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    const detail = error instanceof Error ? error.message.slice(0, 240) : 'Network failure';
    return NextResponse.json(
      {
        error: 'Kaggle Unlimited-SVG tunnel is offline or unreachable.',
        detail,
      },
      { status: 503 },
    );
  }

  if (!upstreamRes.ok || !upstreamRes.body) {
    request.signal.removeEventListener('abort', handleClientAbort);
    const detail = (await upstreamRes.text().catch(() => '')).slice(0, 240);
    const status = isTunnelOfflineStatus(upstreamRes.status) || !upstreamRes.body
      ? 503
      : upstreamRes.status;
    return NextResponse.json(
      {
        error:
          status === 503
            ? 'Kaggle Unlimited-SVG tunnel is offline or unreachable.'
            : `Unlimited-SVG endpoint returned HTTP ${upstreamRes.status}`,
        ...(detail ? { detail } : {}),
      },
      { status },
    );
  }

  const upstreamReader = upstreamRes.body.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await upstreamReader.read();
        if (done) {
          request.signal.removeEventListener('abort', handleClientAbort);
          controller.close();
          return;
        }
        if (value) {
          controller.enqueue(value);
        }
      } catch (error) {
        request.signal.removeEventListener('abort', handleClientAbort);
        if (upstreamAbort.signal.aborted) {
          controller.close();
          return;
        }
        controller.error(error);
      }
    },
    async cancel() {
      request.signal.removeEventListener('abort', handleClientAbort);
      upstreamAbort.abort();
      await upstreamReader.cancel().catch(() => undefined);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
