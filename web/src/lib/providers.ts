export type ProviderId = 'nvidia-nim' | 'openrouter' | 'openai' | 'anthropic' | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  defaultBaseUrl: string;
  defaultModel: string;
  keyPlaceholder: string;
}

export interface UnlimitedSvgSettings {
  enabled: boolean;
  endpoint: string;
  apiKey: string;
  imageMode: 'diagram' | 'photo';
}

export interface ProviderConfig {
  providerId: ProviderId;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  unlimitedSvg: UnlimitedSvgSettings;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'nvidia-nim',
    label: 'NVIDIA NIM',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    keyPlaceholder: 'nvapi-...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-3.7-sonnet',
    keyPlaceholder: 'sk-or-v1-...',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-7-sonnet-latest',
    keyPlaceholder: 'sk-ant-...',
  },
  {
    id: 'custom',
    label: 'Custom Endpoint',
    defaultBaseUrl: 'https://your-endpoint.example.com/v1',
    defaultModel: 'your-model-id',
    keyPlaceholder: 'Bearer token / API key',
  },
];

const STORAGE_KEY = 'vishwakarma.provider.v1';

export function getDefaultProviderConfig(): ProviderConfig {
  const preset = PROVIDER_PRESETS[1]; // OpenRouter default
  return {
    providerId: preset.id,
    baseUrl: preset.defaultBaseUrl,
    apiKey: '',
    modelId: preset.defaultModel,
    unlimitedSvg: {
      enabled: true,
      endpoint: 'http://127.0.0.1:8000/v1',
      apiKey: '',
      imageMode: 'diagram',
    },
  };
}

export function loadProviderConfig(): ProviderConfig {
  if (typeof window === 'undefined') return getDefaultProviderConfig();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultProviderConfig();
    const parsed = JSON.parse(raw);
    const defaults = getDefaultProviderConfig();
    return {
      ...defaults,
      ...parsed,
      unlimitedSvg: {
        ...defaults.unlimitedSvg,
        ...(parsed.unlimitedSvg ?? {}),
      },
    };
  } catch {
    return getDefaultProviderConfig();
  }
}

export function saveProviderConfig(config: ProviderConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}
