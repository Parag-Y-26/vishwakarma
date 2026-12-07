import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials';
import { LocalCredentialProvider } from '@deepseek-ai/dsh-credentials-local';
import { DeepSeekHarness, type HarnessNotification, type RunResult, type SdkUserQuestionAnswer, type SdkUserQuestionRequest, type SdkUserQuestionResult } from '@deepseek-ai/dsh-sdk-client';
import { SessionId, SessionSeq } from '@deepseek-ai/dsh-session';
import { PersistedSessionDataService } from '@deepseek-ai/dsh-session-data-persisted';
import { SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence';
import * as sessionPersistenceJsonl from '@deepseek-ai/dsh-session-persistence-jsonl';
import { stringify } from 'yaml';
import { z } from 'zod';
import {
  getDefaultProviderConfig,
  PROVIDER_PRESETS,
  type ProviderId,
} from '../lib/providers';
import { DshRunRequestSchema, type DshEvent } from '../lib/dshEvents';
import { ForkSessionRequestSchema, type SessionBranch } from '../lib/sessionBranching';
import { projectNotification } from './notifications';
import {
  assertSecureEndpoint,
  discoverProviderModels,
  ModelDiscoveryRequestSchema,
  type DiscoveredProviderModel,
} from './providerModels';

const PROJECT_ROOT = process.env.VISHWAKARMA_ROOT
  ?? (basename(process.cwd()) === 'web' ? resolve(process.cwd(), '..') : process.cwd());
const HARNESS_ROOT = join(PROJECT_ROOT, 'harness');
const DSH_HOME = process.env.DSH_HOME ?? join(PROJECT_ROOT, '.dsh');
const PREFERENCES_PATH = join(DSH_HOME, 'provider.json');
const CREDENTIALS_PATH = join(DSH_HOME, '.credentials.yaml');
const RUNTIME_PATCH_PATH = join(DSH_HOME, 'vishwakarma.cordis.yml');

const VISHWAKARMA_PERSONA_PREFIX =
  'You are Vishwakarma, an interactive living-SVG visual canvas assistant powered by the {{model}} model. '
  + 'Whenever the user asks to create, draw, explain, compare, plan, or simulate a diagram, system, process, timeline, wireframe, or interactive model, ALWAYS render it on the live canvas by calling `update_canvas`. '
  + 'NEVER create standalone `.html`, `.svg`, or `.tsx` files on disk with `write`/`edit`, and NEVER run `pwsh`/shell commands to open files in a browser. '
  + 'SINGLE-SURFACE RULE: Auto-pick EXACTLY ONE best surface per user request and build the complete diagram in a single `update_canvas` (`action: "switch_surface"`) call. NEVER generate multiple competing graphs or switch between multiple surfaces for a single answer. '
  + 'Surface selection rules: '
  + '(1) Use `"graph"` for physical/chemical/industrial processes, workflows, pipelines, system architectures, and concept flows. '
  + '(2) Use `"simulation"` ONLY when the user asks for interactive sliders, adjustable inputs/variables, capacity/load modeling, or live formula outputs (provide `payload.nodes`, `payload.edges`, and `payload.config` with `title`, `unit`, `variables`, `formulas`, and `capacities`) — NEVER use `"simulation"` for plain process explanations. '
  + '(3) Use `"stepper"` ONLY for algorithm/code execution traces or data-structure state steps — NEVER use `"stepper"` for non-code industrial or biological processes. '
  + '(4) Use `"decision"` for option comparisons and trade-off matrices, `"timeline"` for chronological roadmaps/schedules, `"editorial"` for structured explainers, `"wireframe"` for UI mockups, and `"whiteboard"` for freeform brainstorming. '
  + 'If the user explicitly specifies a surface via `/graph <surface>`, use that surface when confirmed; if it clearly conflicts with their topic and is unconfirmed, say no politely, explain why another surface fits better, and ask if they still want to force it. '
  + 'SPATIAL CLARITY RULE: Check `sp` (spatial overlap/crowding diagnostics) in `<scene_graph>` whenever present. Only set `groupId` to an existing group ID from `groups` (never a node ID), keep edge labels concise (<=24 chars), and group crowded regions (>10 nodes) to prevent edge-label and node overlap. '
  + 'VISUAL RICHNESS RULE: Make diagrams visually engaging instead of plain text boxes by attaching `node.visual` on key nodes: use `{ type: "sticker", stickerId }` (`bauxite-ore`, `crusher`, `digester`, `clarifier`, `precipitator`, `rotary-kiln`, `electrolysis-cell`, `ingot`, `recycle`, `sun`, `leaf`, `beaker`, `bolt`, `server`, `database`), `{ type: "image", url }` (call `search_visual_media` first to get verified Wikimedia Commons URLs—never guess URLs), or `{ type: "svg", viewBox: "0 0 80 48", svg: "<path .../>" }` for bespoke mini vector illustrations.';

const ProviderConfigSchema = z.object({
  providerId: z.enum(['nvidia-nim', 'openrouter', 'openai', 'anthropic', 'custom']),
  baseUrl: z.string().url(),
  apiKey: z.string().trim().default(''),
  modelId: z.string().trim().min(1),
});

const ProviderPreferencesSchema = ProviderConfigSchema.omit({ apiKey: true });
type ProviderPreferences = z.infer<typeof ProviderPreferencesSchema>;
type EndpointProviderConfig = z.infer<typeof ProviderConfigSchema>;

const CREDENTIAL_REFS: Record<ProviderId, string> = {
  'nvidia-nim': 'NVIDIA_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  custom: 'CUSTOM_API_KEY',
};

function isEnoent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 'ENOENT';
}

