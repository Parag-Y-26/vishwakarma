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

function normalizeModelArgs(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const record = { ...(raw as Record<string, unknown>) };
  for (const key of ['payload', 'ops'] as const) {
    const value = record[key];
    if (typeof value === 'string') {
      try {
        record[key] = JSON.parse(value);
      } catch {
        // Leave as-is so Zod reports the validation error clearly.
      }
    }
  }
  return record;
}

/** Create the strict semantic update_canvas tool bound to one CanvasService. */
export function createUpdateCanvasTool(host: CanvasToolHost): ToolDefinition {
  return {
    name: 'update_canvas',
    environment: 'independent',
    description:
      'PRIMARY VISUAL OUTPUT TOOL: Render and update the living SVG canvas with semantic scene operations (never raw SVG markup, coordinates, or standalone .html files on disk). '
      + 'Use action="switch_surface" to pick the best surface: "simulation" for interactive sliders/variables/mathjs formulas (with payload.config.variables, formulas, capacities, title, unit), "graph" for diagrams/flows, "stepper" for step-by-step walkthroughs, "decision" for trade-offs, "timeline" for schedules, "editorial" for explainers, "wireframe" for UI mockups, or "whiteboard" for sketches. '
      + 'Use action="patch_scene" for incremental edits, and preserve entity ids with carryOverIds when switching surfaces.',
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
      const parsed = CanvasUpdateSchema.safeParse(normalizeModelArgs(args));
      if (!parsed.success) throw new ToolArgsError(validationMessage(parsed.error));
      if (parsed.data.action === 'switch_surface' && !host.autoSelectSurface()) {
        throw new ToolArgsError(['automatic surface selection is disabled for this composition']);
      }
      return host.commit(exec.agent, exec.callId, parsed.data);
    },
    presentCall: () => ({ card: 'generic', title: 'Update living canvas', kind: 'edit' }),
  };
}
