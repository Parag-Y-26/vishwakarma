import { createServer, type RequestListener, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { POST as healthPost } from './health/route';
import { POST as tracePost } from './route';

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

async function startMockServer(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind local test server');
  }
  return `http://127.0.0.1:${address.port}/v1`;
}

describe('/api/unlimited-svg/health', () => {
  it('fetches /models and returns available model ids', async () => {
    let sawAuth = '';
    const endpoint = await startMockServer((req, res) => {
      if (req.url === '/v1/models') {
        sawAuth = req.headers.authorization ?? '';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [{ id: 'baidu/Unlimited-SVG' }, { id: 'other-model' }],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const req = new Request('http://localhost/api/unlimited-svg/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: `${endpoint}/`, apiKey: 'secret-token' }),
    });
    const res = await healthPost(req);
    const body = (await res.json()) as {
      ok: boolean;
      models: string[];
      error?: string;
    };

    expect(res.status).toBe(200);
    expect(sawAuth).toBe('Bearer secret-token');
    expect(body).toEqual({
      ok: true,
      models: ['baidu/Unlimited-SVG', 'other-model'],
    });
  });

  it('returns ok: false cleanly when the tunnel is offline', async () => {
    const req = new Request('http://localhost/api/unlimited-svg/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: 'http://127.0.0.1:1/v1' }),
    });
    const res = await healthPost(req);
    const body = (await res.json()) as { ok: boolean; models: string[]; error?: string };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(false);
    expect(body.models).toEqual([]);
    expect(body.error).toBeTruthy();
  });

  it('rejects non-HTTP endpoint schemes with 400', async () => {
    const req = new Request('http://localhost/api/unlimited-svg/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: 'file:///etc/passwd' }),
    });
    const res = await healthPost(req);
    expect(res.status).toBe(400);
  });
});

describe('/api/unlimited-svg', () => {
  const sampleDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  it('validates input, sets mode temperature and max_tokens, and pipes SSE stream', async () => {
    let receivedBody: Record<string, unknown> | null = null;
    const endpoint = await startMockServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => {
        raw += chunk.toString('utf8');
      });
      req.on('end', () => {
        if (req.url !== '/v1/chat/completions') {
          res.writeHead(404).end();
          return;
        }
        receivedBody = JSON.parse(raw) as Record<string, unknown>;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: {"choices":[{"delta":{"content":"<svg viewBox=\\"0 0 10 10\\">"}}]}\n\n');
        res.end('data: {"choices":[{"delta":{"content":"<rect width=\\"5\\" height=\\"5\\"/></svg>"}}]}\n\ndata: [DONE]\n\n');
      });
    });

    const req = new Request('http://localhost/api/unlimited-svg', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        preparedImageDataUrl: sampleDataUrl,
        endpoint,
        imageMode: 'diagram',
      }),
    });
    const res = await tracePost(req);
    const streamed = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(receivedBody).toMatchObject({
      model: 'baidu/Unlimited-SVG',
      stream: true,
      temperature: 0.1,
      max_tokens: 16384,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: sampleDataUrl } },
            { type: 'text', text: '<image> SVG:' },
          ],
        },
      ],
    });
    expect(streamed).toContain('<svg viewBox=');
    expect(streamed).toContain('[DONE]');
  });

  it('returns 503 JSON when the Kaggle tunnel is unreachable', async () => {
    const req = new Request('http://localhost/api/unlimited-svg', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        preparedImageDataUrl: sampleDataUrl,
        endpoint: 'http://127.0.0.1:1/v1',
        imageMode: 'photo',
      }),
    });
    const res = await tracePost(req);
    const body = (await res.json()) as { error: string };

    expect(res.status).toBe(503);
    expect(body.error).toContain('offline');
  });

  it('aborts upstream Kaggle generation when client cancels the request', async () => {
    let upstreamClosed = false;
    let upstreamStarted!: () => void;
    const upstreamReady = new Promise<void>((resolve) => {
      upstreamStarted = resolve;
    });

    const endpoint = await startMockServer((req, res) => {
      req.on('close', () => {
        upstreamClosed = true;
      });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"choices":[{"delta":{"content":"<svg>"}}]}\n\n');
      upstreamStarted();
    });

    const controller = new AbortController();
    const req = new Request('http://localhost/api/unlimited-svg', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        preparedImageDataUrl: sampleDataUrl,
        endpoint,
        imageMode: 'photo',
      }),
    });

    const res = await tracePost(req);
    expect(res.status).toBe(200);
    await upstreamReady;
    const reader = res.body!.getReader();
    await reader.read();
    controller.abort();
    await reader.cancel();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(upstreamClosed).toBe(true);
  });
});
