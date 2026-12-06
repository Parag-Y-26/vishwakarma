import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { createUserMessage, type UserMessage } from '@deepseek-ai/dsh-llm';
import { delegationDepthOf, type SubagentResult } from '@deepseek-ai/dsh-subagent';
import { defineTool, ToolContextUnavailableError, type ObjectJsonSchema } from '@deepseek-ai/dsh-tools';
import type {} from '../../vishwakarma-canvas/src/types.ts';
import type { SceneSnapshot } from '../../../web/src/types/scene.ts';
import {
  CRITIQUE_OUTPUT_SCHEMA,
  DECLUTTER_OUTPUT_SCHEMA,
  DEFAULT_AUTO_DECLUTTER_THRESHOLD,
  buildCritiquePrompt,
  buildDeclutterPrompt,
  countUngroupedNodes,
  critiqueResultToOps,
  declutterResultToOps,
  fallbackDeclutterOps,
} from './planners.ts';

export const name = 'vishwakarma-subagents';
export const inject = ['tools', 'subagents', 'canvas', 'agents'];

const SOURCE = 'vishwakarma-subagents';

/** Subagent orchestration configuration. */
export interface Config {
  provider?: string;
  autoDeclutterThreshold?: number;
}

export const Config: z<Config> = z.object({
  provider: z.string().default('spawn'),
  autoDeclutterThreshold: z.number().default(DEFAULT_AUTO_DECLUTTER_THRESHOLD),
});

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'vishwakarma-subagents': {
      kind: 'vishwakarma-subagents';
      form: 'policy';
    };
  }
}

interface ChildRunSpec {
  ctx: Context;
  agent: Agent;
  signal: AbortSignal;
  provider: string;
  childName: string;
  label: string;
  outputSchema: ObjectJsonSchema;
  prompt: string;
}

async function runStructuredChild(spec: ChildRunSpec): Promise<SubagentResult> {
  const maxDepth = delegationDepthOf(spec.agent) + 1;
  const activation = await spec.ctx.subagents.startActivation({
    provider: spec.provider,
    name: spec.childName,
    label: spec.label,
    delivery: 'caller',
    parent: spec.agent,
    signal: spec.signal,
    maxDepth,
    outputSchema: spec.outputSchema,
    prompt: [{ type: 'text', text: spec.prompt }],
  });

  try {
    const result = await activation.result;
    if (result.stopReason !== 'completed') {
      const reason = result.diagnostic ? `: ${result.diagnostic}` : '';
      throw new Error(`${spec.label} stopped with reason "${result.stopReason}"${reason}`);
    }
    return result;
  } finally {
    await activation.dispose().catch(() => undefined);
  }
}

function makeUniqueChildName(prefix: string, callId: string): string {
  const safeSuffix = callId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-8) || 'run';
  return `${prefix}-${safeSuffix}`.slice(0, 32);
}

const SUBAGENT_OUTPUT_SPEC = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    accepted: { type: 'boolean' as const, required: true as const },
    annotationsAdded: { type: 'integer' as const, required: true as const },
    groupsCreated: { type: 'integer' as const, required: true as const },
    parallel: { type: 'boolean' as const, required: true as const },
    deliverableId: { type: 'string' as const },
    summary: { type: 'string' as const, required: true as const },
  },
};

/**
 * Wires isolated child subagents via `ctx.subagents` for Critique (burnt-amber
 * `circle` callouts) and Declutter (semantic clustering when nodes exceed 12).
 */
