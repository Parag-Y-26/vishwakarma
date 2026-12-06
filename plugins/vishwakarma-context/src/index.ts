import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { PreStepDecision } from '@deepseek-ai/dsh-agent';
import { createUserMessage, freezeMessage, type Message } from '@deepseek-ai/dsh-llm';
import { deriveEventMessage, type SessionEventType, type SessionSeq } from '@deepseek-ai/dsh-session';
import { CANVAS_UPDATED_RECORD_TYPE } from '../../vishwakarma-canvas/src/types.ts';
import { renderCanonicalSceneSummary } from '../../vishwakarma-canvas/src/scene.ts';
import { compactRawCanvasPatches } from './history.ts';

export const name = 'vishwakarma-context';
export const inject = ['agents', 'canvas', 'sessions'];

const SOURCE = 'vishwakarma-context';

/** Scene compaction configuration. */
export interface Config {
  summaryMaxChars?: number;
}

export const Config: z<Config> = z.object({
  summaryMaxChars: z.number().default(1000),
});

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'vishwakarma-context': {
      kind: 'vishwakarma-context';
      form: 'snapshot';
      sections: [{ name: 'vishwakarma-context'; text: string }];
    };
  }
}

function summaryText(json: string): string {
  const safeJson = json.replaceAll('<', '\\u003c');
  return 'Current canonical Scene Graph. This supersedes earlier raw canvas patches and summaries.\n'
    + `<scene_graph>\n${safeJson}\n</scene_graph>`;
}

/** Compact raw canvas history and keep only the latest canonical scene summary. */
export function apply(ctx: Context, config: Config = {}): void {
  const maxChars = config.summaryMaxChars ?? 1000;
  if (!Number.isSafeInteger(maxChars) || maxChars < 2) {
    throw new RangeError('vishwakarma-context summaryMaxChars must be an integer of at least 2');
  }

  ctx.sessions.registerMessageProjection({
    type: CANVAS_UPDATED_RECORD_TYPE as unknown as SessionEventType,
    project(_event, context) {
      const surfaceSeqs: SessionSeq[] = [];
      const currentMessages: Message[] = [];
      for (const seq of context.nodes) {
        const source = context.events[seq - context.baseSeq];
        if (!source) continue;
        const message = deriveEventMessage(source, context.messages);
        if (!message) continue;
        surfaceSeqs.push(seq);
        currentMessages.push(message);
      }
      const compacted = compactRawCanvasPatches(currentMessages);
      const updates = new Map<SessionSeq, Message>();
      for (let index = 0; index < surfaceSeqs.length; index += 1) {
        const nextMessage = compacted[index];
        const prevMessage = currentMessages[index];
        const seq = surfaceSeqs[index];
        if (seq !== undefined && nextMessage !== undefined && nextMessage !== prevMessage) {
          updates.set(seq, freezeMessage(nextMessage));
        }
      }
      return updates;
    },
  });

  ctx.on('agent/pre-step', async ({ agent, signal }, next): Promise<PreStepDecision> => {
    const decision = await next();
    if (decision.kind === 'reject' || signal.aborted) return decision;

    const snapshot = ctx.canvas.snapshot(agent.session);
    const withoutSummaries = decision.messages.filter(
      (message) => message.role !== 'user' || message.source.kind !== SOURCE,
    );
    if (snapshot.nodeOrder.length === 0) {
      return withoutSummaries.length === decision.messages.length
        ? decision
        : { ...decision, messages: withoutSummaries };
    }

    const text = summaryText(renderCanonicalSceneSummary(snapshot, maxChars));
    const latest = decision.messages.at(-1);
    const alreadyCurrent = latest?.role === 'user'
      && latest.source.kind === SOURCE
      && latest.content.some((block) => block.type === 'text' && block.text === text);
    if (alreadyCurrent) return decision;

    return {
      ...decision,
      messages: [
        ...withoutSummaries,
        createUserMessage({
          content: [{ type: 'text', text }],
          source: { kind: SOURCE, form: 'snapshot', sections: [{ name: SOURCE, text }] },
        }),
      ],
    };
  }, { prepend: true });
}
