import { ToolArgsError, ToolContextUnavailableError, type ToolDefinition } from '@deepseek-ai/dsh-tools';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session } from '@deepseek-ai/dsh-session';
import { z } from 'zod';
import { CANVAS_UPDATE_TOOL_PARAMETERS } from './tool-parameters.ts';
import { CanvasUpdateSchema, type CanvasUpdate, type SceneSnapshot } from './scene.ts';

const UpdateCanvasResultSchema = z.object({
  accepted: z.literal(true),
  action: z.enum(['switch_surface', 'patch_scene']),
  surface: z.string(),
  turn: z.number().int().nonnegative(),
  nodeCount: z.number().int().nonnegative(),
  edgeCount: z.number().int().nonnegative(),
  deliverableId: z.string().min(1),
});

const UpdateCanvasOutputSchema: ToolDefinition['output']['schema'] = {
  type: 'object',
  additionalProperties: false,
  properties: {
    accepted: { type: 'boolean' },
    action: { type: 'string' },
    surface: { type: 'string' },
    turn: { type: 'integer' },
    nodeCount: { type: 'integer' },
    edgeCount: { type: 'integer' },
    deliverableId: { type: 'string' },
  },
  required: ['accepted', 'action', 'surface', 'turn', 'nodeCount', 'edgeCount', 'deliverableId'],
};

export interface UpdateCanvasResult {
  accepted: true;
  action: 'switch_surface' | 'patch_scene';
  surface: string;
  turn: number;
  nodeCount: number;
  edgeCount: number;
  deliverableId: string;
}

export interface CanvasToolHost {
  autoSelectSurface(): boolean;
  snapshot(session: Session): SceneSnapshot;
  commit(agent: Agent, callId: string, update: CanvasUpdate): UpdateCanvasResult;
}

function validationMessage(error: z.ZodError): string[] {
  return error.issues.slice(0, 6).map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : 'update';
    return `${path}: ${issue.message}`;
  });
}

/** Create the strict semantic update_canvas tool bound to one CanvasService. */
export function createUpdateCanvasTool(host: CanvasToolHost): ToolDefinition {
  return {
    name: 'update_canvas',
    environment: 'independent',
    description:
      'Update the living SVG canvas with semantic scene operations, never SVG markup or coordinates. '
      + 'Choose the surface that best matches the user intent, preserve entity ids with carryOverIds when changing surfaces, and use patch_scene for incremental edits. '
      + 'Follow the active surface skill for payload conventions. Full patches are persisted; the result contains counts only.',
    parameters: CANVAS_UPDATE_TOOL_PARAMETERS,
    output: {
      schema: UpdateCanvasOutputSchema,
      render: (_args, value) => {
        const parsed = UpdateCanvasResultSchema.safeParse(value);
        if (!parsed.success) return [{ type: 'text', text: 'Canvas update result was invalid.' }];
        const result = parsed.data;
        return [{
          type: 'text',
          text: `Canvas ${result.action} accepted on ${result.surface} (turn ${result.turn}): ${result.nodeCount} nodes, ${result.edgeCount} edges. Deliverable ${result.deliverableId}.`,
        }];
      },
      presentationMeta: (_args, value) => value,
    },
    async execute(args, exec) {
      if (!exec.agent) throw new ToolContextUnavailableError('update_canvas requires an agent Session');
      const parsed = CanvasUpdateSchema.safeParse(args);
      if (!parsed.success) throw new ToolArgsError(validationMessage(parsed.error));
      if (parsed.data.action === 'switch_surface' && !host.autoSelectSurface()) {
        throw new ToolArgsError(['automatic surface selection is disabled for this composition']);
      }
      return host.commit(exec.agent, exec.callId, parsed.data);
    },
    presentCall: () => ({ card: 'generic', title: 'Update living canvas', kind: 'edit' }),
  };
}
