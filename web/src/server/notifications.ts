import type { HarnessNotification } from '@deepseek-ai/dsh-sdk-client';
import type { DshEvent } from '../lib/dshEvents';

function textContent(content: readonly { type: string }[]): string {
  return content.flatMap((block) => block.type === 'text' && 'text' in block && typeof block.text === 'string'
    ? [block.text]
    : []).join('');
}

function reasoningContent(content: readonly { type: string }[]): string {
  return content.flatMap((block) => block.type === 'reasoning' && 'text' in block && typeof block.text === 'string'
    ? [block.text]
    : []).join('');
}

function compactPreview(value: unknown, maxChars = 400): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed.slice(0, maxChars) : undefined;
  }
  try {
    const serialized = JSON.stringify(value);
    if (!serialized || serialized === '{}') return undefined;
    return serialized.slice(0, maxChars);
  } catch {
    return undefined;
  }
}

function readMessageField(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  if (typeof value === 'object' && value !== null && 'message' in value) {
    const nested = (value as { message?: unknown }).message;
    if (typeof nested === 'string' && nested.trim().length > 0) return nested.trim();
  }
  return undefined;
}

function extractErrorMessage(data: Record<string, unknown>): string | undefined {
  return (
    readMessageField(data.error) ??
    readMessageField(data.failure) ??
    readMessageField(data.diagnostic) ??
    readMessageField(data.reason) ??
    readMessageField(data.message)
  );
}

function extractUsageEvent(data: Record<string, unknown>, timestamp?: number): DshEvent | null {
  const candidate =
    typeof data.usage === 'object' && data.usage !== null
      ? (data.usage as Record<string, unknown>)
      : data;
  const inputTokens = typeof candidate.inputTokens === 'number'
    ? candidate.inputTokens
    : typeof candidate.prompt_tokens === 'number'
      ? candidate.prompt_tokens
      : undefined;
  const outputTokens = typeof candidate.outputTokens === 'number'
    ? candidate.outputTokens
    : typeof candidate.completion_tokens === 'number'
      ? candidate.completion_tokens
      : undefined;
  if (inputTokens === undefined || outputTokens === undefined) return null;
  const reasoningTokens = typeof candidate.reasoningTokens === 'number'
    ? candidate.reasoningTokens
    : undefined;
  const totalTokens = typeof candidate.totalTokens === 'number'
    ? candidate.totalTokens
    : typeof candidate.total_tokens === 'number'
      ? candidate.total_tokens
      : inputTokens + outputTokens;
  return {
    type: 'usage',
    inputTokens: Math.max(0, inputTokens),
    outputTokens: Math.max(0, outputTokens),
    ...(reasoningTokens !== undefined ? { reasoningTokens: Math.max(0, reasoningTokens) } : {}),
    totalTokens: Math.max(0, totalTokens),
    timestamp,
  };
}

const ERROR_EVENT_TYPES = new Set([
  'error',
  'turn/error',
  'llm/error',
  'agent/error',
  'assistant/error',
]);

const TEXT_DELTA_EVENT_TYPES = new Set([
  'text/delta',
  'assistant/delta',
  'assistant/text-delta',
  'stream/text-delta',
]);

const REASONING_DELTA_EVENT_TYPES = new Set([
  'reasoning/delta',
  'assistant/reasoning-delta',
  'thinking/delta',
  'stream/reasoning-delta',
]);

const USAGE_EVENT_TYPES = new Set([
  'usage',
  'llm/usage',
  'turn/usage',
]);

