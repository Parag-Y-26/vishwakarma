import { NextResponse } from 'next/server';
import { dshRuntime } from '../../../../server/dshRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const result = await dshRuntime.configure(await request.json());
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Provider configuration failed';
    return NextResponse.json({ synced: false, error: message.slice(0, 500) }, { status: 400 });
  }
}