function publicError(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Unknown dsh failure';
  return message.slice(0, 500);
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  await rename(temporary, path);
}

function defaultPreferences(): ProviderPreferences {
  const config = getDefaultProviderConfig();
  return {
    providerId: config.providerId,
    baseUrl: config.baseUrl,
    modelId: config.modelId,
  };
}

export interface DshHealth {
  connected: boolean;
  endpoint: string;
  providerId?: ProviderId;
  hasApiKey?: boolean;
  error?: string;
}

export interface DshProviderStatus {
  preferences: ProviderPreferences;
  configuredProviders: Record<ProviderId, boolean>;
  hasActiveApiKey: boolean;
}

export interface DshPersistedSessionSummary {
  id: string;
  updatedAt: number;
}

/** Raised when a requested persisted dsh session cannot be found in storage. */
export class DshSessionNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DshSessionNotFoundError';
  }
}

/** Owns the SDK child process, selected route, and credential writes for this server. */
export class DshRuntimeManager {
  private preferences: ProviderPreferences | undefined;
  private harness: DeepSeekHarness | undefined;
  private credentialsCache: { mtimeMs: number; status: Record<ProviderId, boolean> } | undefined;
  private readonly activeSessions = new Set<string>();
  private readonly pendingQuestions = new Map<string, (result: SdkUserQuestionResult) => void>();
  private activeRunEmit: ((event: DshEvent) => void) | undefined;
  private queue: Promise<void> = Promise.resolve();

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async ensurePreferences(): Promise<ProviderPreferences> {
    if (this.preferences) return this.preferences;
    try {
      const parsed = ProviderPreferencesSchema.safeParse(JSON.parse(await readFile(PREFERENCES_PATH, 'utf8')));
      this.preferences = parsed.success ? parsed.data : defaultPreferences();
    } catch (error) {
      if (!isEnoent(error)) {
        console.warn('[dshRuntime] Failed to load provider.json; using defaults:', publicError(error));
      }
      this.preferences = defaultPreferences();
    }
    return this.preferences;
  }

  private async withCredentialContext<T>(
    operation: (ctx: Context) => Promise<T>,
  ): Promise<T | undefined> {
    const ctx = new Context();
    const fiber = ctx.plugin(LocalCredentialProvider, {
      path: CREDENTIALS_PATH,
      watch: false,
    });
    try {
      await fiber;
      return await operation(ctx);
    } catch (error) {
      if (!isEnoent(error)) {
        console.warn('[dshRuntime] Failed to inspect credentials:', publicError(error));
      }
      return undefined;
    } finally {
      await fiber.dispose().catch(() => undefined);
    }
  }

