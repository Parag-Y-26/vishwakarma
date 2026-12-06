import { describe, expect, it } from 'vitest';
import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamPart } from '@ai-sdk/provider';
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm';
import { resolveProfiles } from './config.ts';
import { streamProvider } from './stream.ts';

const profile = resolveProfiles().get('openrouter')!;
const options: GenerateOptions = {
  provider: 'openrouter',
  model: 'anthropic/claude-3.7-sonnet',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
};

function model(parts: LanguageModelV4StreamPart[], inspect?: (options: LanguageModelV4CallOptions) => void): LanguageModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'mock',
    modelId: 'mock-model',
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error('not used')),
    doStream: (callOptions) => {
      inspect?.(callOptions);
      const stream = new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          for (const part of parts) controller.enqueue(part);
          controller.close();
        },
      });
      return Promise.resolve({ stream });
    },
  };
}

async function collect(parts: LanguageModelV4StreamPart[]): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = [];
  for await (const chunk of streamProvider(model(parts), options, profile)) chunks.push(chunk);
  return chunks;
}

const usage: LanguageModelV4StreamPart & { type: 'finish' } = {
  type: 'finish',
  finishReason: { unified: 'stop', raw: 'stop' },
  usage: {
    inputTokens: { total: 20, noCache: 12, cacheRead: 5, cacheWrite: 3 },
    outputTokens: { total: 8, text: 6, reasoning: 2 },
  },
};

describe('V4 stream translation', () => {
  it('emits ordered blocks, raw tool JSON, usage, then finish', async () => {
    const chunks = await collect([
      { type: 'text-start', id: 'text-1' },
      { type: 'text-delta', id: 'text-1', delta: 'Hello' },
      { type: 'text-end', id: 'text-1' },
      { type: 'reasoning-start', id: 'reason-1' },
      { type: 'reasoning-delta', id: 'reason-1', delta: 'Think' },
      { type: 'reasoning-end', id: 'reason-1' },
      { type: 'tool-input-start', id: 'call-1', toolName: 'update_canvas' },
      { type: 'tool-input-delta', id: 'call-1', delta: '{"action":' },
      { type: 'tool-input-delta', id: 'call-1', delta: '"patch_scene"}' },
      { type: 'tool-input-end', id: 'call-1' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'update_canvas', input: '{"action":"patch_scene"}' },
      { ...usage, finishReason: { unified: 'tool-calls', raw: 'tool_calls' } },
    ]);

    expect(chunks[0]).toMatchObject({ type: 'block-start', index: 0, blockType: 'text' });
    expect(chunks[1]).toMatchObject({ type: 'text-delta', text: 'Hello' });
    expect(chunks[2]).toMatchObject({ type: 'block-end', block: { type: 'text', text: 'Hello' } });
    expect(chunks.at(-2)).toMatchObject({
      type: 'usage',
      usage: { inputTokens: 12, outputTokens: 8, totalTokens: 28, cacheReadTokens: 5, cacheWriteTokens: 3, reasoningTokens: 2 },
    });
    expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'tool-calls' } });
    expect(chunks.find((chunk) => chunk.type === 'block-end' && chunk.block.type === 'tool-call')).toMatchObject({
      block: { arguments: '{"action":"patch_scene"}' },
    });
  });

  it('maps an empty completion to EMPTY_RESPONSE', async () => {
    const chunks = await collect([usage]);
    expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'error', failure: { code: 'EMPTY_RESPONSE' } } });
  });

  it('rejects malformed completed tool arguments', async () => {
    await expect(collect([
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'update_canvas', input: '{bad' },
      usage,
    ])).rejects.toMatchObject({ code: 'INVALID_TOOL_ARGUMENTS' });
  });

  it('rejects a source that ends without finish', async () => {
    await expect(collect([{ type: 'text-delta', id: 'text-1', delta: 'partial' }])).rejects.toMatchObject({ code: 'STREAM_CLOSED' });
  });

  it('passes model default output caps into the V4 request', async () => {
    let captured: LanguageModelV4CallOptions | undefined;
    for await (const _chunk of streamProvider(model([usage], (callOptions) => { captured = callOptions; }), options, profile, 512)) {
      // Drain the one-finish stream.
    }
    expect(captured?.maxOutputTokens).toBe(512);
  });
});
