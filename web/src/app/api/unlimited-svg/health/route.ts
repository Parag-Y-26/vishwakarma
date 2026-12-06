import { NextResponse } from 'next/server';
import { z } from 'zod';
import { HttpEndpointSchema } from '../validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEALTH_TIMEOUT_MS = 4000;

const HealthRequestSchema = z.object({
  endpoint: HttpEndpointSchema,
  apiKey: z.string().optional(),
});

const OpenAiModelsPayloadSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string().min(1),
      }),
    )
    .optional(),
  models: z
    .array(
      z.union([
        z.string().min(1),
        z.object({ id: z.string().min(1) }),
      ]),
    )
    .optional(),
});

function extractModelIds(payload: unknown): string[] {
  const parsed = OpenAiModelsPayloadSchema.safeParse(payload);
  if (!parsed.success) return [];

  const fromData = parsed.data.data?.map((entry) => entry.id) ?? [];
  const fromModels =
    parsed.data.models?.map((entry) =>
      typeof entry === 'string' ? entry : entry.id,
    ) ?? [];

  return [...new Set([...fromData, ...fromModels])];
}

function createHealthSignal(requestSignal: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(HEALTH_TIMEOUT_MS);
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([requestSignal, timeoutSignal]);
  }
  return timeoutSignal;
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, models: [], error: 'Invalid JSON request body' },
      { status: 400 },
    );
  }

  const parsed = HealthRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        models: [],
        error: parsed.error.issues[0]?.message ?? 'Invalid Unlimited-SVG endpoint URL',
      },
      { status: 400 },
    );
  }

  const baseUrl = parsed.data.endpoint.replace(/\/+$/, '');
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const trimmedKey = parsed.data.apiKey?.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }

  try {
    const upstreamRes = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: createHealthSignal(request.signal),
    });

    if (!upstreamRes.ok) {
      return NextResponse.json({
        ok: false,
        models: [],
        error: `Endpoint returned HTTP ${upstreamRes.status}`,
      });
    }

    const payload: unknown = await upstreamRes.json().catch(() => null);
    const models = extractModelIds(payload);
    return NextResponse.json({ ok: true, models });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.name === 'TimeoutError'
          ? 'Connection timed out after 4s'
          : error.message
        : 'Unable to reach Unlimited-SVG endpoint';
    return NextResponse.json({
      ok: false,
      models: [],
      error: message.slice(0, 300),
    });
  }
}
