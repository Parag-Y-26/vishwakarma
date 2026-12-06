import { describe, expect, it } from 'vitest';
import type { Context } from '@deepseek-ai/cordis';
import { resolveProfiles } from './config.ts';
import { resolveApiKey } from './factory.ts';

function contextWith(value?: string): Context {
  return {
    get: () => ({
      resolve: () => Promise.resolve(value === undefined ? undefined : { value, source: 'test' }),
    }),
  } as unknown as Context;
}

describe('per-request credential resolution', () => {
  it('normalizes a stored key for one operation', async () => {
    const profile = resolveProfiles().get('openrouter')!;
    await expect(resolveApiKey(contextWith('  sk-test-value  '), profile)).resolves.toBe('sk-test-value');
  });

  it('fails a required missing credential and permits an anonymous custom endpoint', async () => {
    const profiles = resolveProfiles();
    await expect(resolveApiKey(contextWith(), profiles.get('openrouter')!)).rejects.toMatchObject({ code: 'MISSING_CREDENTIAL' });

    const customProfiles = resolveProfiles({
      providers: { custom: { baseURL: 'http://127.0.0.1:8080/v1', models: [{ id: 'local' }] } },
    });
    await expect(resolveApiKey(contextWith(), customProfiles.get('custom')!)).resolves.toBeUndefined();
  });

  it('rejects a malformed stored key without returning it', async () => {
    const profile = resolveProfiles().get('openai')!;
    const attempt = resolveApiKey(contextWith('bad\nkey'), profile);
    await expect(attempt).rejects.toMatchObject({ code: 'INVALID_CREDENTIAL' });
    await expect(attempt).rejects.not.toThrow('bad\nkey');
  });
});
