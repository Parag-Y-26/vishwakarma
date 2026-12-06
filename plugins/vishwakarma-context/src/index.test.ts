import { describe, expect, it, vi } from 'vitest';
import type { Context } from '@deepseek-ai/cordis';
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent';
import { brandString } from '@deepseek-ai/dsh-brand';
import {
  createAssistantMessage,
  createToolResultMessage,
  createUserMessage,
  type Message,
  type ToolCallId,
  type UserMessage,
} from '@deepseek-ai/dsh-llm';
import {
  SessionLogOffset,
  SessionSeq,
  type Session,
  type SessionEvent,
  type SessionMessageProjection,
} from '@deepseek-ai/dsh-session';
import { apply } from './index.ts';
import { CANVAS_UPDATED_RECORD_TYPE } from '../../vishwakarma-canvas/src/types.ts';
import {
  CanvasUpdateSchema,
  createEmptySceneSnapshot,
  reduceCanvasUpdate,
  type SceneSnapshot,
} from '../../vishwakarma-canvas/src/scene.ts';

type PreStepHook = (
  payload: { agent: Agent; signal: AbortSignal },
  next: () => Promise<PreStepDecision>,
) => Promise<PreStepDecision>;

const firstCall = brandString<ToolCallId>('call-first');
const secondCall = brandString<ToolCallId>('call-second');

function message(text: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } });
}

function oldSummary(text = 'stale summary'): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: {
      kind: 'vishwakarma-context',
      form: 'snapshot',
      sections: [{ name: 'vishwakarma-context', text }],
    },
  });
}

function createFixture(snapshot: SceneSnapshot) {
  const listeners = new Map<string, unknown>();
  let projection: SessionMessageProjection | undefined;
  const on = vi.fn((event: string, listener: unknown) => {
    listeners.set(event, listener);
    return vi.fn();
  });
  const registerMessageProjection = vi.fn((def: SessionMessageProjection) => {
    projection = def;
    return async () => {};
  });
  const readSnapshot = vi.fn(() => snapshot);
  const ctx = {
    on,
    canvas: { snapshot: readSnapshot },
    sessions: { registerMessageProjection },
  } as unknown as Context;
  apply(ctx, { summaryMaxChars: 1000 });
  const hook = listeners.get('agent/pre-step') as PreStepHook;
  const session = { id: 'session-1' } as Session;
  const agent = { session } as Agent;
  return { hook, agent, on, readSnapshot, registerMessageProjection, getProjection: () => projection! };
}

function enter(messages: UserMessage[]): PreStepDecision {
  return { kind: 'enter', messages };
}

describe('vishwakarma-context plugin', () => {
  it('replaces stale summaries with one current canonical scene summary', async () => {
    const snapshot = reduceCanvasUpdate(createEmptySceneSnapshot('graph'), CanvasUpdateSchema.parse({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'api', label: '<API>' } }],
    }));
    const fixture = createFixture(snapshot);
    const ordinary = message('Continue the design');
    const decision = enter([ordinary, oldSummary(), oldSummary('older summary')]);

    const result = await fixture.hook(
      { agent: fixture.agent, signal: new AbortController().signal },
      async () => decision,
    );

    expect(result.kind).toBe('enter');
    if (result.kind !== 'enter') return;
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toBe(ordinary);
    const summary = result.messages[1];
    expect(summary?.source.kind).toBe('vishwakarma-context');
    expect(summary?.content[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('<scene_graph>'),
    });
    const text = summary?.content[0]?.type === 'text' ? summary.content[0].text : '';
    expect(text).toContain('"id":"api"');
    expect(text).toContain('\\u003cAPI>');
    expect(text).not.toContain('stale summary');
    expect(fixture.on).toHaveBeenCalledWith('agent/pre-step', expect.any(Function), { prepend: true });
  });

  it('is idempotent when the latest canonical summary is already current', async () => {
    const snapshot = reduceCanvasUpdate(createEmptySceneSnapshot('graph'), CanvasUpdateSchema.parse({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
    }));
    const fixture = createFixture(snapshot);
    const signal = new AbortController().signal;
    const first = await fixture.hook(
      { agent: fixture.agent, signal },
      async () => enter([message('Continue')]),
    );

    const second = await fixture.hook(
      { agent: fixture.agent, signal },
      async () => first,
    );
    expect(second).toBe(first);
  });

  it('removes stale summaries for an empty scene without dropping ordinary messages', async () => {
    const fixture = createFixture(createEmptySceneSnapshot('graph'));
    const ordinary = message('Start again');
    const decision = enter([ordinary, oldSummary()]);

    const result = await fixture.hook(
      { agent: fixture.agent, signal: new AbortController().signal },
      async () => decision,
    );
    expect(result).toEqual(enter([ordinary]));

    const unchanged = enter([ordinary]);
    const same = await fixture.hook(
      { agent: fixture.agent, signal: new AbortController().signal },
      async () => unchanged,
    );
    expect(same).toBe(unchanged);
  });

  it('leaves rejected and aborted decisions untouched', async () => {
    const fixture = createFixture(createEmptySceneSnapshot('graph'));
    const rejected: PreStepDecision = { kind: 'reject' };
    await expect(fixture.hook(
      { agent: fixture.agent, signal: new AbortController().signal },
      async () => rejected,
    )).resolves.toBe(rejected);

    const controller = new AbortController();
    controller.abort();
    const decision = enter([message('Do not run')]);
    await expect(fixture.hook(
      { agent: fixture.agent, signal: controller.signal },
      async () => decision,
    )).resolves.toBe(decision);
    expect(fixture.readSnapshot).not.toHaveBeenCalled();
  });

  it('registers plugin:vishwakarma-canvas/updated message projection that freezes compacted superseded patches idempotently', () => {
    const fixture = createFixture(createEmptySceneSnapshot('graph'));
    const projection = fixture.getProjection();
    expect(projection.type).toBe(CANVAS_UPDATED_RECORD_TYPE);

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

    const updates = projection.project(events[2] as unknown as SessionEvent, {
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

    const secondRun = projection.project(events[2] as unknown as SessionEvent, {
      nodes: [SessionSeq(0), SessionSeq(1), SessionSeq(2)],
      events,
      baseSeq: SessionLogOffset(0),
      messages: updates,
    });
    expect(secondRun.size).toBe(0);
  });

  it('fails loudly for invalid summary limits', () => {
    const ctx = {
      on: vi.fn(),
      sessions: { registerMessageProjection: vi.fn() },
    } as unknown as Context;
    expect(() => apply(ctx, { summaryMaxChars: 1 })).toThrow(RangeError);
    expect(() => apply(ctx, { summaryMaxChars: 2.5 })).toThrow(RangeError);
  });
});
