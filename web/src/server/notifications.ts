import type { HarnessNotification } from '@deepseek-ai/dsh-sdk-client';
import type { DshEvent } from '../lib/dshEvents';

function textContent(content: readonly { type: string }[]): string {
  return content.flatMap((block) => block.type === 'text' && 'text' in block && typeof block.text === 'string'
    ? [block.text]
    : []).join('');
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

const ERROR_EVENT_TYPES = new Set([
  'error',
  'turn/error',
  'llm/error',
  'agent/error',
  'assistant/error',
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

  if (event.type === 'tool/call' && 'callId' in data && 'name' in data) {
    const callId = String(data.callId);
    const toolName = String(data.name);
    toolNames.set(callId, toolName);
    return [{ type: 'tool_start', toolName, callId, timestamp }];
  }
  if (event.type === 'tool/result' && 'message' in data) {
    const message = data.message;
    if (typeof message !== 'object' || message === null || !('toolCallId' in message)) return [];
    const callId = String(message.toolCallId);
    const isError = 'isError' in message && message.isError === true;
    const error = isError && 'content' in message && Array.isArray(message.content)
      ? textContent(message.content)
      : undefined;
    return [{
      type: 'tool_end',
      toolName: toolNames.get(callId) ?? 'unknown',
      callId,
      ok: !isError,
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
    const text = textContent(message.content);
    if (text.trim().length === 0) return [];
    return [{ type: 'assistant_message', text, timestamp }];
  }
  return [];
}
