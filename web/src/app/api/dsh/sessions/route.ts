import { NextResponse } from 'next/server';
import { dshRuntime } from '../../../../server/dshRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const sessions = await dshRuntime.listSessions();
    return NextResponse.json({ sessions });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to list dsh sessions';
    return NextResponse.json({ sessions: [], error: message.slice(0, 500) }, { status: 500 });
  }
}
