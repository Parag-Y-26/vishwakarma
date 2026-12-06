import { describe, expect, it } from 'vitest';
import { configurableProviders, modelFor, resolveProfiles, resolvedModelInfo } from './config.ts';

describe('provider configuration', () => {
  it('resolves four built-in routes and leaves custom inactive until configured', () => {
    const profiles = resolveProfiles();
    expect([...profiles.keys()]).toEqual(['nvidia-nim', 'openrouter', 'openai', 'anthropic']);
    expect(profiles.get('custom')).toBeUndefined();
    const directory = configurableProviders(profiles, 'test-settings');
    expect(directory).toHaveLength(5);
    expect(directory.find((entry) => entry.provider === 'custom')?.error).toContain('requires baseURL');
  });

  it('activates a validated custom route with model metadata', () => {
    const profiles = resolveProfiles({
      providers: {
        custom: {
          baseURL: 'http://127.0.0.1:8080/v1/',
          apiKeyEnv: 'LOCAL_API_KEY',
          models: [{ id: 'local-model', name: 'Local Model', contextWindow: 8192, defaultMaxTokens: 1024 }],
        },
      },
    });
    const profile = profiles.get('custom');
    expect(profile?.baseURL).toBe('http://127.0.0.1:8080/v1');
    expect(profile?.credentialRef).toBe('LOCAL_API_KEY');
    expect(profile?.requireApiKey).toBe(false);
    expect(modelFor(profile!, 'local-model').defaultMaxTokens).toBe(1024);
    expect(resolvedModelInfo(profile!, 'local-model')).toMatchObject({
      context: { contextWindow: 8192 },
      defaultMaxTokens: 1024,
    });
  });

  it('rejects unknown routes, invalid endpoints, and missing models', () => {
    expect(() => resolveProfiles({ providers: { unknown: {} } })).toThrow(/Unknown provider/);
    expect(() => resolveProfiles({ providers: { openai: { baseURL: 'not a url' } } })).toThrow(/invalid baseURL/);
    expect(() => resolveProfiles({ providers: { openai: { models: [] } } })).toThrow(/at least one model/);
    expect(() => resolveProfiles({ providers: { openai: { streamIdleTimeoutMs: 0 } } })).toThrow(/positive finite/);
  });
});