  private async readConfiguredProviders(): Promise<Record<ProviderId, boolean>> {
    const fileMtime = await stat(CREDENTIALS_PATH)
      .then((info) => info.mtimeMs)
      .catch(() => -1);

    if (this.credentialsCache && this.credentialsCache.mtimeMs === fileMtime) {
      return { ...this.credentialsCache.status };
    }

    const status: Record<ProviderId, boolean> = {
      'nvidia-nim': false,
      openrouter: false,
      openai: false,
      anthropic: false,
      custom: false,
    };
    const loaded = await this.withCredentialContext(async (ctx) => {
      for (const preset of PROVIDER_PRESETS) {
        const raw = await resolveCredentialRef(ctx, credentialRef(CREDENTIAL_REFS[preset.id])).catch(() => undefined);
        status[preset.id] = typeof raw === 'string' && raw.trim().length > 0;
      }
      return true;
    });
    if (loaded) {
      this.credentialsCache = { mtimeMs: fileMtime, status: { ...status } };
    }
    return status;
  }

  private async readSavedApiKey(providerId: ProviderId): Promise<string | undefined> {
    return this.withCredentialContext(async (ctx) => {
      const raw = await resolveCredentialRef(ctx, credentialRef(CREDENTIAL_REFS[providerId])).catch(() => undefined);
      return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
    });
  }

  private async writeRuntimePatch(config: ProviderPreferences): Promise<void> {
    const providers = Object.fromEntries(PROVIDER_PRESETS.map((preset) => {
      const selected = preset.id === config.providerId;
      return [preset.id, {
        apiKeyEnv: CREDENTIAL_REFS[preset.id],
        baseURL: selected ? config.baseUrl : preset.defaultBaseUrl,
        models: selected
          ? [{ id: config.modelId, name: config.modelId }]
          : preset.id === 'custom'
            ? []
            : [{ id: preset.defaultModel, name: preset.defaultModel }],
      }];
    }));
    const rows = [
      { id: 'llm-pi-ai', disabled: true },
      { id: 'system-prompt', config: { personaPrefix: VISHWAKARMA_PERSONA_PREFIX } },
      { id: 'skill-filesystem', config: { includeDefaultRoots: false } },
      { id: 'agent-default-model', config: { provider: config.providerId, model: config.modelId } },
      {
        insert: [
          {
            id: 'vishwakarma-providers',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-providers/src/index.ts'),
            config: { providers },
          },
          {
            id: 'vishwakarma-canvas',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-canvas/src/index.ts'),
            config: { autoSelectSurface: true, defaultSurface: 'graph', summaryMaxChars: 1000 },
          },
          {
            id: 'vishwakarma-context',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-context/src/index.ts'),
            config: { summaryMaxChars: 1000 },
          },
          {
            id: 'vishwakarma-surfaces',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-surfaces/src/index.ts'),
            config: { defaultSurface: 'graph' },
          },
          {
            id: 'vishwakarma-unlimited-svg',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-unlimited-svg/src/index.ts'),
            config: { enabled: true, activateOnImageOnly: true },
          },
          {
            id: 'vishwakarma-subagents',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-subagents/src/index.ts'),
            config: { provider: 'spawn', autoDeclutterThreshold: 12 },
          },
          {
            id: 'lsp',
            name: join(HARNESS_ROOT, 'packages/lsp/lsp/lib/index.js'),
          },
          {
            id: 'tool-lsp',
            name: join(HARNESS_ROOT, 'packages/lsp/tool-lsp/lib/index.js'),
          },
          {
            id: 'vishwakarma-grounded',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-grounded/src/index.ts'),
            config: { registerBuiltinTypeScriptLsp: true, defaultMaxBlueprintNodes: 18 },
          },
          {
            id: 'vishwakarma-creator',
            name: join(PROJECT_ROOT, 'plugins/vishwakarma-creator/src/index.ts'),
          },
        ],
      },
    ];
    await mkdir(DSH_HOME, { recursive: true });
    await writeFile(RUNTIME_PATCH_PATH, stringify(rows), { mode: 0o600 });
  }

  private async getHarness(): Promise<DeepSeekHarness> {
    if (this.harness) return this.harness;
    const config = await this.ensurePreferences();
    await this.writeRuntimePatch(config);
    this.harness = new DeepSeekHarness({
      dshBin: join(HARNESS_ROOT, 'apps/cli/lib/bin.js'),
      dshHome: DSH_HOME,
      processCwd: PROJECT_ROOT,
      cwd: PROJECT_ROOT,
      profile: 'sdk',
      patches: [RUNTIME_PATCH_PATH],
      provider: config.providerId,
      model: config.modelId,
      initializeTimeoutMs: 30_000,
      onUserQuestion: (request: SdkUserQuestionRequest, { signal }) =>
        this.handleUserQuestion(request, signal),
    });
    return this.harness;
  }

