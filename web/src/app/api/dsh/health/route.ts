import { NextResponse } from 'next/server';
import { dshRuntime } from '../../../../server/dshRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const health = await dshRuntime.health();
  return NextResponse.json(health);
}
