import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  healthMock,
  configureMock,
  getProviderStatusMock,
  forkSessionMock,
  listSessionsMock,
  listModelsMock,
  MockDshSessionNotFoundError,
} = vi.hoisted(() => {
  class MockNotFoundError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'DshSessionNotFoundError';
    }
  }
  return {
    healthMock: vi.fn(),
    configureMock: vi.fn(),
    getProviderStatusMock: vi.fn(),
    forkSessionMock: vi.fn(),
    listSessionsMock: vi.fn(),
    listModelsMock: vi.fn(),
    MockDshSessionNotFoundError: MockNotFoundError,
  };
});

vi.mock('../../../server/dshRuntime', () => ({
  DshSessionNotFoundError: MockDshSessionNotFoundError,
  dshRuntime: {
    health: healthMock,
    configure: configureMock,
    getProviderStatus: getProviderStatusMock,
    forkSession: forkSessionMock,
    listSessions: listSessionsMock,
    listModels: listModelsMock,
  },
}));

import { GET as getHealth } from './health/route';
import { POST as postModels } from './models/route';
import { GET as getProvider, POST as postProvider } from './provider/route';
import { POST as postSessionFork } from './session/fork/route';
import { GET as getSessions } from './sessions/route';
import { ModelDiscoveryUpstreamError } from '../../../server/providerModels';

beforeEach(() => {
  healthMock.mockReset();
  configureMock.mockReset();
  getProviderStatusMock.mockReset();
  forkSessionMock.mockReset();
  listSessionsMock.mockReset();
  listModelsMock.mockReset();
});

describe('/api/dsh/health and /api/dsh/provider routes', () => {
  it('returns runtime health status JSON', async () => {
    healthMock.mockResolvedValueOnce({ connected: true, endpoint: '/api/dsh', providerId: 'nvidia-nim', hasApiKey: true });
    const response = await getHealth();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      connected: true,
      endpoint: '/api/dsh',
      providerId: 'nvidia-nim',
      hasApiKey: true,
    });
  });

  it('returns saved provider status booleans via GET /api/dsh/provider without exposing keys', async () => {
    getProviderStatusMock.mockResolvedValueOnce({
      preferences: {
        providerId: 'nvidia-nim',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        modelId: 'meta/llama-3.3-70b-instruct',
      },
      configuredProviders: {
        'nvidia-nim': true,
        openrouter: false,
        openai: false,
        anthropic: false,
        custom: false,
      },
      hasActiveApiKey: true,
    });

    const response = await getProvider();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      hasActiveApiKey: true,
      configuredProviders: { 'nvidia-nim': true },
    });
    expect(JSON.stringify(body)).not.toContain('nvapi-');
  });

  it('returns 200 on valid provider sync and 400 on rejected configuration', async () => {
    configureMock.mockResolvedValueOnce({
      synced: true,
      preferences: {
        providerId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        modelId: 'anthropic/claude-3.7-sonnet',
      },
      configuredProviders: { openrouter: true },
      hasActiveApiKey: true,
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
    await expect(okResponse.json()).resolves.toMatchObject({ synced: true, hasActiveApiKey: true });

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

  it('forks a session via POST /api/dsh/session/fork with 200, 404, and 400 status codes', async () => {
    const branch = {
      id: 'session-forked123',
      label: 'Fork @ Turn 1',
      parentSessionId: 'session-root',
      forkedAtTurn: 1,
      createdAt: 1700000000000,
    };
    forkSessionMock.mockResolvedValueOnce({ ok: true, branch });

    const okResponse = await postSessionFork(
      new Request('http://localhost/api/dsh/session/fork', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'session-root',
          turnIndex: 1,
          label: 'Fork @ Turn 1',
        }),
      }),
    );
    expect(okResponse.status).toBe(200);
    await expect(okResponse.json()).resolves.toEqual({ ok: true, branch });

    forkSessionMock.mockRejectedValueOnce(
      new MockDshSessionNotFoundError('Session "missing" is not persisted in dsh storage'),
    );
    const notFoundResponse = await postSessionFork(
      new Request('http://localhost/api/dsh/session/fork', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'missing', turnIndex: 1 }),
      }),
    );
    expect(notFoundResponse.status).toBe(404);
    await expect(notFoundResponse.json()).resolves.toMatchObject({ ok: false });

    forkSessionMock.mockRejectedValueOnce(new Error('Invalid fork payload'));
    const badResponse = await postSessionFork(
      new Request('http://localhost/api/dsh/session/fork', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: '', turnIndex: -1 }),
      }),
    );
    expect(badResponse.status).toBe(400);
    await expect(badResponse.json()).resolves.toEqual({
      ok: false,
      error: 'Invalid fork payload',
    });
  });

  it('lists persisted sessions via GET /api/dsh/sessions and handles failures cleanly', async () => {
    listSessionsMock.mockResolvedValueOnce([
      { id: 'session-newest', updatedAt: 1700000002000 },
      { id: 'session-older', updatedAt: 1700000001000 },
    ]);

    const okResponse = await getSessions();
    expect(okResponse.status).toBe(200);
    await expect(okResponse.json()).resolves.toEqual({
      sessions: [
        { id: 'session-newest', updatedAt: 1700000002000 },
        { id: 'session-older', updatedAt: 1700000001000 },
      ],
    });

    listSessionsMock.mockRejectedValueOnce(new Error('Storage unavailable'));
    const errResponse = await getSessions();
    expect(errResponse.status).toBe(500);
    await expect(errResponse.json()).resolves.toEqual({
      sessions: [],
      error: 'Storage unavailable',
    });
  });

  it('fetches provider models via POST /api/dsh/models with 200, 400, and 502 status codes', async () => {
    listModelsMock.mockResolvedValueOnce([
      { id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B' },
    ]);

    const okResponse = await postModels(new Request('http://localhost/api/dsh/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        providerId: 'nvidia-nim',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
      }),
    }));
    expect(okResponse.status).toBe(200);
    await expect(okResponse.json()).resolves.toEqual({
      ok: true,
      models: [{ id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B' }],
    });

    listModelsMock.mockRejectedValueOnce(new ModelDiscoveryUpstreamError('Enter or save an API key'));
    const upstreamErr = await postModels(new Request('http://localhost/api/dsh/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ providerId: 'openai', baseUrl: 'https://api.openai.com/v1' }),
    }));
    expect(upstreamErr.status).toBe(502);
    await expect(upstreamErr.json()).resolves.toEqual({
      ok: false,
      models: [],
      error: 'Enter or save an API key',
    });

    const badJson = await postModels(new Request('http://localhost/api/dsh/models', {
      method: 'POST',
      body: 'not-json',
    }));
    expect(badJson.status).toBe(400);
  });
});
