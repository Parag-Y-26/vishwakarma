import { describe, expect, it, vi } from 'vitest';
import { Context, Service } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { buildSessionHeader, checkSessionLog, SessionId, type Session } from '@deepseek-ai/dsh-session';
import { ArraySessionData } from '@deepseek-ai/dsh-session-data';
import { SessionStore } from '@deepseek-ai/dsh-session-store';
import type { ToolDefinition } from '@deepseek-ai/dsh-tools';
import CanvasService from './index.ts';
import { CANVAS_UPDATED_RECORD_TYPE } from './types.ts';
import {
  CanvasUpdateSchema,
  createEmptySceneSnapshot,
  reduceCanvasUpdate,
  type CanvasUpdate,
} from './scene.ts';

function createFixture() {
  const cordisCtx = new Context();
  const store = new SessionStore(cordisCtx);
  const id = SessionId('session-1');
  const data = new ArraySessionData(
    checkSessionLog(id, buildSessionHeader(id), undefined, undefined, 'snapshot'),
  );
  const session = store.prepare(data, { mode: 'create' });
  const detach = store.enter(session);
  store.announce(session);

  const boundary = { openTurnStartSeq: 1 as number | null, lastTurn: 3 };
  const unregister = vi.fn();
  const register = vi.fn((_tool: ToolDefinition) => unregister);
  const emit = vi.fn();
  const turnBoundaryOf = vi.fn(() => boundary);
  const provide = vi.fn();
  const ctx = {
    reflect: { provide },
    tools: { register },
    agents: { turnBoundaryOf },
    emit,
  } as unknown as Context;
  return { ctx, session, detach, boundary, register, unregister, emit, provide };
}

describe('CanvasService', () => {
  it('registers update_canvas during service initialization and disposes it', async () => {
    const fixture = createFixture();
    const service = new CanvasService(fixture.ctx);
    const initialization = service[Service.init]();
    const yielded = await initialization.next();

    expect(yielded.done).toBe(false);
    expect(fixture.register).toHaveBeenCalledOnce();
    expect(fixture.register.mock.calls[0]?.[0].name).toBe('update_canvas');
    expect(fixture.provide).toHaveBeenCalledWith('canvas', service, undefined);
    expect(await initialization.next()).toMatchObject({ done: true });

    if (typeof yielded.value === 'function') yielded.value();
    expect(fixture.unregister).toHaveBeenCalledOnce();
  });

  it('folds the latest durable canvas event and defaults an empty session surface', () => {
    const fixture = createFixture();
    const service = new CanvasService(fixture.ctx, { defaultSurface: 'timeline' });
    expect(service.snapshot(fixture.session)).toEqual(createEmptySceneSnapshot('timeline'));

    const first = reduceCanvasUpdate(createEmptySceneSnapshot('graph'), CanvasUpdateSchema.parse({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
    }));
    const latest = reduceCanvasUpdate(first, CanvasUpdateSchema.parse({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'db', label: 'Database' } }],
    }));
    const fakeSession = {
      id: 'session-fake',
      snapshotEvents: () => [
        { type: CANVAS_UPDATED_RECORD_TYPE, seq: 0, time: 1, ignorable: true, data: { snapshot: first } },
        { type: CANVAS_UPDATED_RECORD_TYPE, seq: 1, time: 2, ignorable: true, data: { snapshot: latest } },
      ],
    } as unknown as Session;

    expect(service.snapshot(fakeSession)).toBe(latest);
    expect(service.snapshot(fakeSession).nodeOrder).toEqual(['api', 'db']);
  });

  it('commits validated scene snapshots as ignorable plugin records and emits surface changes after append', () => {
    const fixture = createFixture();
    try {
      const service = new CanvasService(fixture.ctx);
      const agent = { session: fixture.session } as unknown as Agent;
      const firstUpdate: CanvasUpdate = CanvasUpdateSchema.parse({
        action: 'patch_scene',
        ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
      });

      expect(service.commit(agent, 'call-1', firstUpdate)).toEqual({
        accepted: true,
        action: 'patch_scene',
        surface: 'graph',
        turn: 3,
        nodeCount: 1,
        edgeCount: 0,
        deliverableId: 'canvas:session-1:0',
      });
      const eventsAfterFirst = fixture.session.snapshotEvents();
      expect(eventsAfterFirst[0]).toMatchObject({
        type: CANVAS_UPDATED_RECORD_TYPE,
        ignorable: true,
      });
      expect((eventsAfterFirst[0]?.data as { patch: unknown }).patch).toEqual(firstUpdate);
      expect((eventsAfterFirst[0]?.data as { snapshot: { turn: number } }).snapshot.turn).toBe(1);
      expect(fixture.emit).toHaveBeenLastCalledWith('canvas/surface-changed', fixture.session, 'graph');

      const second = service.commit(agent, 'call-2', CanvasUpdateSchema.parse({
        action: 'patch_scene',
        ops: [
          { op: 'add_node', node: { id: 'db', label: 'Database' } },
          { op: 'add_edge', edge: { id: 'api-db', source: 'api', target: 'db' } },
        ],
      }));
      expect(second).toMatchObject({ nodeCount: 2, edgeCount: 1, deliverableId: 'canvas:session-1:1' });
      expect(service.snapshot(fixture.session).turn).toBe(2);
    } finally {
      fixture.detach();
    }
  });

  it('rejects commits outside an open turn and invalid summary limits', () => {
    const fixture = createFixture();
    try {
      fixture.boundary.openTurnStartSeq = null;
      const service = new CanvasService(fixture.ctx);

      expect(() => service.commit({ session: fixture.session } as unknown as Agent, 'call-1', {
        action: 'patch_scene',
        ops: [],
      })).toThrow('update_canvas requires an open turn');
      expect(fixture.session.snapshotEvents()).toHaveLength(0);
      expect(() => new CanvasService(fixture.ctx, { summaryMaxChars: 1 })).toThrow(RangeError);
      expect(() => new CanvasService(fixture.ctx, { summaryMaxChars: 2.5 })).toThrow(RangeError);
    } finally {
      fixture.detach();
    }
  });
});
