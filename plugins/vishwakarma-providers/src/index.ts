import { z } from 'zod';

export const ProviderIdSchema = z.enum([
  'nvidia-nim',
  'openrouter',
  'openai',
  'anthropic',
  'custom',
]);

export type ProviderId = z.infer<typeof ProviderIdSchema>;

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  protocol: 'openai-compatible' | 'openai' | 'anthropic';
  defaultBaseUrl: string;
  defaultModel: string;
}

export const V1_PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  'nvidia-nim': {
    id: 'nvidia-nim',
    label: 'NVIDIA NIM',
    protocol: 'openai-compatible',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-3.7-sonnet',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    protocol: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-7-sonnet-latest',
  },
  custom: {
    id: 'custom',
    label: 'Custom Endpoint',
    protocol: 'openai-compatible',
    defaultBaseUrl: '',
    defaultModel: '',
  },
};

export interface ProviderConfig {
  providerId: ProviderId;
  baseUrl: string;
  apiKey: string;
  modelId: string;
}

export const name = 'vishwakarma-providers';

export function apply(ctx: { effect?: (fn: () => () => void) => void }) {
  // Phase 2: mount unified Vercel AI SDK adapters onto dsh ctx.llm & ctx.credentials
  ctx.effect?.(() => {
    return () => {
      // Reversible teardown
    };
  });
}
