import type { LanguageModelV4, LanguageModelV4FinishReason, LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { brandString } from '@deepseek-ai/dsh-brand';
import { EMPTY_RESPONSE_CODE, LlmError } from '@deepseek-ai/dsh-llm';
import type { ContentBlock, FinishReason, StreamChunk, ToolCallId } from '@deepseek-ai/dsh-llm';
import { idleWatchdog } from '@deepseek-ai/dsh-timeout';
import type { ResolvedProviderProfile } from './config.ts';
import { asLlmError, failureFromError, STREAM_IDLE_TIMEOUT_CODE } from './errors.ts';
import { createV4CallOptions } from './factory.ts';
import { mapUsage } from './usage.ts';

interface BlockState {
  index: number;
  type: 'text' | 'reasoning' | 'tool-call';
  text: string;
  toolName?: string;
}

function invalidToolArguments(raw: string): LlmError | undefined {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return new LlmError('Completed tool-call arguments must be a JSON object', 'INVALID_TOOL_ARGUMENTS');
    }
    return undefined;
  } catch (error) {
    return new LlmError('Completed tool-call arguments are not valid JSON', 'INVALID_TOOL_ARGUMENTS', { cause: error });
  }
}

function mapFinishReason(
  reason: LanguageModelV4FinishReason,
  hasContent: boolean,
  streamError: unknown,
  signal: AbortSignal,
): FinishReason {
  if (signal.aborted) return { kind: 'aborted', failure: failureFromError(streamError, signal) };
  switch (reason.unified) {
    case 'stop':
    case 'other':
      return hasContent
        ? { kind: 'stop' }
        : { kind: 'error', failure: { message: 'Provider returned an empty response', code: EMPTY_RESPONSE_CODE } };
    case 'length':
      return { kind: 'max-tokens' };
    case 'tool-calls':
      return { kind: 'tool-calls' };
    case 'content-filter':
      return { kind: 'error', failure: { message: 'Provider refused the requested content', code: 'CONTENT_REFUSED' } };
    case 'interrupted':
      return { kind: 'error', failure: { message: 'Provider stream ended without a completion signal', code: 'STREAM_CLOSED' } };
    case 'error':
      return { kind: 'error', failure: failureFromError(streamError ?? new Error('Provider reported an error'), signal) };
  }
}

/** Translate one direct V4 stream into DSH chunks with idle cancellation. */
export async function* streamProvider(
  model: LanguageModelV4,
  options: Parameters<typeof createV4CallOptions>[0],
  profile: ResolvedProviderProfile,
  defaultMaxTokens?: number,
): AsyncGenerator<StreamChunk> {
  const consumer = new AbortController();
  const upstream = options.signal
    ? AbortSignal.any([options.signal, consumer.signal])
    : consumer.signal;
  const watchdog = idleWatchdog(upstream, profile.streamIdleTimeoutMs, STREAM_IDLE_TIMEOUT_CODE);
  const blocks = new Map<string, BlockState>();
  let nextIndex = 0;
  let streamError: unknown;
  let invalidArguments: LlmError | undefined;
  let finished = false;
  let reader: ReadableStreamDefaultReader<LanguageModelV4StreamPart> | undefined;

  const ensureBlock = (id: string, type: BlockState['type'], toolName?: string): { state: BlockState; start?: StreamChunk } => {
    const key = `${type}:${id}`;
    const existing = blocks.get(key);
    if (existing) return { state: existing };
    const state: BlockState = { index: nextIndex, type, text: '', toolName };
    nextIndex += 1;
    blocks.set(key, state);
    return { state, start: { type: 'block-start', index: state.index, blockType: type } };
  };

  try {
    const result = await model.doStream(createV4CallOptions(options, watchdog.signal, defaultMaxTokens));
    const activeReader = result.stream.getReader();
    reader = activeReader;
    const iterator: AsyncIterator<LanguageModelV4StreamPart> = {
      next: async () => {
        const result = await activeReader.read();
        return result.done
          ? { done: true, value: undefined }
          : { done: false, value: result.value };
      },
    };
    for (;;) {
      const next = await watchdog.next(iterator);
      if (next.done) break;
      const part = next.value;
      switch (part.type) {
        case 'text-start':
        case 'reasoning-start':
        case 'tool-input-start': {
          const type = part.type === 'text-start' ? 'text' : part.type === 'reasoning-start' ? 'reasoning' : 'tool-call';
          const { start } = ensureBlock(part.id, type, part.type === 'tool-input-start' ? part.toolName : undefined);
          if (start) yield start;
          break;
        }
        case 'text-delta':
        case 'reasoning-delta': {
          const type = part.type === 'text-delta' ? 'text' : 'reasoning';
          const { state, start } = ensureBlock(part.id, type);
          if (start) yield start;
          state.text += part.delta;
          yield type === 'text'
            ? { type: 'text-delta', index: state.index, text: part.delta }
            : { type: 'reasoning-delta', index: state.index, text: part.delta };
          break;
        }
        case 'text-end':
        case 'reasoning-end': {
          const type = part.type === 'text-end' ? 'text' : 'reasoning';
          const { state, start } = ensureBlock(part.id, type);
          if (start) yield start;
          const block: ContentBlock = { type, text: state.text };
          yield { type: 'block-end', index: state.index, block };
          break;
        }
        case 'tool-input-delta': {
          const { state, start } = ensureBlock(part.id, 'tool-call');
          if (start) yield start;
          yield {
            type: 'tool-call-delta',
            index: state.index,
            id: brandString<ToolCallId>(part.id),
            ...state.toolName ? { name: state.toolName } : {},
            argumentsDelta: part.delta,
          };
          break;
        }
        case 'tool-call': {
          const { state, start } = ensureBlock(part.toolCallId, 'tool-call', part.toolName);
          if (start) yield start;
          state.toolName = part.toolName;
          invalidArguments ??= invalidToolArguments(part.input);
          yield {
            type: 'block-end',
            index: state.index,
            block: {
              type: 'tool-call',
              id: brandString<ToolCallId>(part.toolCallId),
              name: part.toolName,
              arguments: part.input,
            },
          };
          break;
        }
        case 'error':
          streamError ??= part.error;
          break;
        case 'finish': {
          if (invalidArguments && part.finishReason.unified !== 'length') throw invalidArguments;
          yield { type: 'usage', usage: mapUsage(part.usage) };
          yield {
            type: 'finish',
            reason: mapFinishReason(part.finishReason, blocks.size > 0, streamError, watchdog.signal),
          };
          finished = true;
          return;
        }
        case 'stream-start':
        case 'response-metadata':
        case 'ping':
        case 'raw':
        case 'tool-input-end':
          break;
        default:
          throw new LlmError(`Unsupported provider stream content ${part.type}`, 'UNSUPPORTED_CONTENT');
      }
    }
    if (!finished) throw new LlmError('Provider stream ended without a finish part', 'STREAM_CLOSED');
  } catch (error) {
    throw asLlmError(error, watchdog.signal);
  } finally {
    consumer.abort(new Error('Provider stream consumer closed'));
    watchdog[Symbol.dispose]();
    if (reader) {
      try {
        await reader.cancel('Provider stream closed');
      } catch {
        // The provider may already have closed its stream after finish or failure.
      }
      reader.releaseLock();
    }
  }
}