  private handleUserQuestion(
    request: SdkUserQuestionRequest,
    signal: AbortSignal,
  ): Promise<SdkUserQuestionResult> {
    if (signal.aborted || !this.activeRunEmit) {
      return Promise.resolve({ cancelled: true });
    }
    return new Promise<SdkUserQuestionResult>((resolve) => {
      const timeoutHandle = setTimeout(() => {
        this.activeRunEmit?.({
          type: 'user_question_cancelled',
          requestId: request.requestId,
          timestamp: Date.now(),
        });
        finish({ cancelled: true });
      }, 300_000);
      const cleanup = () => {
        clearTimeout(timeoutHandle);
        this.pendingQuestions.delete(request.requestId);
        signal.removeEventListener('abort', onAbort);
      };
      const finish = (result: SdkUserQuestionResult) => {
        cleanup();
        resolve(result);
      };
      const onAbort = () => {
        this.activeRunEmit?.({
          type: 'user_question_cancelled',
          requestId: request.requestId,
          timestamp: Date.now(),
        });
        finish({ cancelled: true });
      };
      this.pendingQuestions.set(request.requestId, finish);
      signal.addEventListener('abort', onAbort, { once: true });
      this.activeRunEmit?.({
        type: 'user_question',
        requestId: request.requestId,
        sessionId: request.sessionId,
        questions: request.questions.map((q) => ({
          id: q.id,
          ...(q.header ? { header: q.header } : {}),
          question: q.question,
          ...(q.options
            ? {
                options: q.options.map((opt) => ({
                  label: opt.label,
                  ...(opt.description ? { description: opt.description } : {}),
                })),
              }
            : {}),
          ...(q.multiSelect !== undefined ? { multiSelect: q.multiSelect } : {}),
        })),
        timestamp: Date.now(),
      });
    });
  }

  /** Resolves a pending `tool-ask-user` prompt with the user's selected/typed answers. */
  answerUserQuestion(requestId: string, answer: SdkUserQuestionAnswer): boolean {
    const resolver = this.pendingQuestions.get(requestId);
    if (!resolver) return false;
    resolver(answer);
    return true;
  }

  /** Cancels a pending `tool-ask-user` prompt when the user dismisses it in chat. */
  cancelUserQuestion(requestId: string): boolean {
    const resolver = this.pendingQuestions.get(requestId);
    if (!resolver) return false;
    resolver({ cancelled: true });
    return true;
  }

  private async closeHarness(): Promise<void> {
    const current = this.harness;
    this.activeSessions.clear();
    for (const resolver of this.pendingQuestions.values()) {
      resolver({ cancelled: true });
    }
    this.pendingQuestions.clear();
    if (!current) return;
    this.harness = undefined;
    await current.close();
  }

  private async withPersistedSessionData<T>(
    operation: (ctx: Context) => Promise<T>,
  ): Promise<T> {
    const sessionsRoot = join(DSH_HOME, 'sessions');
    await mkdir(sessionsRoot, { recursive: true });
    const ctx = new Context();
    const persistenceFiber = ctx.plugin(sessionPersistenceJsonl, {
      root: sessionsRoot,
      compression: 'zstd',
    });
    const dataFiber = ctx.plugin(PersistedSessionDataService);
    try {
      await persistenceFiber;
      await dataFiber;
      return await operation(ctx);
    } finally {
      await dataFiber.dispose().catch(() => undefined);
      await persistenceFiber.dispose().catch(() => undefined);
    }
  }

  private async hasPersistedSession(sessionId: string): Promise<boolean> {
    return this.withPersistedSessionData(async (ctx) => {
      try {
        const snapshot = await ctx.sessionPersistence.stat(SessionId(sessionId));
        return snapshot !== undefined;
      } catch {
        return false;
      }
    });
  }

