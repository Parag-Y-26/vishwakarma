import { describe, expect, it, vi } from 'vitest';
import { Service, type Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session } from '@deepseek-ai/dsh-session';
import type { ToolDefinition } from '@deepseek-ai/dsh-tools';
import CanvasService from './index.ts';
import {
  CanvasUpdateSchema,
  createEmptySceneSnapshot,
  reduceCanvasUpdate,
  type CanvasUpdate,
} from './scene.ts';

function createFixture() {
  const events: Array<{ type: string; seq: number; time: number; data: any }> = [];
  const session = {
    id: 'session-1',
    snapshotEvents: () => events,
    append: (type: string, data: unknown) => {
      const event = { type, seq: events.length + 1, time: 1_700_000_000_000, data };
      events.push(event);
      return event;
    },
  } as unknown as Session;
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
  return { ctx, session, events, boundary, register, unregister, emit, provide };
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
    fixture.events.push(
      { type: 'canvas/updated', seq: 1, time: 1, data: { snapshot: first } },
      { type: 'canvas/updated', seq: 2, time: 2, data: { snapshot: latest } },
    );

    expect(service.snapshot(fixture.session)).toBe(latest);
    expect(service.snapshot(fixture.session).nodeOrder).toEqual(['api', 'db']);
  });

  it('commits validated scene snapshots and emits surface changes after append', () => {
    const fixture = createFixture();
    const service = new CanvasService(fixture.ctx);
    const agent = { session: fixture.session } as Agent;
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
      deliverableId: 'canvas:session-1:1',
    });
    expect(fixture.events[0]?.data.patch).toEqual(firstUpdate);
    expect(fixture.events[0]?.data.snapshot.turn).toBe(1);
    expect(fixture.emit).toHaveBeenLastCalledWith('canvas/surface-changed', fixture.session, 'graph');

    const second = service.commit(agent, 'call-2', CanvasUpdateSchema.parse({
      action: 'patch_scene',
      ops: [
        { op: 'add_node', node: { id: 'db', label: 'Database' } },
        { op: 'add_edge', edge: { id: 'api-db', source: 'api', target: 'db' } },
      ],
    }));
    expect(second).toMatchObject({ nodeCount: 2, edgeCount: 1, deliverableId: 'canvas:session-1:2' });
    expect(service.snapshot(fixture.session).turn).toBe(2);
  });

  it('rejects commits outside an open turn and invalid summary limits', () => {
    const fixture = createFixture();
    fixture.boundary.openTurnStartSeq = null;
    const service = new CanvasService(fixture.ctx);

    expect(() => service.commit({ session: fixture.session } as Agent, 'call-1', {
      action: 'patch_scene',
      ops: [],
    })).toThrow('update_canvas requires an open turn');
    expect(fixture.events).toHaveLength(0);
    expect(() => new CanvasService(fixture.ctx, { summaryMaxChars: 1 })).toThrow(RangeError);
    expect(() => new CanvasService(fixture.ctx, { summaryMaxChars: 2.5 })).toThrow(RangeError);
  });
});
