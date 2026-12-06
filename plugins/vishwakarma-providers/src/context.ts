import type {
  LanguageModelV4FunctionTool,
  LanguageModelV4Prompt,
  LanguageModelV4TextPart,
  LanguageModelV4ToolResultPart,
} from '@ai-sdk/provider';
import { LlmError } from '@deepseek-ai/dsh-llm';
import { extractTextContent } from '@deepseek-ai/dsh-llm/message';
import type { ContentBlock, GenerateOptions, RequestMessage, ToolCallId } from '@deepseek-ai/dsh-llm';

function parseToolArguments(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new LlmError('Tool-call arguments must be a JSON object', 'INVALID_TOOL_ARGUMENTS');
    }
    return parsed;
  } catch (error) {
    if (error instanceof LlmError) throw error;
    throw new LlmError('Tool-call arguments are not valid JSON', 'INVALID_TOOL_ARGUMENTS', { cause: error });
  }
}

function textParts(content: readonly ContentBlock[]): LanguageModelV4TextPart[] {
  return content.flatMap((block) => {
    if (block.type === 'text') return block.text.length > 0 ? [{ type: 'text' as const, text: block.text }] : [];
    if (block.type === 'image' || block.type === 'file') {
      throw new LlmError('This provider generation accepts text-only content', 'UNSUPPORTED_CONTENT');
    }
    return [];
  });
}

function appendAssistant(message: Extract<RequestMessage, { role: 'assistant' }>, prompt: LanguageModelV4Prompt, toolNames: Map<ToolCallId, string>): void {
  const content: Extract<LanguageModelV4Prompt[number], { role: 'assistant' }>['content'] = [];
  for (const block of message.content) {
    switch (block.type) {
      case 'text':
        if (block.text.length > 0) content.push({ type: 'text', text: block.text });
        break;
      case 'reasoning':
        if (block.text.length > 0) content.push({ type: 'reasoning', text: block.text });
        break;
      case 'tool-call': {
        const input = parseToolArguments(block.arguments);
        toolNames.set(block.id, block.name);
        content.push({ type: 'tool-call', toolCallId: block.id, toolName: block.name, input });
        break;
      }
      case 'image':
      case 'file':
        throw new LlmError('Assistant file/image history is unsupported by this provider generation', 'UNSUPPORTED_CONTENT');
      default:
        throw new LlmError(`Unsupported assistant content ${block.type}`, 'UNSUPPORTED_CONTENT');
    }
  }
  prompt.push({ role: 'assistant', content });
}

function appendToolResult(
  message: Extract<RequestMessage, { role: 'tool' }>,
  prompt: LanguageModelV4Prompt,
  toolNames: ReadonlyMap<ToolCallId, string>,
): void {
  const text = extractTextContent(message.content, { separator: '\n' }) || '(no output)';
  const output: LanguageModelV4ToolResultPart['output'] = message.isError
    ? { type: 'error-text', value: text }
    : { type: 'text', value: text };
  prompt.push({
    role: 'tool',
    content: [{
      type: 'tool-result',
      toolCallId: message.toolCallId,
      toolName: toolNames.get(message.toolCallId) ?? 'unknown',
      output,
    }],
  });
}

function appendUserLike(message: RequestMessage, prompt: LanguageModelV4Prompt): void {
  const content = textParts(message.content);
  if (content.length > 0) prompt.push({ role: 'user', content });
}

/** Convert DSH request history to a provider-neutral LanguageModelV4 prompt. */
export function toV4Prompt(options: GenerateOptions): LanguageModelV4Prompt {
  const prompt: LanguageModelV4Prompt = [];
  const system: string[] = [];
  let leading = 0;
  if (options.system) system.push(options.system);
  for (const message of options.messages) {
    if (message.role !== 'system') break;
    const text = extractTextContent(message.content, { separator: '\n\n', trim: true });
    if (text) system.push(text);
    leading += 1;
  }
  if (system.length > 0) prompt.push({ role: 'system', content: system.join('\n\n') });

  const toolNames = new Map<ToolCallId, string>();
  for (const message of options.messages.slice(leading)) {
    switch (message.role) {
      case 'system': {
        const text = extractTextContent(message.content, { separator: '\n\n', trim: true });
        if (text) prompt.push({ role: 'user', content: [{ type: 'text', text: `<system-reminder>\n${text}\n</system-reminder>` }] });
        break;
      }
      case 'developer': {
        if (message.content.some((block) => block.type === 'tool-addition' || block.type === 'tool-removal')) {
          throw new LlmError('Unprojected tool updates are unsupported by this provider generation', 'UNSUPPORTED_CONTENT');
        }
        const text = extractTextContent(message.content, { separator: '\n\n', trim: true });
        if (text) prompt.push({ role: 'user', content: [{ type: 'text', text: `<system-reminder>\n${text}\n</system-reminder>` }] });
        break;
      }
      case 'assistant':
        appendAssistant(message, prompt, toolNames);
        break;
      case 'tool':
        appendToolResult(message, prompt, toolNames);
        break;
      case 'user':
        appendUserLike(message, prompt);
        break;
    }
  }
  return prompt;
}

/** Project active DSH tools to declaration-only V4 function tools. */
export function toV4Tools(options: GenerateOptions): LanguageModelV4FunctionTool[] | undefined {
  const tools = options.tools?.filter((tool) => !tool.deferLoading).map((tool) => ({
    type: 'function' as const,
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters as LanguageModelV4FunctionTool['inputSchema'],
  }));
  return tools && tools.length > 0 ? tools : undefined;
}
