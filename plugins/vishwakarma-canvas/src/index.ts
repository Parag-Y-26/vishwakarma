import { Service, type Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session } from '@deepseek-ai/dsh-session';
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store';
import type { SurfaceType } from '../../../web/src/types/scene.ts';
import { CANVAS_UPDATED_RECORD_TYPE } from './types.ts';
import {
  createEmptySceneSnapshot,
  reduceCanvasUpdate,
  type CanvasUpdate,
  type CanvasUpdatedEventData,
  type SceneSnapshot,
} from './scene.ts';
import { createSearchVisualMediaTool } from './media-tool.ts';
import { createUpdateCanvasTool, type UpdateCanvasResult } from './tool.ts';

const SURFACES = [
  'graph',
  'simulation',
  'editorial',
  'stepper',
  'decision',
  'wireframe',
  'timeline',
  'whiteboard',
] as const;

/** Canvas plugin configuration. */
export interface Config {
  autoSelectSurface?: boolean;
  defaultSurface?: SurfaceType;
  summaryMaxChars?: number;
}

interface ResolvedConfig {
  autoSelectSurface: boolean;
  defaultSurface: SurfaceType;
  summaryMaxChars: number;
}

/** Owns canonical scene state, the update_canvas tool, and durable canvas deliverables. */
export default class CanvasService extends Service {
  static inject = ['tools', 'agents'];

  static Config: z<Config> = z.object({
    autoSelectSurface: z.boolean().default(true),
    defaultSurface: z.union(SURFACES).default('graph'),
    summaryMaxChars: z.number().default(1000),
  });

  private readonly config: ResolvedConfig;

  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'canvas');
    this.config = {
      autoSelectSurface: config.autoSelectSurface ?? true,
      defaultSurface: config.defaultSurface ?? 'graph',
      summaryMaxChars: config.summaryMaxChars ?? 1000,
    };
    if (!Number.isSafeInteger(this.config.summaryMaxChars) || this.config.summaryMaxChars < 2) {
      throw new RangeError('canvas summaryMaxChars must be an integer of at least 2');
    }
  }

  async* [Service.init](): AsyncGenerator<() => void, void, void> {
    yield this.ctx.tools.register(createUpdateCanvasTool({
      autoSelectSurface: () => this.config.autoSelectSurface,
      snapshot: (session) => this.snapshot(session),
      commit: (agent, callId, update) => this.commit(agent, callId, update),
    }));
    yield this.ctx.tools.register(createSearchVisualMediaTool());
  }

  /** Fold the Session's durable canvas events without retaining another scene copy. */
  snapshot(session: Session): SceneSnapshot {
    const events = session.snapshotEvents();
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      const eventType: string | undefined = event?.type;
      if (eventType === CANVAS_UPDATED_RECORD_TYPE || eventType === 'canvas/updated') {
        const data = event?.data as Partial<CanvasUpdatedEventData> | undefined;
        if (data?.snapshot) return data.snapshot;
      }
    }
    return createEmptySceneSnapshot(this.config.defaultSurface);
  }

  /** Validate and persist one update, then notify surface plugins after commit. */
  commit(agent: Agent, callId: string, update: CanvasUpdate): UpdateCanvasResult {
    const session = agent.session;
    const boundary = this.ctx.agents.turnBoundaryOf(session);
    if (boundary.openTurnStartSeq === null) {
      throw new Error('update_canvas requires an open turn');
    }
    const previous = this.snapshot(session);
    const snapshot = reduceCanvasUpdate(previous, update);
    const seq = appendPluginRecord(session, CANVAS_UPDATED_RECORD_TYPE, {
      turn: boundary.lastTurn,
      callId,
      patch: update,
      snapshot,
    });
    this.ctx.emit('canvas/surface-changed', session, snapshot.activeSurface);
    return {
      accepted: true,
      action: update.action,
      surface: snapshot.activeSurface,
      turn: boundary.lastTurn,
      nodeCount: snapshot.nodeOrder.length,
      edgeCount: snapshot.edgeOrder.length,
      deliverableId: `canvas:${session.id}:${String(seq)}`,
    };
  }
}
