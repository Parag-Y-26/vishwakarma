import { describe, expect, it } from 'vitest';
import { forkSessionAtTurn } from './sessionBranching';

describe('sessionBranching', () => {
  it('uses the dsh fork response when /api/dsh/session/fork succeeds', async () => {
    const result = await forkSessionAtTurn({
      parentSessionId: 'sess-main',
      turnIndex: 3,
      label: 'Redis Cluster Branch',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            ok: true,
            branch: {
              id: 'sess-fork-99',
              label: 'Redis Cluster Branch',
              parentSessionId: 'sess-main',
              forkedAtTurn: 3,
              createdAt: 1700000000000,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    });

    expect(result.source).toBe('dsh');
    expect(result.branch.id).toBe('sess-fork-99');
    expect(result.branch.forkedAtTurn).toBe(3);
  });

  it('falls back cleanly to a local branch when dsh is offline', async () => {
    const result = await forkSessionAtTurn({
      parentSessionId: 'sess-main',
      turnIndex: 2,
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });

    expect(result.source).toBe('local');
    expect(result.branch.parentSessionId).toBe('sess-main');
    expect(result.branch.forkedAtTurn).toBe(2);
    expect(result.branch.label).toBe('Fork @ Turn 2');
  });
});