/** Project SDK notifications into the small browser-safe canvas/chat event protocol. */
export function projectNotification(
  notification: HarnessNotification,
  toolNames: Map<string, string>,
): DshEvent[] {
  const { method, params } = notification;
  if (method === 'subagent.started') {
    const childSessionId = params.childSessionId;
    const parentSessionId = params.parentSessionId;
    if (typeof childSessionId !== 'string' || typeof parentSessionId !== 'string') return [];
    return [{
      type: 'subagent_spawn',
      agentId: childSessionId,
      role: 'subagent',
      targetId: parentSessionId,
    }];
  }
  if (method === 'subagent.finished') {
    const agentId = params.agentId;
    const stopReason = params.stopReason;
    if (typeof agentId !== 'string') return [];
    return [{
      type: 'subagent_done',
      agentId,
      summary: typeof stopReason === 'string' ? stopReason : undefined,
    }];
  }
  if (method !== 'session.event') return [];

  const sessionId = params.sessionId;
  const event = params.event;
  if (typeof sessionId !== 'string' || typeof event !== 'object' || event === null) return [];
  if (!('type' in event) || typeof event.type !== 'string' || !('data' in event)) return [];
  const data = event.data;
  if (typeof data !== 'object' || data === null) return [];
  const record = data as Record<string, unknown>;
  const timestamp = 'time' in event && typeof event.time === 'number' ? event.time : undefined;

  if (ERROR_EVENT_TYPES.has(event.type)) {
    return [{
      type: 'run_error',
      error: (extractErrorMessage(record) ?? 'Provider turn failed.').slice(0, 500),
    }];
  }
  if (
    event.type === 'turn/end' &&
    (record.stopReason === 'error' ||
      record.finishReason === 'error' ||
      record.error !== undefined ||
      record.failure !== undefined)
  ) {
    return [{
      type: 'run_error',
      error: (extractErrorMessage(record) ?? 'Provider turn ended with an error.').slice(0, 500),
    }];
  }

  if (TEXT_DELTA_EVENT_TYPES.has(event.type)) {
    const delta = typeof record.delta === 'string'
      ? record.delta
      : typeof record.text === 'string'
        ? record.text
        : '';
    return delta.length > 0 ? [{ type: 'assistant_delta', delta, timestamp }] : [];
  }

  if (REASONING_DELTA_EVENT_TYPES.has(event.type)) {
    const delta = typeof record.delta === 'string'
      ? record.delta
      : typeof record.text === 'string'
        ? record.text
        : '';
    return delta.length > 0 ? [{ type: 'reasoning_delta', delta, timestamp }] : [];
  }

  if (USAGE_EVENT_TYPES.has(event.type) || event.type === 'turn/end') {
    const usageEvent = extractUsageEvent(record, timestamp);
    if (usageEvent) return [usageEvent];
  }

  if (event.type === 'tool/call' && 'callId' in data && 'name' in data) {
    const callId = String(data.callId);
    const toolName = String(data.name);
    toolNames.set(callId, toolName);
    const input = compactPreview(record.arguments ?? record.input);
    return [{
      type: 'tool_start',
      toolName,
      callId,
      ...(input ? { input } : {}),
      timestamp,
    }];
  }
  if (event.type === 'tool/result' && 'message' in data) {
    const message = data.message;
    if (typeof message !== 'object' || message === null || !('toolCallId' in message)) return [];
    const callId = String(message.toolCallId);
    const isError = 'isError' in message && message.isError === true;
    const rawText = 'content' in message && Array.isArray(message.content)
      ? textContent(message.content)
      : '';
    const error = isError && rawText ? rawText : undefined;
    const output = !isError ? compactPreview(rawText) : undefined;
    return [{
      type: 'tool_end',
      toolName: toolNames.get(callId) ?? 'unknown',
      callId,
      ok: !isError,
      ...(output ? { output } : {}),
      ...(error ? { error } : {}),
      timestamp,
    }];
  }
  if (
    (event.type === 'plugin:vishwakarma-canvas/updated' || event.type === 'canvas/updated') &&
    'patch' in data
  ) {
    const seq = 'seq' in event && typeof event.seq === 'number' ? event.seq : undefined;
    return [{
      type: 'deliverable_patch',
      patch: data.patch,
      deliverableId: `canvas:${sessionId}:${String(seq)}`,
      timestamp,
    }];
  }
  if (event.type === 'assistant/message' && 'message' in data) {
    const message = data.message;
    if (typeof message !== 'object' || message === null || !('content' in message) || !Array.isArray(message.content)) return [];
    const projected: DshEvent[] = [];
    const reasoning = reasoningContent(message.content);
    if (reasoning.trim().length > 0) {
      projected.push({ type: 'reasoning_message', text: reasoning, timestamp });
    }
    const text = textContent(message.content);
    if (text.trim().length > 0) {
      projected.push({ type: 'assistant_message', text, timestamp });
    }
    return projected;
  }
  return [];
}
