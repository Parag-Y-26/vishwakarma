import { z } from 'zod';

/**
 * Session Time-Travel Replay & "Fork from here" Client Contracts (Phase 4)
 * Connects Vishwakarma's TurnDiffPill controls to DeepSeek Harness `packages/session/`
 * replay and native session forking, with deterministic offline fallback.
 */

export const ForkSessionRequestSchema = z.object({
  sessionId: z.string().trim().min(1),
  turnIndex: z.number().int().min(0),
  label: z.string().trim().min(1).max(80).optional(),
});

export type ForkSessionRequest = z.infer<typeof ForkSessionRequestSchema>;

export const SessionBranchSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  parentSessionId: z.string().nullable(),
  forkedAtTurn: z.number().int().min(0),
  createdAt: z.number(),
});

export type SessionBranch = z.infer<typeof SessionBranchSchema>;

export const ForkSessionResponseSchema = z.object({
  ok: z.boolean(),
  branch: SessionBranchSchema.optional(),
  error: z.string().optional(),
});

export interface ForkSessionResult {
  ok: boolean;
  branch: SessionBranch;
  source: 'dsh' | 'local';
}

const DSH_API_BASE = process.env.NEXT_PUBLIC_DSH_URL ?? '/api/dsh';

/**
 * Creates a forked session branch at a specific turn index.
 * Calls `POST /api/dsh/session/fork` when `dsh` is reachable; otherwise creates
 * a clean local branch ID so side-by-side comparison still works in standby mode.
 */
export async function forkSessionAtTurn(params: {
  parentSessionId: string;
  turnIndex: number;
  label?: string;
  fetchImpl?: typeof fetch;
}): Promise<ForkSessionResult> {
  const fetchFn = params.fetchImpl ?? fetch;
  const fallbackBranch: SessionBranch = {
    id: `${params.parentSessionId}-fork-t${params.turnIndex}-${Date.now().toString(36)}`,
    label: params.label?.trim() || `Fork @ Turn ${params.turnIndex}`,
    parentSessionId: params.parentSessionId,
    forkedAtTurn: params.turnIndex,
    createdAt: Date.now(),
  };

  try {
    const res = await fetchFn(`${DSH_API_BASE}/session/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: params.parentSessionId,
        turnIndex: params.turnIndex,
        label: fallbackBranch.label,
      }),
    });
    if (res.ok) {
      const parsed = ForkSessionResponseSchema.safeParse(await res.json());
      if (parsed.success && parsed.data.ok && parsed.data.branch) {
        return { ok: true, branch: parsed.data.branch, source: 'dsh' };
      }
    }
  } catch {
    // Degrade gracefully to local branch tracking
  }

  return { ok: true, branch: fallbackBranch, source: 'local' };
}
