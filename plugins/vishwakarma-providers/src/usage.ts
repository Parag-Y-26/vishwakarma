import type { LanguageModelV4Usage } from '@ai-sdk/provider';
import type { TokenUsage } from '@deepseek-ai/dsh-llm';

/** Map V4 usage to DSH's disjoint input/output/cache counters. */
export function mapUsage(usage: LanguageModelV4Usage): TokenUsage {
  const inputTokens = usage.inputTokens.noCache ?? usage.inputTokens.total ?? 0;
  const outputTokens = usage.outputTokens.total
    ?? (usage.outputTokens.text ?? 0) + (usage.outputTokens.reasoning ?? 0);
  return {
    inputTokens,
    outputTokens,
    ...usage.inputTokens.total !== undefined && usage.outputTokens.total !== undefined
      ? { totalTokens: usage.inputTokens.total + usage.outputTokens.total }
      : {},
    ...usage.inputTokens.cacheRead !== undefined ? { cacheReadTokens: usage.inputTokens.cacheRead } : {},
    ...usage.inputTokens.cacheWrite !== undefined ? { cacheWriteTokens: usage.inputTokens.cacheWrite } : {},
    ...usage.outputTokens.reasoning !== undefined ? { reasoningTokens: usage.outputTokens.reasoning } : {},
  };
}
