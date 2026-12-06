import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDefaultProviderConfig,
  loadProviderConfig,
  saveProviderConfig,
} from '@/lib/providers';

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const storageKey = 'vishwakarma.provider.v1';
let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal('window', { localStorage: storage });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('provider preference persistence', () => {
  it('never writes API keys to localStorage', () => {
    saveProviderConfig({
      ...getDefaultProviderConfig(),
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      modelId: 'gpt-4.1',
      apiKey: 'sk-sensitive-value',
      unlimitedSvg: {
        enabled: true,
        endpoint: 'http://127.0.0.1:8000/v1',
        apiKey: 'sk-unlimited-sensitive-value',
        imageMode: 'diagram',
      },
    });

    const raw = storage.getItem(storageKey);
    expect(raw).not.toContain('sk-sensitive-value');
    expect(raw).not.toContain('sk-unlimited-sensitive-value');
    expect(raw).not.toContain('apiKey');
    expect(JSON.parse(raw ?? '{}')).toEqual({
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      modelId: 'gpt-4.1',
      unlimitedSvg: {
        enabled: true,
        endpoint: 'http://127.0.0.1:8000/v1',
        imageMode: 'diagram',
      },
    });
  });

  it('migrates legacy stored configs and removes their API key', () => {
    storage.setItem(
      storageKey,
      JSON.stringify({
        providerId: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        modelId: 'claude-3-7-sonnet-latest',
        apiKey: 'sk-ant-sensitive-value',
      }),
    );

    const loaded = loadProviderConfig();
    expect(loaded.apiKey).toBe('');
    expect(loaded.providerId).toBe('anthropic');
    expect(storage.getItem(storageKey)).not.toContain('sk-ant-sensitive-value');
    expect(storage.getItem(storageKey)).not.toContain('apiKey');
  });

  it('rejects malformed preferences without exposing arbitrary fields', () => {
    storage.setItem(
      storageKey,
      JSON.stringify({ providerId: 'unknown', apiKey: 'do-not-load' }),
    );

    expect(loadProviderConfig()).toEqual(getDefaultProviderConfig());
    expect(storage.getItem(storageKey)).toBeNull();
  });

  it('returns defaults during server-side rendering', () => {
    vi.unstubAllGlobals();
    expect(loadProviderConfig()).toEqual(getDefaultProviderConfig());
  });
});
