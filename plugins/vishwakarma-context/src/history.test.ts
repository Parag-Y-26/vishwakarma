import { describe, expect, it } from 'vitest';
import { brandString } from '@deepseek-ai/dsh-brand';
import { createAssistantMessage, createToolResultMessage, createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm';
import { compactRawCanvasPatches } from './history.ts';

const first = brandString<ToolCallId>('call-first');
const latest = brandString<ToolCallId>('call-latest');

function canvasAssistant(id: ToolCallId, args: string) {
  return createAssistantMessage({
    content: [
      { type: 'text', text: 'Updating the scene.' },
      { type: 'tool-call', id, name: 'update_canvas', arguments: args },
    ],
    source: { provider: 'test', model: 'test-model' },
  });
}

function canvasResult(id: ToolCallId) {
  return createToolResultMessage({
    callId: id,
    content: [{ type: 'text', text: 'Canvas accepted: 3 nodes.' }],
    isError: false,
  });
}

describe('raw canvas history compaction', () => {
  it('blanks superseded patch arguments and results but preserves the latest exchange', () => {
    const messages = [
      canvasAssistant(first, '{"action":"patch_scene","ops":[{"op":"add_node"}]}'),
      canvasResult(first),
      createUserMessage({ content: [{ type: 'text', text: 'Continue' }], source: { kind: 'user' } }),
      canvasAssistant(latest, '{"action":"patch_scene","ops":[{"op":"focus"}]}'),
      canvasResult(latest),
    ];

    const compacted = compactRawCanvasPatches(messages);
    const oldAssistant = compacted[0];
    const oldResult = compacted[1];
    const newAssistant = compacted[3];
    const newResult = compacted[4];
    expect(oldAssistant?.content[1]).toMatchObject({ arguments: '{}' });
    expect(oldResult?.content[0]).toMatchObject({ text: expect.stringContaining('Superseded') });
    const latestCall = messages[3]?.content[1];
    expect(latestCall?.type).toBe('tool-call');
    expect(newAssistant?.content[1]).toMatchObject({ arguments: latestCall?.type === 'tool-call' ? latestCall.arguments : undefined });
    expect(newResult).toBe(messages[4]);

    const secondPass = compactRawCanvasPatches(compacted);
    expect(secondPass[0]).toBe(compacted[0]);
    expect(secondPass[1]).toBe(compacted[1]);
  });

  it('leaves ordinary and single-canvas-exchange history unchanged', () => {
    const ordinary = [createUserMessage({ content: [{ type: 'text', text: 'Hello' }], source: { kind: 'user' } })];
    expect(compactRawCanvasPatches(ordinary)).toEqual(ordinary);

    const one = [canvasAssistant(first, '{"action":"patch_scene","ops":[]}'), canvasResult(first)];
    const compacted = compactRawCanvasPatches(one);
    expect(compacted[0]).toBe(one[0]);
    expect(compacted[1]).toBe(one[1]);
  });
});
