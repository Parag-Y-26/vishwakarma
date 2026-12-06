import { describe, expect, it, vi } from 'vitest';
import type { Context } from '@deepseek-ai/cordis';
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent';
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools';
import { createEmptySceneSnapshot } from '../../../web/src/types/scene.ts';
import type { CanvasUpdate } from '../../vishwakarma-canvas/src/scene.ts';
import { apply } from './index.ts';

function makeCrowdedScene(nodeCount: number) {
  const snap = createEmptySceneSnapshot('graph');
  for (let i = 1; i <= nodeCount; i += 1) {
    const id = `svc-${i}`;
    snap.nodes[id] = {
      id,
      label: `Service ${i}`,
      kind: i % 2 === 0 ? 'database' : 'service',
      status: 'normal',
    };
    snap.nodeOrder.push(id);
  }
  return snap;
}

describe('vishwakarma-subagents plugin', () => {
  it('spawns Critique and Declutter subagents in parallel and commits burnt-amber circles + clusters', async () => {
    const tools = new Map<string, ToolDefinition>();
    const commits: CanvasUpdate[] = [];
    let preStepHandler:
      | ((input: { agent: Agent; signal: AbortSignal }, next: () => Promise<PreStepDecision>) => Promise<PreStepDecision>)
      | undefined;

    const scene = makeCrowdedScene(14);
    const startActivation = vi.fn(async (spec: { name?: string }) => ({
      childId: `child-${spec.name}` as never,
      name: spec.name ?? 'agent-1',
      result: Promise.resolve({
        stopReason: 'completed' as const,
        output: [],
        structured: spec.name?.startsWith('pcrit') || spec.name?.startsWith('critique')
          ? {
              findings: [
                { nodeId: 'svc-2', note: 'Single database bottleneck', markWarning: true },
              ],
            }
          : {
              clusters: [
                { groupId: 'grp-api', label: 'API Services', nodeIds: ['svc-1', 'svc-3', 'svc-5'] },
                { groupId: 'grp-data', label: 'Data Layer', nodeIds: ['svc-2', 'svc-4', 'svc-6'] },
              ],
            },
      }),
      dispose: vi.fn(async () => {}),
    }));

    const fakeAgent = { id: 'lead', session: { id: 's-1', header: {} }, options: {} } as unknown as Agent;

    const ctx = {
      tools: {
        register: vi.fn((def: ToolDefinition) => {
          tools.set(def.name, def);
          return () => tools.delete(def.name);
        }),
      },
      subagents: { startActivation },
      canvas: {
        snapshot: vi.fn(() => scene),
        commit: vi.fn((_agent: Agent, callId: string, update: CanvasUpdate) => {
          commits.push(update);
          return {
            accepted: true as const,
            action: update.action,
            surface: 'graph',
            turn: 2,
            nodeCount: 14,
            edgeCount: 0,
            deliverableId: `canvas:s-1:${callId}`,
          };
        }),
      },
      effect: vi.fn((fn: () => () => void) => fn()),
      on: vi.fn((event: string, listener: typeof preStepHandler) => {
        if (event === 'agent/pre-step') preStepHandler = listener;
        return () => {};
      }),
    } as unknown as Context;

    apply(ctx);
    expect([...tools.keys()].sort()).toEqual([
      'critique_canvas',
      'declutter_canvas',
      'review_canvas_parallel',
    ]);

    const decision = await preStepHandler?.(
      { agent: fakeAgent, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [] }),
    );
    expect(decision?.kind).toBe('enter');
    if (decision?.kind === 'enter') {
      expect(decision.messages.length).toBe(1);
    }

    const parallelTool = tools.get('review_canvas_parallel')!;
    const exec: ToolRunContext = {
      agent: fakeAgent,
      callId: 'call-1',
      signal: new AbortController().signal,
    } as unknown as ToolRunContext;

    const result = (await parallelTool.execute({}, exec)) as {
      accepted: boolean;
      annotationsAdded: number;
      groupsCreated: number;
      parallel: boolean;
    };

    expect(startActivation).toHaveBeenCalledTimes(2);
    expect(result.accepted).toBe(true);
    expect(result.parallel).toBe(true);
    expect(result.annotationsAdded).toBe(1);
    expect(result.groupsCreated).toBe(2);

    const committed = commits[0];
    expect(committed.action).toBe('patch_scene');
    if (committed.action === 'patch_scene') {
      const circleOp = committed.ops.find((op) => op.op === 'add_annotation');
      expect(circleOp).toMatchObject({
        op: 'add_annotation',
        targetId: 'svc-2',
        style: 'circle',
        color: '#C05800',
      });
    }
  });
});
