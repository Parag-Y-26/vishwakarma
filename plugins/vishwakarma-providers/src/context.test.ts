import { describe, expect, it } from 'vitest';
import { brandString } from '@deepseek-ai/dsh-brand';
import { createAssistantMessage, createSystemMessage, createToolResultMessage, createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm';
import type { GenerateOptions } from '@deepseek-ai/dsh-llm';
import { toV4Prompt, toV4Tools } from './context.ts';

const callId = brandString<ToolCallId>('call-1');

function options(): GenerateOptions {
  return {
    provider: 'openai',
    model: 'gpt-4.1',
    system: 'Base instructions',
    messages: [
      createSystemMessage('System history'),
      createUserMessage({ content: [{ type: 'text', text: 'Draw a graph' }], source: { kind: 'user' } }),
      createAssistantMessage({
        content: [{ type: 'tool-call', id: callId, name: 'update_canvas', arguments: '{"action":"patch_scene","ops":[]}' }],
        source: { provider: 'openai', model: 'gpt-4.1' },
      }),
      createToolResultMessage({ callId, content: [{ type: 'text', text: 'Accepted' }], isError: false }),
    ],
    tools: [{ name: 'update_canvas', description: 'Update canvas', parameters: { type: 'object', properties: {} } }],
  };
}

describe('V4 prompt conversion', () => {
  it('combines leading system text and preserves tool history', () => {
    const prompt = toV4Prompt(options());
    expect(prompt[0]).toEqual({ role: 'system', content: 'Base instructions\n\nSystem history' });
    expect(prompt[2]?.role).toBe('assistant');
    expect(prompt[2]?.content[0]).toMatchObject({
      type: 'tool-call',
      toolCallId: callId,
      input: { action: 'patch_scene', ops: [] },
    });
    expect(prompt[3]).toMatchObject({
      role: 'tool',
      content: [{ type: 'tool-result', toolName: 'update_canvas', output: { type: 'text', value: 'Accepted' } }],
    });
  });

  it('projects declaration-only tools', () => {
    expect(toV4Tools(options())).toEqual([{
      type: 'function',
      name: 'update_canvas',
      description: 'Update canvas',
      inputSchema: { type: 'object', properties: {} },
    }]);
  });

  it('rejects malformed historical tool arguments', () => {
    const input = options();
    input.messages = [createAssistantMessage({
      content: [{ type: 'tool-call', id: callId, name: 'update_canvas', arguments: '{bad' }],
      source: { provider: 'openai', model: 'gpt-4.1' },
    })];
    expect(() => toV4Prompt(input)).toThrow(/valid JSON/);
  });
});