export function apply(ctx: Context, config: Config = {}): void {
  const provider = config.provider ?? 'spawn';
  const threshold = config.autoDeclutterThreshold ?? DEFAULT_AUTO_DECLUTTER_THRESHOLD;
  if (!Number.isSafeInteger(threshold) || threshold < 2) {
    throw new RangeError('vishwakarma-subagents autoDeclutterThreshold must be >= 2');
  }

  const stripPolicyMessages = (messages: readonly UserMessage[]): UserMessage[] =>
    messages.filter((m) => m.source.kind !== SOURCE);

  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next();
    if (decision.kind === 'reject' || signal.aborted) return decision;

    const snapshot: SceneSnapshot = ctx.canvas.snapshot(agent.session);
    const ungroupedCount = countUngroupedNodes(snapshot);
    const cleaned = stripPolicyMessages(decision.messages);

    if (ungroupedCount <= threshold) {
      return cleaned.length === decision.messages.length
        ? decision
        : { ...decision, messages: cleaned };
    }

    const reminder =
      `<subagent_policy>The canvas has ${ungroupedCount} ungrouped nodes (>${threshold}). `
      + 'Call `declutter_canvas` or `review_canvas_parallel` to auto-cluster nodes into clean groups.</subagent_policy>';

    return {
      ...decision,
      messages: [
        ...cleaned,
        createUserMessage({
          content: [{ type: 'text', text: reminder }],
          source: { kind: SOURCE, form: 'policy' },
        }),
      ],
    };
  });

  const critiqueTool = defineTool({
    name: 'critique_canvas',
    environment: 'independent',
    description:
      'Spawn an isolated Critique Subagent (`ctx.subagents`) to review the current canvas scene and auto-draw burnt-amber (#C05800) warning circles around bottlenecks, SPOFs, or missing fault handling.',
    parameters: {
      focus: {
        type: 'string',
        description: 'Optional focus topic or node label to emphasize during critique.',
      },
    },
    output: {
      schema: SUBAGENT_OUTPUT_SPEC,
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      if (!exec.agent) throw new ToolContextUnavailableError('critique_canvas requires an agent Session');
      const snapshot = ctx.canvas.snapshot(exec.agent.session);
      if (snapshot.nodeOrder.length === 0) {
        return {
          accepted: true,
          annotationsAdded: 0,
          groupsCreated: 0,
          parallel: false,
          summary: 'Canvas is empty — nothing to critique yet.',
        };
      }

      const focusHint = typeof (args as { focus?: unknown }).focus === 'string'
        ? (args as { focus: string }).focus
        : undefined;

      const childResult = await runStructuredChild({
        ctx,
        agent: exec.agent,
        signal: exec.signal,
        provider,
        childName: makeUniqueChildName('critique', exec.callId),
        label: 'Critique Subagent',
        outputSchema: CRITIQUE_OUTPUT_SCHEMA,
        prompt: buildCritiquePrompt(snapshot, focusHint),
      });

      const ops = critiqueResultToOps(snapshot, childResult.structured);
      if (ops.length === 0) {
        return {
          accepted: true,
          annotationsAdded: 0,
          groupsCreated: 0,
          parallel: false,
          summary: 'Critique Subagent found no critical issues on the current scene.',
        };
      }

      const committed = ctx.canvas.commit(exec.agent, exec.callId, { action: 'patch_scene', ops });
      const annotationsAdded = ops.filter((op) => op.op === 'add_annotation').length;
      return {
        accepted: true,
        annotationsAdded,
        groupsCreated: 0,
        parallel: false,
        deliverableId: committed.deliverableId,
        summary: `Critique Subagent drew ${annotationsAdded} burnt-amber warning circles (${committed.deliverableId}).`,
      };
    },
  });

  const declutterTool = defineTool({
    name: 'declutter_canvas',
    environment: 'independent',
    description:
      'Spawn an isolated Declutter Subagent (`ctx.subagents`) to cluster crowded ungrouped nodes (>12 nodes) into semantic containers (`group_nodes`).',
    parameters: {},
    output: {
      schema: SUBAGENT_OUTPUT_SPEC,
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(_args, exec) {
      if (!exec.agent) throw new ToolContextUnavailableError('declutter_canvas requires an agent Session');
      const snapshot = ctx.canvas.snapshot(exec.agent.session);
      const ungroupedCount = countUngroupedNodes(snapshot);
      if (ungroupedCount < 2) {
        return {
          accepted: true,
          annotationsAdded: 0,
          groupsCreated: 0,
          parallel: false,
          summary: 'Scene is already clustered.',
        };
      }

      const childResult = await runStructuredChild({
        ctx,
        agent: exec.agent,
        signal: exec.signal,
        provider,
        childName: makeUniqueChildName('declutter', exec.callId),
        label: 'Declutter Subagent',
        outputSchema: DECLUTTER_OUTPUT_SCHEMA,
        prompt: buildDeclutterPrompt(snapshot),
      });

      let ops = declutterResultToOps(snapshot, childResult.structured);
      if (ops.length === 0 && ungroupedCount > threshold) {
        ops = fallbackDeclutterOps(snapshot);
      }

      if (ops.length === 0) {
        return {
          accepted: true,
          annotationsAdded: 0,
          groupsCreated: 0,
          parallel: false,
          summary: 'Declutter Subagent kept the existing flat layout.',
        };
      }

      const committed = ctx.canvas.commit(exec.agent, exec.callId, { action: 'patch_scene', ops });
      return {
        accepted: true,
        annotationsAdded: 0,
        groupsCreated: ops.length,
        parallel: false,
        deliverableId: committed.deliverableId,
        summary: `Declutter Subagent grouped ungrouped nodes into ${ops.length} semantic clusters (${committed.deliverableId}).`,
      };
    },
  });

  const parallelReviewTool = defineTool({
    name: 'review_canvas_parallel',
    environment: 'independent',
    description:
      'Run the Critique Subagent (burnt-amber warning circles) and Declutter Subagent (auto-cluster >12 nodes) concurrently via `ctx.subagents` and commit one atomic canvas update.',
    parameters: {
      forceDeclutter: {
        type: 'boolean',
        description: 'Cluster ungrouped nodes even if count is below 12.',
      },
    },
    output: {
      schema: SUBAGENT_OUTPUT_SPEC,
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args, exec) {
      if (!exec.agent) throw new ToolContextUnavailableError('review_canvas_parallel requires an agent Session');
      const snapshot = ctx.canvas.snapshot(exec.agent.session);
      if (snapshot.nodeOrder.length === 0) {
        return {
          accepted: true,
          annotationsAdded: 0,
          groupsCreated: 0,
          parallel: true,
          summary: 'Canvas is empty — nothing to review.',
        };
      }

      const ungroupedCount = countUngroupedNodes(snapshot);
      const forceDeclutter = (args as { forceDeclutter?: unknown }).forceDeclutter === true;
      const shouldDeclutter = ungroupedCount > threshold || (forceDeclutter && ungroupedCount >= 2);

      const critiquePromise = runStructuredChild({
        ctx,
        agent: exec.agent,
        signal: exec.signal,
        provider,
        childName: makeUniqueChildName('pcrit', exec.callId),
        label: 'Critique Subagent',
        outputSchema: CRITIQUE_OUTPUT_SCHEMA,
        prompt: buildCritiquePrompt(snapshot),
      });

      const declutterPromise = shouldDeclutter
        ? runStructuredChild({
            ctx,
            agent: exec.agent,
            signal: exec.signal,
            provider,
            childName: makeUniqueChildName('pdecl', exec.callId),
            label: 'Declutter Subagent',
            outputSchema: DECLUTTER_OUTPUT_SCHEMA,
            prompt: buildDeclutterPrompt(snapshot),
          })
        : Promise.resolve<SubagentResult | null>(null);

      const [critiqueResult, declutterResult] = await Promise.all([critiquePromise, declutterPromise]);

      const critiqueOps = critiqueResultToOps(snapshot, critiqueResult.structured);
      let declutterOps = declutterResult ? declutterResultToOps(snapshot, declutterResult.structured) : [];
      if (shouldDeclutter && declutterOps.length === 0 && ungroupedCount > threshold) {
        declutterOps = fallbackDeclutterOps(snapshot);
      }

      const ops = [...declutterOps, ...critiqueOps];
      if (ops.length === 0) {
        return {
          accepted: true,
          annotationsAdded: 0,
          groupsCreated: 0,
          parallel: shouldDeclutter,
          summary: 'Parallel review completed cleanly with no needed canvas changes.',
        };
      }

      const committed = ctx.canvas.commit(exec.agent, exec.callId, { action: 'patch_scene', ops });
      const annotationsAdded = critiqueOps.filter((op) => op.op === 'add_annotation').length;
      return {
        accepted: true,
        annotationsAdded,
        groupsCreated: declutterOps.length,
        parallel: shouldDeclutter,
        deliverableId: committed.deliverableId,
        summary: `Parallel subagents added ${annotationsAdded} amber warning circles and ${declutterOps.length} cluster groups (${committed.deliverableId}).`,
      };
    },
  });

  ctx.effect(() => {
    const d1 = ctx.tools.register(critiqueTool);
    const d2 = ctx.tools.register(declutterTool);
    const d3 = ctx.tools.register(parallelReviewTool);
    return () => {
      d1();
      d2();
      d3();
    };
  });
}
