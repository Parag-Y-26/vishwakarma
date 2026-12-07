import { NextResponse } from 'next/server';
import { dshRuntime } from '../../../../server/dshRuntime';
import { ModelDiscoveryUpstreamError } from '../../../../server/providerModels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

  try {
    const models = await dshRuntime.listModels(rawBody, request.signal);
    return NextResponse.json({ ok: true, models });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch provider models';
    const status = error instanceof ModelDiscoveryUpstreamError ? 502 : 400;
    return NextResponse.json(
      { ok: false, models: [], error: message.slice(0, 500) },
      { status },
    );
  }
}
