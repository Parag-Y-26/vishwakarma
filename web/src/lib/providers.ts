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

const StoredProviderPreferencesSchema = z.object({
  providerId: ProviderIdSchema.optional(),
  baseUrl: z.string().url().optional(),
  modelId: z.string().min(1).optional(),
  unlimitedSvg: z.object({
    enabled: z.boolean().optional(),
    endpoint: z.string().min(1).optional(),
    imageMode: z.enum(['diagram', 'photo']).optional(),
  }).optional(),
});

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

  const fallback = getDefaultProviderConfig();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;

    const parsed = StoredProviderPreferencesSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      window.localStorage.removeItem(STORAGE_KEY);
      return fallback;
    }

    const preferences = parsed.data;
    const config: ProviderConfig = {
      ...fallback,
      ...preferences,
      apiKey: '',
      unlimitedSvg: {
        ...fallback.unlimitedSvg,
        ...(preferences.unlimitedSvg ?? {}),
        apiKey: '',
      },
    };
    if (raw.includes('"apiKey"')) {
      saveProviderConfig(config);
    }
    return config;
  } catch {
    return fallback;
  }
}

/** Persists display preferences only; API keys stay in memory or dsh credentials. */
export function saveProviderConfig(config: ProviderConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const preferences = StoredProviderPreferencesSchema.parse({
      providerId: config.providerId,
      baseUrl: config.baseUrl,
      modelId: config.modelId,
      unlimitedSvg: {
        enabled: config.unlimitedSvg.enabled,
        endpoint: config.unlimitedSvg.endpoint,
        imageMode: config.unlimitedSvg.imageMode,
      },
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Invalid or unwritable browser storage must not interrupt provider editing.
  }
}
