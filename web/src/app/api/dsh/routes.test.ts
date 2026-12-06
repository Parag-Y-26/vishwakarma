import { beforeEach, describe, expect, it, vi } from 'vitest';

const { healthMock, configureMock } = vi.hoisted(() => ({
  healthMock: vi.fn(),
  configureMock: vi.fn(),
}));

vi.mock('../../../server/dshRuntime', () => ({
  dshRuntime: {
    health: healthMock,
    configure: configureMock,
  },
}));

import { GET as getHealth } from './health/route';
import { POST as postProvider } from './provider/route';

beforeEach(() => {
  healthMock.mockReset();
  configureMock.mockReset();
});

describe('/api/dsh/health and /api/dsh/provider routes', () => {
  it('returns runtime health status JSON', async () => {
    healthMock.mockResolvedValueOnce({ connected: true, endpoint: '/api/dsh' });
    const response = await getHealth();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ connected: true, endpoint: '/api/dsh' });
  });

  it('returns 200 on valid provider sync and 400 on rejected configuration', async () => {
    configureMock.mockResolvedValueOnce({
      synced: true,
      preferences: {
        providerId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        modelId: 'anthropic/claude-3.7-sonnet',
      },
    });

    const okResponse = await postProvider(new Request('http://localhost/api/dsh/provider', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        providerId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'sk-secret',
        modelId: 'anthropic/claude-3.7-sonnet',
      }),
    }));
    expect(okResponse.status).toBe(200);
    await expect(okResponse.json()).resolves.toMatchObject({ synced: true });

    configureMock.mockRejectedValueOnce(new Error('Remote provider endpoints must use HTTPS'));
    const badResponse = await postProvider(new Request('http://localhost/api/dsh/provider', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        providerId: 'custom',
        baseUrl: 'http://example.com/v1',
        modelId: 'm',
      }),
    }));
    expect(badResponse.status).toBe(400);
    await expect(badResponse.json()).resolves.toEqual({
      synced: false,
      error: 'Remote provider endpoints must use HTTPS',
    });
  });
});
