import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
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

interface ChatCompletionMessage {
  role: string;
  content?: string | null;
  tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
}

interface ChatCompletionRequestBody {
  model: string;
  stream?: boolean;
  messages?: ChatCompletionMessage[];
  tools?: unknown[];
}

function serializedMessagesText(body: ChatCompletionRequestBody | undefined): string {
  return (body?.messages ?? [])
    .flatMap((msg) => [
      typeof msg.content === 'string' ? msg.content : '',
      ...(msg.tool_calls ?? []).map((call) => call.function?.arguments ?? ''),
    ])
    .join('\n');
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
    const requestBodies: ChatCompletionRequestBody[] = [];
    const authHeaders: Array<string | undefined> = [];
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
      request.on('end', () => {
        if (request.url !== '/v1/chat/completions') {
          response.writeHead(404).end();
          return;
        }
        requestCount += 1;
        authHeaders.push(request.headers.authorization);
        requestBodies.push(JSON.parse(body) as ChatCompletionRequestBody);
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
        if (requestCount === 2) {
          response.end(sse([
            completion('mock-canvas', { role: 'assistant', content: 'Canvas created.' }, null),
            completion('mock-canvas', {}, 'stop', {
              prompt_tokens: 30,
              completion_tokens: 4,
              total_tokens: 34,
            }),
          ]));
          return;
        }
        if (requestCount === 3) {
          const args = JSON.stringify({
            action: 'switch_surface',
            surface: 'simulation',
            reason: 'Model throughput',
            carryOverIds: ['api'],
            payload: { config: { rps: 500 } },
          });
          response.end(sse([
            completion('mock-canvas', {
              role: 'assistant',
              tool_calls: [{
                index: 0,
                id: 'call_canvas_2',
                type: 'function',
                function: { name: 'update_canvas', arguments: args },
              }],
            }, null),
            completion('mock-canvas', {}, 'tool_calls', {
              prompt_tokens: 40,
              completion_tokens: 12,
              total_tokens: 52,
            }),
          ]));
          return;
        }
        if (requestCount === 4) {
          response.end(sse([
            completion('mock-canvas', { role: 'assistant', content: 'Switched to simulation.' }, null),
            completion('mock-canvas', {}, 'stop', {
              prompt_tokens: 50,
              completion_tokens: 5,
              total_tokens: 55,
            }),
          ]));
          return;
        }
        response.end(sse([
          completion('mock-canvas', { role: 'assistant', content: 'Bottleneck analyzed.' }, null),
          completion('mock-canvas', {}, 'stop', {
            prompt_tokens: 55,
            completion_tokens: 5,
            total_tokens: 60,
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
      expect(health).toMatchObject({
        connected: true,
        endpoint: '/api/dsh',
        providerId: 'custom',
        hasApiKey: true,
      });
      const runtimePatch = parse(await readFile(join(home, 'vishwakarma.cordis.yml'), 'utf8')) as Array<{
        insert?: Array<{ id: string }>;
      }>;
      expect(runtimePatch.flatMap((row) => row.insert ?? []).map((plugin) => plugin.id)).toEqual([
        'vishwakarma-providers',
        'vishwakarma-canvas',
        'vishwakarma-context',
        'vishwakarma-surfaces',
        'vishwakarma-unlimited-svg',
        'vishwakarma-subagents',
        'lsp',
        'tool-lsp',
        'vishwakarma-grounded',
        'vishwakarma-creator',
      ]);

      const turn1Events: DshEvent[] = [];
      const turn1 = await runtime.runPrompt(
        { prompt: 'Add an API node', sessionId: 'integration-canvas' },
        (event) => turn1Events.push(event),
      );
      expect(turn1.finalResponse).toBe('Canvas created.');
      expect(authHeaders[0]).toBe('Bearer test-key');
      expect(turn1Events.some((event) => event.type === 'tool_start' && event.toolName === 'update_canvas')).toBe(true);
      expect(turn1Events.some((event) => event.type === 'tool_end' && event.toolName === 'update_canvas' && event.ok === true)).toBe(true);
      const turn1Patch = turn1Events.find((event) => event.type === 'deliverable_patch');
      expect(turn1Patch).toMatchObject({
        type: 'deliverable_patch',
        patch: {
          action: 'patch_scene',
          ops: [{ op: 'add_node', node: { id: 'api', label: 'API' } }],
        },
      });
      expect(turn1Events.at(-1)).toMatchObject({ type: 'run_complete', finalResponse: 'Canvas created.' });
      expect(requestBodies[0]).toMatchObject({
        model: 'mock-canvas',
        stream: true,
      });
      const req1Text = serializedMessagesText(requestBodies[0]);
      const serializedTools = JSON.stringify(requestBodies[0]?.tools ?? []);
      expect(serializedTools).toContain('update_canvas');
      expect(serializedTools).toContain('review_canvas_parallel');
      expect(serializedTools).toContain('critique_canvas');
      expect(serializedTools).toContain('declutter_canvas');
      expect(serializedTools).toContain('lsp');
      expect(serializedTools).toContain('codebase_to_blueprint');
      expect(serializedTools).toContain('research_to_decision');
      expect(req1Text).toContain('vishwakarma-surface-graph');

      const turn2Events: DshEvent[] = [];
      const turn2 = await runtime.runPrompt(
        { prompt: 'Switch to simulation', sessionId: 'integration-canvas' },
        (event) => turn2Events.push(event),
      );
      expect(turn2.finalResponse).toBe('Switched to simulation.');
      const req3Text = serializedMessagesText(requestBodies[2]);
      expect(req3Text).toContain('<scene_graph>');
      expect(req3Text).toContain('"s":"graph"');
      expect(req3Text).toContain('"id":"api"');
      expect(turn2Events.find((event) => event.type === 'deliverable_patch')).toMatchObject({
        type: 'deliverable_patch',
        patch: {
          action: 'switch_surface',
          surface: 'simulation',
          carryOverIds: ['api'],
        },
      });

      const turn3Events: DshEvent[] = [];
      const turn3 = await runtime.runPrompt(
        { prompt: 'Explain the bottleneck', sessionId: 'integration-canvas' },
        (event) => turn3Events.push(event),
      );
      expect(turn3.finalResponse).toBe('Bottleneck analyzed.');
      const req5Text = serializedMessagesText(requestBodies[4]);
      expect(req5Text).toContain('"s":"simulation"');
      expect(req5Text).toContain('"id":"api"');
      expect(req5Text).toContain('Superseded canvas patch; use the current Scene Graph summary.');
      expect(req5Text).not.toContain('"ops":[{"op":"add_node"');
      expect(req5Text).toContain('vishwakarma-surface-simulation');
      const latestSkillsBlock = (requestBodies[4]?.messages ?? [])
        .map((msg) => (typeof msg.content === 'string' ? msg.content : ''))
        .filter((content) => content.includes('<available_skills>'))
        .at(-1);
      expect(latestSkillsBlock).toContain('vishwakarma-surface-simulation');
      expect(latestSkillsBlock).not.toContain('vishwakarma-surface-graph');

      // Phase 4: Native dsh session forking at Turn 1 & resuming on the forked branch
      await expect(
        runtime.forkSession({ sessionId: 'does-not-exist', turnIndex: 1 }),
      ).rejects.toMatchObject({ name: 'DshSessionNotFoundError' });

      const forked = await runtime.forkSession({
        sessionId: 'integration-canvas',
        turnIndex: 1,
        label: 'Fork @ Turn 1',
      });
      expect(forked.ok).toBe(true);
      expect(forked.branch.parentSessionId).toBe('integration-canvas');
      expect(forked.branch.forkedAtTurn).toBe(1);

      const forkTurn = await runtime.runPrompt(
        { prompt: 'Compare fork', sessionId: forked.branch.id },
        () => undefined,
      );
      expect(forkTurn.finalResponse).toBe('Bottleneck analyzed.');
      const forkReqText = serializedMessagesText(requestBodies[5]);
      expect(forkReqText).toContain('Add an API node');
      expect(forkReqText).toContain('Compare fork');
      expect(forkReqText).not.toContain('Switch to simulation');
      expect(forkReqText).not.toContain('Explain the bottleneck');

      const listed = await runtime.listSessions();
      expect(listed.map((session) => session.id)).toContain('integration-canvas');
      expect(listed.map((session) => session.id)).toContain(forked.branch.id);
    } finally {
      await runtime.close();
    }
  }, 90_000);
});