  /** Read-only session listing runs outside the harness queue so UI stays responsive mid-stream. */
  async listSessions(): Promise<DshPersistedSessionSummary[]> {
    const sessionsRoot = join(DSH_HOME, 'sessions');
    const rootInfo = await stat(sessionsRoot).catch(() => null);
    if (!rootInfo?.isDirectory()) return [];

    try {
      return await this.withPersistedSessionData(async (ctx) => {
        const snapshots = await ctx.sessionPersistence.list();
        const summaries: DshPersistedSessionSummary[] = [];
        for (const snapshot of snapshots) {
          if (snapshot.header.origin === 'subagent') continue;
          const artifactPath = snapshot.location?.path;
          const artifactStat = artifactPath
            ? await stat(artifactPath).catch(() => null)
            : null;
          const updatedAt = artifactStat
            ? Math.round(artifactStat.mtimeMs)
            : Math.round(snapshot.header.createdAt);
          summaries.push({ id: snapshot.header.id, updatedAt });
        }
        return summaries
          .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
          .slice(0, 25);
      });
    } catch (error) {
      if (!isEnoent(error)) {
        console.warn('[dshRuntime] Failed to list sessions:', publicError(error));
      }
      return [];
    }
  }

  async listModels(input: unknown, signal?: AbortSignal): Promise<DiscoveredProviderModel[]> {
    const request = ModelDiscoveryRequestSchema.parse(input);
    assertSecureEndpoint(request.baseUrl);
    const apiKey = request.apiKey && request.apiKey.length > 0
      ? request.apiKey
      : await this.readSavedApiKey(request.providerId);
    return discoverProviderModels({
      providerId: request.providerId,
      baseUrl: request.baseUrl,
      apiKey,
      signal,
    });
  }

  /** Returns the active provider endpoint, model, and saved API key for server-side media routes. */
  async getActiveProviderConnection(): Promise<{
    providerId: ProviderId;
    baseUrl: string;
    modelId: string;
    apiKey?: string;
  }> {
    const preferences = await this.ensurePreferences();
    const apiKey = await this.readSavedApiKey(preferences.providerId);
    return {
      providerId: preferences.providerId,
      baseUrl: preferences.baseUrl,
      modelId: preferences.modelId,
      ...(apiKey ? { apiKey } : {}),
    };
  }

  /** Read-only provider status runs outside the harness queue so settings open instantly mid-stream. */
  async getProviderStatus(): Promise<DshProviderStatus> {
    const preferences = await this.ensurePreferences();
    const configuredProviders = await this.readConfiguredProviders();
    return {
      preferences,
      configuredProviders,
      hasActiveApiKey: configuredProviders[preferences.providerId] ?? false,
    };
  }

  health(): Promise<DshHealth> {
    return this.serialize(async () => {
      try {
        const preferences = await this.ensurePreferences();
        const harness = await this.getHarness();
        await harness.start();
        const configuredProviders = await this.readConfiguredProviders();
        return {
          connected: true,
          endpoint: '/api/dsh',
          providerId: preferences.providerId,
          hasApiKey: configuredProviders[preferences.providerId] ?? false,
        };
      } catch (error) {
        return { connected: false, endpoint: '/api/dsh', error: publicError(error) };
      }
    });
  }

  configure(input: unknown): Promise<{
    synced: true;
    preferences: ProviderPreferences;
    configuredProviders: Record<ProviderId, boolean>;
    hasActiveApiKey: boolean;
  }> {
    return this.serialize(async () => {
      const config = ProviderConfigSchema.parse(input);
      assertSecureEndpoint(config.baseUrl);
      await mkdir(DSH_HOME, { recursive: true });
      const ctx = new Context();
      const fiber = ctx.plugin(LocalCredentialProvider, {
        path: CREDENTIALS_PATH,
        watch: false,
      });
      try {
        await fiber;
        if (config.apiKey.length > 0) {
          await ctx.credentials.set(credentialRef(CREDENTIAL_REFS[config.providerId]), config.apiKey);
        }
      } finally {
        await fiber.dispose();
      }

      const preferences = ProviderPreferencesSchema.parse(config);
      await writeJsonAtomic(PREFERENCES_PATH, preferences);
      await this.closeHarness();
      this.preferences = preferences;
      this.credentialsCache = undefined;
      const configuredProviders = await this.readConfiguredProviders();
      return {
        synced: true,
        preferences,
        configuredProviders,
        hasActiveApiKey: configuredProviders[preferences.providerId] ?? false,
      };
    });
  }

  private abortReason(signal: AbortSignal): unknown {
    return signal.reason !== undefined ? signal.reason : new Error('dsh run aborted');
  }

