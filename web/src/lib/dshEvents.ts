import { z } from 'zod';

export const DshEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('assistant_message'),
    text: z.string(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('assistant_delta'),
    delta: z.string(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('reasoning_delta'),
    delta: z.string(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('reasoning_message'),
    text: z.string(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('tool_start'),
    toolName: z.string(),
    callId: z.string().optional(),
    input: z.string().optional(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('tool_end'),
    toolName: z.string(),
    callId: z.string().optional(),
    ok: z.boolean().optional(),
    output: z.string().optional(),
    error: z.string().optional(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('subagent_spawn'),
    agentId: z.string(),
    role: z.string().optional(),
    targetId: z.string().optional(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('subagent_done'),
    agentId: z.string(),
    summary: z.string().optional(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('deliverable_patch'),
    patch: z.unknown(),
    deliverableId: z.string().optional(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('usage'),
    inputTokens: z.number().nonnegative(),
    outputTokens: z.number().nonnegative(),
    reasoningTokens: z.number().nonnegative().optional(),
    totalTokens: z.number().nonnegative().optional(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('run_complete'),
    sessionId: z.string(),
    finalResponse: z.string(),
    finishReason: z.string().nullable(),
  }),
  z.object({
    type: z.literal('user_question'),
    requestId: z.string(),
    sessionId: z.string(),
    questions: z.array(
      z.object({
        id: z.string(),
        header: z.string().optional(),
        question: z.string(),
        options: z
          .array(
            z.object({
              label: z.string(),
              description: z.string().optional(),
            }),
          )
          .optional(),
        multiSelect: z.boolean().optional(),
      }),
    ),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('user_question_cancelled'),
    requestId: z.string(),
    timestamp: z.number().optional(),
  }),
  z.object({
    type: z.literal('run_error'),
    error: z.string(),
  }),
]);

export type DshEvent = z.infer<typeof DshEventSchema>;

export interface DshRunRequest {
  prompt: string;
  sessionId?: string;
}

export const DshRunRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(16_000),
  sessionId: z.string().min(1).max(200).optional(),
});
