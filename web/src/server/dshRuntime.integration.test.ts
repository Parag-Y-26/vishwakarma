import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DshEvent } from '../lib/dshEvents';

const projectRoot = process.env.VISHWAKARMA_ROOT
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const harnessBin = join(projectRoot, 'harness/apps/cli/lib/bin.js');
const hasHarness = existsSync(harnessBin);
const originalDshHome = process.env.DSH_HOME;
const originalProjectRoot = process.env.VISHWAKARMA_ROOT;
const servers: Server[] = [];
const homes: string[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((done) => {
    server.close(() => done());
  })));
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })));
  if (originalDshHome === undefined) {
    delete process.env.DSH_HOME;
  } else {
    process.env.DSH_HOME = originalDshHome;
  }
  if (originalProjectRoot === undefined) {
    delete process.env.VISHWAKARMA_ROOT;
  } else {
    process.env.VISHWAKARMA_ROOT = originalProjectRoot;
  }
});

function sse(chunks: unknown[]): string {
  return `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;
}

function completion(model: string, delta: Record<string, unknown>, finishReason: string | null, usage?: Record<string, number>) {
  return {
    id: 'chatcmpl-vishwakarma-mock',
    object: 'chat.completion.chunk',
    created: 1_700_000_000,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
    ...usage ? { usage } : {},
  };
}

describe.skipIf(!hasHarness)('real dsh SDK canvas composition', () => {
  it('loads the plugins, executes update_canvas, and streams the durable patch', async () => {
    const home = await mkdtemp(join(tmpdir(), 'vishwakarma-dsh-integration-'));
    homes.push(home);
    process.env.DSH_HOME = home;
    process.env.VISHWAKARMA_ROOT = projectRoot;

    let requestCount = 0;
    const requestBodies: unknown[] = [];
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
      request.on('end', () => {
        if (request.url !== '/v1/chat/completions') {
          response.writeHead(404).end();
          return;
        }
        requestCount += 1;
        requestBodies.push(JSON.parse(body));
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        if (requestCount === 1) {
          const args = JSON.stringify({
            action: 'patch_scene',
            ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
          });
          response.end(sse([
            completion('mock-canvas', {
              role: 'assistant',
              tool_calls: [{
                index: 0,
                id: 'call_canvas_1',
                type: 'function',
                function: { name: 'update_canvas', arguments: args },
              }],
            }, null),
            completion('mock-canvas', {}, 'tool_calls', {
              prompt_tokens: 20,
              completion_tokens: 10,
              total_tokens: 30,
            }),
          ]));
          return;
        }
        response.end(sse([
          completion('mock-canvas', { role: 'assistant', content: 'Canvas created.' }, null),
          completion('mock-canvas', {}, 'stop', {
            prompt_tokens: 30,
            completion_tokens: 4,
            total_tokens: 34,
          }),
        ]));
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('mock server has no port');

    const { DshRuntimeManager } = await import('./dshRuntime');
    const runtime = new DshRuntimeManager();
    try {
      await runtime.configure({
        providerId: 'custom',
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        apiKey: 'test-key',
        modelId: 'mock-canvas',
      });
      const health = await runtime.health();
      expect(health).toMatchObject({ connected: true });

      const events: DshEvent[] = [];
      const result = await runtime.runPrompt(
        { prompt: 'Add an API node', sessionId: 'integration-canvas' },
        (event) => events.push(event),
      );
      expect(result.finalResponse).toBe('Canvas created.');
      expect(events.some((event) => event.type === 'tool_start' && event.toolName === 'update_canvas')).toBe(true);
      const patch = events.find((event) => event.type === 'deliverable_patch');
      expect(patch).toMatchObject({
        type: 'deliverable_patch',
        patch: {
          action: 'patch_scene',
          ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
        },
      });
      expect(events.at(-1)).toMatchObject({ type: 'run_complete', finalResponse: 'Canvas created.' });
      expect(requestBodies[0]).toMatchObject({
        model: 'mock-canvas',
        stream: true,
      });
      expect(JSON.stringify(requestBodies[0])).toContain('update_canvas');
    } finally {
      await runtime.close();
    }
  }, 90_000);
});
