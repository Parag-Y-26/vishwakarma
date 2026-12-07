import { NextResponse } from 'next/server';
import { z } from 'zod';
import { dshRuntime } from '@/server/dshRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const QuestionAnswerItemSchema = z.object({
  id: z.string().min(1).max(120),
  selected: z.array(z.string().max(400)).max(20),
  custom: z.string().max(2000).optional(),
});

const QuestionResponseSchema = z.object({
  requestId: z.string().min(1).max(200),
  cancelled: z.boolean().optional(),
  answers: z.array(QuestionAnswerItemSchema).max(12).optional(),
});

/**
 * POST /api/dsh/question
 * Submits the user's answer (or cancellation) to a pending `tool-ask-user` request
 * from DeepSeek Harness (`onUserQuestion`).
 */
export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const parsed = QuestionResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid question response payload' },
      { status: 400 },
    );
  }

  const { requestId, cancelled, answers } = parsed.data;
  const resolved = cancelled
    ? dshRuntime.cancelUserQuestion(requestId)
    : dshRuntime.answerUserQuestion(requestId, { answers: answers ?? [] });

  if (!resolved) {
    return NextResponse.json(
      { error: `No pending agent question found for requestId "${requestId}"` },
      { status: 404 },
    );
  }

  return NextResponse.json({ ok: true, requestId });
}
