import { describe, expect, it } from 'vitest';
import type { HarnessNotification } from '@deepseek-ai/dsh-sdk-client';
import { projectNotification } from './notifications';

function notify(method: string, params: Record<string, unknown>): HarnessNotification {
  return { method, params } as unknown as HarnessNotification;
}

describe('projectNotification', () => {
  it('maps subagent lifecycle notifications and ignores incomplete payloads', () => {
    const toolNames = new Map<string, string>();
    expect(projectNotification(
      notify('subagent.started', { childSessionId: 'sub-1', parentSessionId: 'root-1' }),
      toolNames,
    )).toEqual([
      {
        type: 'subagent_spawn',
        agentId: 'sub-1',
        role: 'subagent',
        targetId: 'root-1',
      },
    ]);

    expect(projectNotification(
      notify('subagent.started', { childSessionId: 123 }),
      toolNames,
    )).toEqual([]);

    expect(projectNotification(
      notify('subagent.finished', { agentId: 'sub-1', stopReason: 'completed' }),
      toolNames,
    )).toEqual([
      {
        type: 'subagent_done',
        agentId: 'sub-1',
        summary: 'completed',
      },
    ]);
  });

  it('tracks tool calls across tool/call and tool/result including input/output previews and errors', () => {
    const toolNames = new Map<string, string>();

    expect(projectNotification(notify('session.event', {
      sessionId: 's-1',
      event: {
        type: 'tool/call',
        time: 100,
        data: { callId: 'c-1', name: 'update_canvas', arguments: { action: 'patch_scene' } },
      },
    }), toolNames)).toEqual([
      {
        type: 'tool_start',
        toolName: 'update_canvas',
        callId: 'c-1',
        input: '{"action":"patch_scene"}',
        timestamp: 100,
      },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-1',
      event: {
        type: 'tool/result',
        time: 120,
        data: { message: { toolCallId: 'c-1', isError: false, content: [{ type: 'text', text: 'ok' }] } },
      },
    }), toolNames)).toEqual([
      { type: 'tool_end', toolName: 'update_canvas', callId: 'c-1', ok: true, output: 'ok', timestamp: 120 },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-1',
      event: {
        type: 'tool/result',
        time: 130,
        data: {
          message: {
            toolCallId: 'missing-call',
            isError: true,
            content: [{ type: 'text', text: 'bad args' }],
          },
        },
      },
    }), toolNames)).toEqual([
      {
        type: 'tool_end',
        toolName: 'unknown',
        callId: 'missing-call',
        ok: false,
        error: 'bad args',
        timestamp: 130,
      },
    ]);
  });

  it('projects canvas/updated deliverables, reasoning, streaming deltas, usage, and assistant messages', () => {
    const toolNames = new Map<string, string>();
    const patch = { action: 'patch_scene', ops: [] };

    expect(projectNotification(notify('session.event', {
      sessionId: 's-2',
      event: {
        type: 'canvas/updated',
        seq: 9,
        time: 200,
        data: { patch },
      },
    }), toolNames)).toEqual([
      {
        type: 'deliverable_patch',
        patch,
        deliverableId: 'canvas:s-2:9',
        timestamp: 200,
      },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-2',
      event: {
        type: 'plugin:vishwakarma-canvas/updated',
        seq: 10,
        time: 205,
        ignorable: true,
        data: { patch },
      },
    }), toolNames)).toEqual([
      {
        type: 'deliverable_patch',
        patch,
        deliverableId: 'canvas:s-2:10',
        timestamp: 205,
      },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-2',
      event: {
        type: 'assistant/message',
        time: 210,
        data: {
          message: {
            content: [
              { type: 'reasoning', text: 'Planning graph layout.' },
              { type: 'text', text: 'Hello ' },
              { type: 'tool-call' },
              { type: 'text', text: 'world' },
            ],
          },
        },
      },
    }), toolNames)).toEqual([
      { type: 'reasoning_message', text: 'Planning graph layout.', timestamp: 210 },
      { type: 'assistant_message', text: 'Hello world', timestamp: 210 },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-2',
      event: {
        type: 'text/delta',
        time: 211,
        data: { delta: 'Hi' },
      },
    }), toolNames)).toEqual([
      { type: 'assistant_delta', delta: 'Hi', timestamp: 211 },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-2',
      event: {
        type: 'reasoning/delta',
        time: 212,
        data: { delta: 'Thinking...' },
      },
    }), toolNames)).toEqual([
      { type: 'reasoning_delta', delta: 'Thinking...', timestamp: 212 },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-2',
      event: {
        type: 'llm/usage',
        time: 213,
        data: { inputTokens: 120, outputTokens: 45, reasoningTokens: 15 },
      },
    }), toolNames)).toEqual([
      { type: 'usage', inputTokens: 120, outputTokens: 45, reasoningTokens: 15, totalTokens: 165, timestamp: 213 },
    ]);

    // Tool-only assistant message with no text must not emit an empty assistant_message
    expect(projectNotification(notify('session.event', {
      sessionId: 's-2',
      event: {
        type: 'assistant/message',
        time: 215,
        data: {
          message: {
            content: [{ type: 'tool-call' }],
          },
        },
      },
    }), toolNames)).toEqual([]);

    expect(projectNotification(notify('other.method', {}), toolNames)).toEqual([]);
  });

  it('projects turn and provider error notifications to run_error', () => {
    const toolNames = new Map<string, string>();

    expect(projectNotification(notify('session.event', {
      sessionId: 's-3',
      event: {
        type: 'llm/error',
        data: { failure: { message: 'NVIDIA NIM requires credential NVIDIA_API_KEY' } },
      },
    }), toolNames)).toEqual([
      { type: 'run_error', error: 'NVIDIA NIM requires credential NVIDIA_API_KEY' },
    ]);

    expect(projectNotification(notify('session.event', {
      sessionId: 's-3',
      event: {
        type: 'turn/end',
        data: { stopReason: 'error', error: 'HTTP 401 Unauthorized' },
      },
    }), toolNames)).toEqual([
      { type: 'run_error', error: 'HTTP 401 Unauthorized' },
    ]);
  });
});
