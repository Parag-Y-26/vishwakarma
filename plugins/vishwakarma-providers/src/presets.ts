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
  credentialEnv: string;
}

export const V1_PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  'nvidia-nim': {
    id: 'nvidia-nim',
    label: 'NVIDIA NIM',
    protocol: 'openai-compatible',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    credentialEnv: 'NVIDIA_API_KEY',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-3.7-sonnet',
    credentialEnv: 'OPENROUTER_API_KEY',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    credentialEnv: 'OPENAI_API_KEY',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    protocol: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-7-sonnet-latest',
    credentialEnv: 'ANTHROPIC_API_KEY',
  },
  custom: {
    id: 'custom',
    label: 'Custom Endpoint',
    protocol: 'openai-compatible',
    defaultBaseUrl: '',
    defaultModel: '',
    credentialEnv: 'CUSTOM_API_KEY',
  },
};

export const PROVIDER_IDS = ProviderIdSchema.options;