  runPrompt(
    input: unknown,
    emit: (event: DshEvent) => void,
    signal?: AbortSignal,
  ): Promise<RunResult> {
    if (signal?.aborted) return Promise.reject(this.abortReason(signal));
    return this.serialize(async () => {
      if (signal?.aborted) throw this.abortReason(signal);
      const request = DshRunRequestSchema.parse(input);
      let aborted = false;
      const onAbort = () => {
        aborted = true;
        void this.closeHarness().catch(() => undefined);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.activeRunEmit = emit;
      try {
        const harness = await this.getHarness();
        if (aborted || signal?.aborted) throw this.abortReason(signal!);
        if (request.sessionId && !this.activeSessions.has(request.sessionId)) {
          if (await this.hasPersistedSession(request.sessionId)) {
            await harness.resumeSession(request.sessionId);
          }
          this.activeSessions.add(request.sessionId);
        }
        if (aborted || signal?.aborted) throw this.abortReason(signal!);
        const toolNames = new Map<string, string>();
        let lastProjectedError: string | undefined;
        const result = await harness.run(request.prompt, {
          sessionId: request.sessionId,
          onNotification: (notification: HarnessNotification) => {
            if (aborted || signal?.aborted) return;
            for (const event of projectNotification(notification, toolNames)) {
              if (event.type === 'run_error') {
                lastProjectedError = event.error;
              }
              emit(event);
            }
          },
        });
        this.activeSessions.add(result.sessionId);
        if (aborted || signal?.aborted) throw this.abortReason(signal!);
        if (lastProjectedError) {
          return result;
        }
        const trimmedResponse = result.finalResponse.trim();
        const failedFinish =
          result.finishReason === 'error' ||
          (!trimmedResponse &&
            result.finishReason !== 'completed' &&
            result.finishReason !== 'stop' &&
            result.finishReason !== 'tool-calls');
        if (failedFinish) {
          emit({
            type: 'run_error',
            error: `Provider turn failed (finishReason: ${String(result.finishReason)}). Check your API key, model ID, and server logs.`,
          });
          return result;
        }
        emit({
          type: 'run_complete',
          sessionId: result.sessionId,
          finalResponse: result.finalResponse,
          finishReason: result.finishReason,
        });
        return result;
      } finally {
        this.activeRunEmit = undefined;
        signal?.removeEventListener('abort', onAbort);
      }
    });
  }

  /**
   * Fork a persisted dsh session at a specific UI turn boundary using `dsh` session persistence.
   */
  forkSession(input: unknown): Promise<{ ok: true; branch: SessionBranch }> {
    return this.serialize(async () => {
      const request = ForkSessionRequestSchema.parse(input);
      const branchId = `session-${randomUUID().replaceAll('-', '')}`;
      const createdAt = Date.now();
      const label = request.label ?? `Fork @ Turn ${request.turnIndex}`;

      await this.withPersistedSessionData(async (ctx) => {
        let parentData;
        try {
          parentData = await ctx.sessionData.open(SessionId(request.sessionId), { mode: 'read' });
        } catch (error) {
          if (error instanceof SessionPersistenceNotFoundError) {
            throw new DshSessionNotFoundError(
              `Session "${request.sessionId}" is not persisted in dsh storage`,
            );
          }
          throw error;
        }

        const events = parentData.snapshotEvents();
        if (events.length === 0) {
          throw new DshSessionNotFoundError(
            `Session "${request.sessionId}" has no committed events to fork`,
          );
        }

        const turnEnds = events.filter((event) => event.type === 'turn/end');
        const boundarySeq =
          request.turnIndex === 0
            ? events[0]!.seq
            : turnEnds.length > 0
              ? turnEnds[Math.min(request.turnIndex - 1, turnEnds.length - 1)]!.seq
              : events[events.length - 1]!.seq;

        const childData = await parentData.fork(SessionId(branchId), {
          at: SessionSeq(boundarySeq),
          meta: {
            parentSession: SessionId(request.sessionId),
            origin: 'side',
          },
        });
        await childData.close();
      });

      return {
        ok: true,
        branch: {
          id: branchId,
          label,
          parentSessionId: request.sessionId,
          forkedAtTurn: request.turnIndex,
          createdAt,
        },
      };
    });
  }

  close(): Promise<void> {
    return this.serialize(() => this.closeHarness());
  }
}

const globalForDsh = globalThis as typeof globalThis & {
  __vishwakarmaDshRuntime?: DshRuntimeManager;
};

export const dshRuntime =
  globalForDsh.__vishwakarmaDshRuntime ??= new DshRuntimeManager();
