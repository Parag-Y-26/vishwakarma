import { describe, expect, it, vi } from 'vitest';
import type { Context } from '@deepseek-ai/cordis';
import { brandString } from '@deepseek-ai/dsh-brand';
import {
  createAssistantMessage,
  createToolResultMessage,
  type Message,
  type ToolCallId,
} from '@deepseek-ai/dsh-llm';
import {
  SessionLogOffset,
  SessionSeq,
  type SessionEvent,
  type SessionMessageProjection,
} from '@deepseek-ai/dsh-session';
import { createEmptySceneSnapshot } from '../../vishwakarma-canvas/src/scene.ts';
import { apply } from './index.ts';

const firstCall = brandString<ToolCallId>('call-first');
const secondCall = brandString<ToolCallId>('call-second');

function createHarnessContext(nodeLabels: string[] = []) {
  let projection: SessionMessageProjection<'canvas/updated'> | undefined;
  let preStepHandler: ((payload: unknown, next: () => Promise<unknown>) => Promise<unknown>) | undefined;

  const snapshot = createEmptySceneSnapshot('graph');
  for (const label of nodeLabels) {
    snapshot.nodeOrder.push(label);
    snapshot.nodes[label] = { id: label, label, kind: 'default', status: 'normal' };
  }

  const ctx = {
    sessions: {
      registerMessageProjection: vi.fn((def: SessionMessageProjection<'canvas/updated'>) => {
        projection = def;
        return async () => {};
      }),
    },
    canvas: {
      snapshot: vi.fn(() => snapshot),
    },
    on: vi.fn((eventName: string, listener: (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>) => {
      if (eventName === 'agent/pre-step') preStepHandler = listener;
      return () => {};
    }),
  } as unknown as Context;

  return {
    ctx,
    getProjection: () => projection!,
    getPreStep: () => preStepHandler!,
  };
}

describe('vishwakarma-context plugin', () => {
  it('validates summaryMaxChars bounds', () => {
    const { ctx } = createHarnessContext();
    expect(() => apply(ctx, { summaryMaxChars: 1 })).toThrow(RangeError);
  });

  it('registers canvas/updated message projection that freezes compacted superseded patches', () => {
    const { ctx, getProjection } = createHarnessContext();
    apply(ctx);
    const projection = getProjection();
    expect(projection.type).toBe('canvas/updated');

    const a1 = createAssistantMessage({
      content: [{ type: 'tool-call', id: firstCall, name: 'update_canvas', arguments: '{"action":"patch_scene","ops":[]}' }],
      source: { provider: 'custom', model: 'mock' },
    });
    const r1 = createToolResultMessage({
      callId: firstCall,
      content: [{ type: 'text', text: 'raw canvas result' }],
      isError: false,
    });
    const a2 = createAssistantMessage({
      content: [{ type: 'tool-call', id: secondCall, name: 'update_canvas', arguments: '{"action":"patch_scene","ops":[{"op":"focus","nodeIds":["api"]}]}' }],
      source: { provider: 'custom', model: 'mock' },
    });

    const events = [
      { type: 'assistant/message', seq: SessionSeq(0), time: 1, surfaceOp: 'append', data: { turn: 1, step: 1, message: a1 } },
      { type: 'tool/result', seq: SessionSeq(1), time: 2, surfaceOp: 'append', data: { turn: 1, step: 1, message: r1 } },
      { type: 'assistant/message', seq: SessionSeq(2), time: 3, surfaceOp: 'append', data: { turn: 2, step: 1, message: a2 } },
    ] as unknown as SessionEvent[];

    const updates = projection.project(events[2] as SessionEvent<'canvas/updated'>, {
      nodes: [SessionSeq(0), SessionSeq(1), SessionSeq(2)],
      events,
      baseSeq: SessionLogOffset(0),
      messages: new Map<SessionSeq, Message>(),
    });

    expect(updates.size).toBe(2);
    const compactedAssistant = updates.get(SessionSeq(0));
    const compactedResult = updates.get(SessionSeq(1));
    expect(compactedAssistant?.id).toBe(a1.id);
    expect(compactedAssistant?.content[0]).toMatchObject({ type: 'tool-call', arguments: '{}' });
    expect(Object.isFrozen(compactedAssistant)).toBe(true);
    expect(compactedResult?.id).toBe(r1.id);
    expect(compactedResult?.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('Superseded') });
    expect(Object.isFrozen(compactedResult)).toBe(true);
    expect(updates.has(SessionSeq(2))).toBe(false);

    const secondRun = projection.project(events[2] as SessionEvent<'canvas/updated'>, {
      nodes: [SessionSeq(0), SessionSeq(1), SessionSeq(2)],
      events,
      baseSeq: SessionLogOffset(0),
      messages: updates,
    });
    expect(secondRun.size).toBe(0);
  });

  it('injects canonical scene graph snapshot during agent/pre-step when scene has nodes', async () => {
    const { ctx, getPreStep } = createHarnessContext(['api']);
    apply(ctx, { summaryMaxChars: 500 });
    const preStep = getPreStep();
    const controller = new AbortController();

    const result = await preStep(
      { agent: { session: {} }, signal: controller.signal },
      async () => ({ kind: 'enter', messages: [] }),
    ) as { kind: string; messages: Message[] };

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.role).toBe('user');
    expect(result.messages[0]?.content[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('<scene_graph>'),
    });
  });
});
