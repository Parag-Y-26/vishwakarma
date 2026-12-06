import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { FileSystem } from '@deepseek-ai/dsh-fs';
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local';
import { LspService, type LspQueryRequest } from '@deepseek-ai/dsh-lsp';
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools';
import type { CanvasUpdate } from '../../vishwakarma-canvas/src/scene.ts';
import { scanCodebaseToBlueprint } from './blueprint.ts';
import { apply } from './index.ts';
import { createTypeScriptLspProvider } from './tsLspProvider.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makeTempWorkspace() {
  const root = await mkdtemp(join(tmpdir(), 'vishwakarma-grounded-'));
  tempDirs.push(root);
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(
    join(root, 'src', 'math.ts'),
    'export function addValues(a: number, b: number): number {\n  return a + b;\n}\n',
    'utf8',
  );
  await writeFile(
    join(root, 'src', 'app.ts'),
    "import { addValues } from './math';\nexport const total = addValues(2, 3);\n",
    'utf8',
  );
  return root;
}

describe('vishwakarma-grounded plugin', () => {
  it('resolves hover and references through TypeScript LSP + scans codebase into a Living Blueprint', async () => {
    const root = await makeTempWorkspace();
    const cordisCtx = new Context();
    const fs = new LocalFileSystem(cordisCtx, {
      cwd: root,
      diffBasisMaxBytes: 10 * 1024 * 1024,
    });
    const lspProvider = createTypeScriptLspProvider(fs as unknown as FileSystem);

    const hoverRes = await lspProvider.query({
      operation: 'hover',
      filePath: 'src/math.ts',
      position: { line: 0, character: 18 },
      workspaceRoot: root,
      languageId: 'typescript',
    });
    expect(hoverRes.kind).toBe('hover');
    if (hoverRes.kind === 'hover') {
      expect(hoverRes.hover?.contents).toContain('addValues');
    }

    const blueprint = await scanCodebaseToBlueprint({
      fs: fs as unknown as FileSystem,
      lsp: {
        registerProvider: () => () => {},
        query: (req: LspQueryRequest, sig?: AbortSignal) =>
          lspProvider.query({ ...req, languageId: 'typescript' }, sig),
      } as unknown as LspService,
      workspaceRoot: root,
      targetPath: 'src',
    });

    expect(blueprint.scannedFiles).toBe(2);
    expect(blueprint.nodeCount).toBe(2);
    expect(blueprint.edgeCount).toBe(1);
    expect(blueprint.lspQueriesRun).toBe(2);
    expect(blueprint.update.action).toBe('switch_surface');
  });

  it('gathers live ctx.web search/fetch + ctx.mcpManager servers into a decision matrix commit', async () => {
    const tools = new Map<string, ToolDefinition>();
    const commits: CanvasUpdate[] = [];
    const root = await makeTempWorkspace();
    const cordisCtx = new Context();
    const fs = new LocalFileSystem(cordisCtx, {
      cwd: root,
      diffBasisMaxBytes: 10 * 1024 * 1024,
    });

    const ctx = {
      fs,
      lsp: { registerProvider: vi.fn(() => () => {}), query: vi.fn() },
      web: {
        searchReady: vi.fn(async () => true),
        search: vi.fn(async ({ query }: { query: string }) => ({
          content: `Benchmark latency comparison for ${query}`,
          sources: [
            {
              url: 'https://example.com/bench',
              title: 'Vector DB Benchmarks',
              snippet: 'Low latency Performance & simple operations',
            },
          ],
          truncated: false,
        })),
        fetch: vi.fn(async ({ url }: { url: string }) => ({
          url,
          statusCode: 200,
          body: { kind: 'text', content: 'Docs highlight operational simplicity and ecosystem maturity.' },
          truncated: false,
        })),
      },
      mcpManager: {
        list: vi.fn(() => [{ name: 'docs-mcp', configured: true, status: { state: 'connected' } }]),
      },
      tools: {
        register: vi.fn((def: ToolDefinition) => {
          tools.set(def.name, def);
          return () => tools.delete(def.name);
        }),
      },
      canvas: {
        commit: vi.fn((_agent: Agent, callId: string, update: CanvasUpdate) => {
          commits.push(update);
          return {
            accepted: true as const,
            action: update.action,
            surface: 'decision',
            turn: 1,
            nodeCount: 2,
            edgeCount: 0,
            deliverableId: `canvas:s-1:${callId}`,
          };
        }),
      },
      get: vi.fn((serviceKey: string) => {
        if (serviceKey === 'lsp') return ctx.lsp;
        if (serviceKey === 'web') return ctx.web;
        if (serviceKey === 'mcpManager') return ctx.mcpManager;
        return undefined;
      }),
      inject: vi.fn((_deps: string[], fn: (inner: typeof ctx) => void) => fn(ctx)),
      on: vi.fn(() => () => {}),
      effect: vi.fn((fn: () => () => void) => fn()),
    } as unknown as Context;

    apply(ctx);
    expect(tools.has('codebase_to_blueprint')).toBe(true);
    expect(tools.has('research_to_decision')).toBe(true);

    const researchTool = tools.get('research_to_decision')!;
    const exec = {
      agent: { id: 'lead', session: { id: 's-1', header: { cwd: root } }, options: { provider: 'openai' } },
      callId: 'call-r1',
      signal: new AbortController().signal,
    } as unknown as ToolRunContext;

    const result = (await researchTool.execute(
      {
        topic: 'Primary cache architecture',
        options: ['Redis Cluster', 'In-Memory LRU'],
        urls: ['https://example.com/docs'],
      },
      exec,
    )) as { accepted: boolean; optionCount: number; sourceCount: number; mcpServerCount: number };

    expect(result.accepted).toBe(true);
    expect(result.optionCount).toBe(2);
    expect(result.sourceCount).toBeGreaterThanOrEqual(2);
    expect(result.mcpServerCount).toBe(1);
    expect(commits[0]).toMatchObject({ action: 'switch_surface', surface: 'decision' });
  });
});
