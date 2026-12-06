import type { RequestMessage } from '@deepseek-ai/dsh-llm';

const SUPERSEDED_RESULT_TEXT = 'Superseded canvas patch; use the current Scene Graph summary.';

function isCanvasCall(block: RequestMessage['content'][number]): boolean {
  return block.type === 'tool-call' && block.name === 'update_canvas';
}

function isAlreadyCompactedToolResult(message: Extract<RequestMessage, { role: 'tool' }>): boolean {
  return message.content.length === 1
    && message.content[0]?.type === 'text'
    && message.content[0].text === SUPERSEDED_RESULT_TEXT;
}

/** Replace superseded raw canvas patch JSON while preserving the latest tool exchange. */
export function compactRawCanvasPatches<T extends RequestMessage>(messages: readonly T[]): T[] {
  let latestCanvasAssistant = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === 'assistant' && message.content.some(isCanvasCall)) {
      latestCanvasAssistant = index;
      break;
    }
  }
  if (latestCanvasAssistant < 0) return [...messages];

  const supersededCallIds = new Set<string>();
  for (let index = 0; index < latestCanvasAssistant; index += 1) {
    const message = messages[index];
    if (message?.role !== 'assistant') continue;
    for (const block of message.content) {
      if (isCanvasCall(block) && block.type === 'tool-call') supersededCallIds.add(block.id);
    }
  }
  if (supersededCallIds.size === 0) return [...messages];

  return messages.map((message, index) => {
    if (message.role === 'assistant' && index < latestCanvasAssistant) {
      let changed = false;
      const content = message.content.map((block) => {
        if (!isCanvasCall(block) || block.type !== 'tool-call' || block.arguments === '{}') return block;
        changed = true;
        return { ...block, arguments: '{}' };
      });
      return changed ? { ...message, content } : message;
    }
    if (message.role === 'tool' && supersededCallIds.has(message.toolCallId)) {
      if (isAlreadyCompactedToolResult(message)) return message;
      return {
        ...message,
        content: [{ type: 'text' as const, text: SUPERSEDED_RESULT_TEXT }],
      };
    }
    return message;
  });
}
