import { dirname } from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type {} from '@deepseek-ai/dsh-fs';
import type {} from '@deepseek-ai/dsh-lsp';
import type {} from '@deepseek-ai/dsh-mcp-manager';
import type {} from '@deepseek-ai/dsh-web';
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools';
import type {} from '../../vishwakarma-canvas/src/types.ts';
import { scanCodebaseToBlueprint } from './blueprint.ts';
import { gatherResearchToDecision } from './research.ts';
import { createTypeScriptLspProvider } from './tsLspProvider.ts';

export const name = 'vishwakarma-grounded';
export const inject = ['tools', 'canvas', 'fs'];

/** Configuration for grounded codebase blueprint and research matrix workflows. */
export interface Config {
  registerBuiltinTypeScriptLsp?: boolean;
  defaultMaxBlueprintNodes?: number;
}

export const Config: z<Config> = z.object({
  registerBuiltinTypeScriptLsp: z.boolean().default(true),
  defaultMaxBlueprintNodes: z.number().default(18),
});

/**
 * Registers the in-process TypeScript `ctx.lsp` provider over `ctx.fs`,
 * plus `codebase_to_blueprint` (fs + lsp) and `research_to_decision` (web + mcp) tools.
 */
export function apply(ctx: Context, config: Config = {}): void {
  const registerTsLsp = config.registerBuiltinTypeScriptLsp ?? true;
  const defaultMaxNodes = config.defaultMaxBlueprintNodes ?? 18;

  if (registerTsLsp) {
    ctx.inject(['lsp'], (lspCtx) => {
      lspCtx.effect(() => {
        try {
          return lspCtx.lsp.registerProvider(createTypeScriptLspProvider(lspCtx.fs));
        } catch {
          return () => {};
        }
      });
    });
  }

  ctx.effect(() => {
    const cleanups: (() => void)[] = [];

    const blueprintTool = defineTool({
      name: 'codebase_to_blueprint',
      environment: 'independent',
      description:
        'Scan a codebase directory using `ctx.fs` and `ctx.lsp` semantic references to generate a clustered Living Blueprint architecture diagram via `update_canvas` parity.',
      parameters: {
        targetPath: {
          type: 'string',
          description: 'Relative or absolute path to scan (defaults to session workspace root ".").',
        },
        maxNodes: {
          type: 'integer',
          description: 'Maximum source modules to include (4-28, default 18).',
        },
      },
      output: {
        schema: {
          type: 'object' as const,
          additionalProperties: false,
          properties: {
            accepted: { type: 'boolean' as const, required: true as const },
            scannedFiles: { type: 'integer' as const, required: true as const },
            nodeCount: { type: 'integer' as const, required: true as const },
            edgeCount: { type: 'integer' as const, required: true as const },
            lspQueriesRun: { type: 'integer' as const, required: true as const },
            deliverableId: { type: 'string' as const, required: true as const },
            summary: { type: 'string' as const, required: true as const },
          },
        },
        render: (_args, value) => [{ type: 'text', text: value.summary }],
      },
      async execute(args, exec) {
        if (!exec.agent) {
          throw new ToolContextUnavailableError('codebase_to_blueprint requires an agent Session');
        }
        const typedArgs = args as { targetPath?: string; maxNodes?: number };
        const workspaceRoot = exec.agent.session.header.cwd
          ?? dirname(process.cwd());

        const result = await scanCodebaseToBlueprint({
          fs: ctx.fs,
          lsp: ctx.get('lsp'),
          workspaceRoot,
          targetPath: typedArgs.targetPath ?? '.',
          maxNodes: typedArgs.maxNodes ?? defaultMaxNodes,
          signal: exec.signal,
        });

        const committed = ctx.canvas.commit(exec.agent, exec.callId, result.update);
        return {
          accepted: true,
          scannedFiles: result.scannedFiles,
          nodeCount: result.nodeCount,
          edgeCount: result.edgeCount,
          lspQueriesRun: result.lspQueriesRun,
          deliverableId: committed.deliverableId,
          summary: `Built Living Blueprint from ${result.scannedFiles} modules (${result.edgeCount} internal imports, ${result.lspQueriesRun} LSP symbol queries). Hotspots: ${result.hotspots.join(', ')}.`,
        };
      },
    });

    const researchTool = defineTool({
      name: 'research_to_decision',
      environment: 'independent',
      description:
        'Gather live web search/fetch results (`ctx.web`) and connected MCP server state (`ctx.mcpManager`) to score options and render a `decision` matrix canvas.',
      parameters: {
        topic: {
          type: 'string',
          required: true,
          description: 'Architecture or technology question being evaluated.',
        },
        options: {
          type: 'array',
          required: true,
          items: { type: 'string' },
          description: '2-6 candidate technologies or architectures to compare.',
        },
        criteria: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional evaluation criteria names (up to 5).',
        },
        urls: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional documentation or benchmark URLs to fetch live via ctx.web.fetch.',
        },
      },
      output: {
        schema: {
          type: 'object' as const,
          additionalProperties: false,
          properties: {
            accepted: { type: 'boolean' as const, required: true as const },
            optionCount: { type: 'integer' as const, required: true as const },
            sourceCount: { type: 'integer' as const, required: true as const },
            mcpServerCount: { type: 'integer' as const, required: true as const },
            winner: { type: 'string' as const, required: true as const },
            deliverableId: { type: 'string' as const, required: true as const },
            summary: { type: 'string' as const, required: true as const },
          },
        },
        render: (_args, value) => [{ type: 'text', text: value.summary }],
      },
      async execute(args, exec) {
        if (!exec.agent) {
          throw new ToolContextUnavailableError('research_to_decision requires an agent Session');
        }
        const typedArgs = args as {
          topic: string;
          options: string[];
          criteria?: string[];
          urls?: string[];
        };
        if (!Array.isArray(typedArgs.options) || typedArgs.options.length < 2) {
          throw new ToolArgsError(['options must contain at least 2 candidate names']);
        }

        const result = await gatherResearchToDecision({
          web: ctx.get('web'),
          mcpManager: ctx.get('mcpManager'),
          input: {
            topic: typedArgs.topic,
            options: typedArgs.options,
            criteria: typedArgs.criteria,
            urls: typedArgs.urls,
            llmProvider: exec.agent.options.provider,
          },
          signal: exec.signal,
        });

        const committed = ctx.canvas.commit(exec.agent, exec.callId, result.update);
        return {
          accepted: true,
          optionCount: result.optionCount,
          sourceCount: result.sourceCount,
          mcpServerCount: result.mcpServerCount,
          winner: result.winnerLabel,
          deliverableId: committed.deliverableId,
          summary: `Built Decision Matrix for "${result.topic}" across ${result.optionCount} options (${result.sourceCount} web sources, ${result.mcpServerCount} MCP servers). Top ranked: ${result.winnerLabel}.`,
        };
      },
    });

    cleanups.push(ctx.tools.register(blueprintTool));
    cleanups.push(ctx.tools.register(researchTool));

    return () => {
      for (const dispose of cleanups.reverse()) dispose();
    };
  });
}
