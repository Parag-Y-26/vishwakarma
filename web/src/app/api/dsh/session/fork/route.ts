import { NextResponse } from 'next/server';
import { DshSessionNotFoundError, dshRuntime } from '../../../../../server/dshRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const result = await dshRuntime.forkSession(await request.json());
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Session fork failed';
    const isNotFound =
      error instanceof DshSessionNotFoundError ||
      (error instanceof Error && error.name === 'DshSessionNotFoundError');
    return NextResponse.json(
      { ok: false, error: message.slice(0, 500) },
      { status: isNotFound ? 404 : 400 },
    );
  }
}
