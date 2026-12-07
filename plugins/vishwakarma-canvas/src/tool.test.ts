import { describe, expect, it, vi } from 'vitest';
import type { Agent } from '@deepseek-ai/dsh-agent';
import {
  ToolArgsError,
  ToolContextUnavailableError,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools';
import { CanvasUpdateSchema, createEmptySceneSnapshot, type CanvasUpdate } from './scene.ts';
import { CANVAS_UPDATE_TOOL_PARAMETERS } from './tool-parameters.ts';
import { createUpdateCanvasTool, type CanvasToolHost, type UpdateCanvasResult } from './tool.ts';

const accepted: UpdateCanvasResult = {
  accepted: true,
  action: 'patch_scene',
  surface: 'graph',
  turn: 2,
  nodeCount: 1,
  edgeCount: 0,
  deliverableId: 'canvas:session-1:4',
};

function createHost(autoSelectSurface = true) {
  const commit = vi.fn(() => accepted);
  const host: CanvasToolHost = {
    autoSelectSurface: vi.fn(() => autoSelectSurface),
    snapshot: vi.fn(() => createEmptySceneSnapshot('graph')),
    commit,
  };
  return { host, commit };
}

function execution(agent?: Agent): Parameters<ToolDefinition['execute']>[1] {
  return {
    callId: 'call-1',
    rootCallId: 'call-1',
    name: 'update_canvas',
    arguments: {},
    token: Symbol('update-canvas-test'),
    signal: new AbortController().signal,
    deferContext: vi.fn(),
    concludeTurn: vi.fn(),
    ...agent ? { agent } : {},
  } as unknown as Parameters<ToolDefinition['execute']>[1];
}

describe('createUpdateCanvasTool', () => {
  it('exposes an OpenAI/NIM-compatible root object JSON schema without oneOf or const', () => {
    expect(CANVAS_UPDATE_TOOL_PARAMETERS.type).toBe('object');
    expect(CANVAS_UPDATE_TOOL_PARAMETERS.properties).toBeDefined();
    expect(CANVAS_UPDATE_TOOL_PARAMETERS.required).toEqual(['action']);

    const serialized = JSON.stringify(CANVAS_UPDATE_TOOL_PARAMETERS);
    expect(serialized).not.toContain('"oneOf"');
    expect(serialized).not.toContain('"const"');
  });

  it('validates and forwards a semantic update with its agent and call identity', async () => {
    const { host, commit } = createHost();
    const tool = createUpdateCanvasTool(host);
    const agent = { session: { id: 'session-1' } } as Agent;
    const rawUpdate = {
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
    };
    const normalizedUpdate: CanvasUpdate = CanvasUpdateSchema.parse(rawUpdate);

    await expect(tool.execute(rawUpdate, execution(agent))).resolves.toBe(accepted);
    expect(commit).toHaveBeenCalledWith(agent, 'call-1', normalizedUpdate);
    expect(tool.name).toBe('update_canvas');
    expect(tool.environment).toBe('independent');
  });

  it('rejects malformed model arguments before commit', async () => {
    const { host, commit } = createHost();
    const tool = createUpdateCanvasTool(host);

    await expect(tool.execute({
      action: 'patch_scene',
      ops: [{ op: 'add_node', node: { id: '', label: '' } }],
    }, execution({} as Agent))).rejects.toBeInstanceOf(ToolArgsError);
    expect(commit).not.toHaveBeenCalled();
  });

  it('requires an agent session and honors disabled automatic surface selection', async () => {
    const { host, commit } = createHost(false);
    const tool = createUpdateCanvasTool(host);
    const update: CanvasUpdate = {
      action: 'switch_surface',
      surface: 'timeline',
      reason: 'Show delivery order',
    };

    await expect(tool.execute(update, execution())).rejects.toBeInstanceOf(ToolContextUnavailableError);
    await expect(tool.execute(update, execution({} as Agent))).rejects.toBeInstanceOf(ToolArgsError);
    expect(commit).not.toHaveBeenCalled();
  });

  it('renders canonical results and contains invalid result payloads', () => {
    const { host } = createHost();
    const tool = createUpdateCanvasTool(host);
    const value = JSON.parse(JSON.stringify(accepted));

    expect(tool.output.render({}, value)).toEqual([{
      type: 'text',
      text: 'Canvas patch_scene accepted on graph (turn 2): 1 nodes, 0 edges. Deliverable canvas:session-1:4.',
    }]);
    expect(tool.output.presentationMeta?.({}, value)).toEqual(value);
    expect(tool.output.render({}, {})).toEqual([{
      type: 'text',
      text: 'Canvas update result was invalid.',
    }]);
  });
});
