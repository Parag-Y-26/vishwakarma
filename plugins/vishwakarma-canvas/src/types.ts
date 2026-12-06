import type { Session } from '@deepseek-ai/dsh-session';
import type { SurfaceType } from '../../../web/src/types/scene.ts';
import type { CanvasUpdatedEventData } from './scene.ts';
import type CanvasService from './index.ts';

/** Durable ignorable plugin record type written into dsh session logs for canvas updates. */
export const CANVAS_UPDATED_RECORD_TYPE = 'plugin:vishwakarma-canvas/updated' as const;

declare module '@deepseek-ai/cordis' {
  interface Context {
    canvas: CanvasService;
  }

  interface Events {
    /** The active surface changed after a validated canvas update committed. @mode emit */
    'canvas/surface-changed'(session: Session, surface: SurfaceType): void;
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    /** Complete post-update canvas state and the semantic patch that produced it. */
    'plugin:vishwakarma-canvas/updated': CanvasUpdatedEventData;
  }
}
