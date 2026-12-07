# Project Vishwakarma — System Design Specification

This document complements [architecture.md](./architecture.md), [design.md](./design.md), [purpose.md](./purpose.md), and [rules.md](./rules.md) with concrete data models, API boundaries, security controls, scaling budgets, and error-handling guarantees.

---

## 1. System Scope & Runtime Topology

Vishwakarma V1 is a **single-user** split-screen visual intelligence workbench composed of two decoupled processes:

1. **Frontend (`web/`, Next.js App Router + React + TypeScript):** Renders the Chocolate Truffle Material 3 split-screen shell (`WorkspaceShell.tsx`), executes sub-millisecond `@chenglou/pretext` text measurement and `elkjs`/`d3` layout geometry, and renders pure-SVG surfaces.
2. **Backend Brain (`harness/` + `plugins/vishwakarma-*`, DeepSeek Harness on Cordis):** Manages LLM provider routing, `update_canvas` tool execution, context compaction, durable append-only sessions, credentials, and specialist subagents.

> **Explicit V1 Scope Limits (per [AIM.md](./AIM.md)):** Multi-user CRDT collaboration, desktop native packaging, and offline `llama.cpp` / `Ollama` execution are deferred to V2.

---

## 2. State & Persistence Schema

Vishwakarma V1 intentionally uses **no external SQL/NoSQL database**. Canonical durability is delegated to DeepSeek Harness (`dsh`) session and deliverable logs, paired with an in-memory client store.

### 2.1 Backend Persistence (`dsh`, Phase 2+)
- **Session Log (`packages/session/`):** Append-only turn history storing conversation messages, tool invocations, and fork lineage for time-travel replay and branching.
- **Deliverable Snapshots (`packages/deliverables/`):** Each turn's validated `CanvasUpdate` payload and resulting scene snapshot are persisted as turn deliverables, enabling instant replay when clicking `TurnDiffPill` or header turn controls.
- **Credentials & Settings (`packages/credentials/`, `packages/settings/`):** Encrypted/isolated storage for user BYOK provider keys and default provider selection (`cordis.yml`).

### 2.2 Frontend Runtime State (`web/src/store/sceneStore.ts`, `web/src/types/scene.ts`)
- Powered by **Zustand + Immer** (`zustand`, `immer` in `web/package.json`) with canonical store `useSceneStore` and factory `createSceneStore(initialSurface?)`.
- Shared strict Zod + TS schema (`web/src/types/scene.ts`, zero `any`) defines `SurfaceType`, `NodeStatus`, `SceneNode`, `SceneNodeChanges` (omitting `.default()` so partial `update_node` patches never overwrite `kind`/`status`), `SceneEdge`, `SceneGroup`, `SceneAnnotation`, `SurfacePayload`, `ScenePatchOp`, `CanvasUpdate`, `MeasuredText`, `PositionedNode`, `PositionedGroup`, `RoutedEdge`, `SceneLayout`, `SceneSelection`, `SceneSnapshot`, and `createEmptySceneSnapshot`.
- Store state maintains `{ snapshot, history, activeTurnIndex, lastError, telemetry }` (`CordisStreamEvent` covers `tool_start`, `tool_end`, `subagent_spawn`, `subagent_done`, `deliverable_patch`), supporting atomic `applyCanvasUpdate`, `setMeasuredAndLayout`, `ingestCordisEvent`, `scrubToTurn`, `selectNode`, `hoverNode`, `focusNodes`, and `resetScene`.
- `web/src/engine/demoPatches.ts` exports `PHASE1_DEMO_STEPS` / `PHASE1_DEMO_SEQUENCE` (4-step interactive graph/annotation/cluster morph sequence) for local Phase 1 verification and `WorkspaceShell` / `CanvasStage` playback.

### 2.3 Browser Display Preferences & `dsh` Credentials (`web/src/lib/providers.ts`, `web/src/server/dshRuntime.ts`)
- `saveProviderConfig()` persists **display preferences only** (`providerId`, `baseUrl`, `modelId`, `unlimitedSvg` settings without `apiKey`) in `window.localStorage` under key `vishwakarma.provider.v1`, scrubbing legacy stored `apiKey` fields on load.
- Secret API keys stay strictly in tab memory until synced via `POST /api/dsh/provider` into `$DSH_HOME/.credentials.yaml` using `@deepseek-ai/dsh-credentials-local` (`LocalCredentialProvider`, `0600` file permissions).

---

## 3. APIs & Tool Contracts

### 3.1 Frontend ↔ `dsh` Next.js Server Bridge (`web/src/lib/dshClient.ts`, `web/src/app/api/dsh/*`)
- **Base URL:** `process.env.NEXT_PUBLIC_DSH_URL ?? '/api/dsh'`
- **`GET /api/dsh/health`** (`checkDshHealth()`):
  - Timeout: `AbortSignal.timeout(32_000)` (accommodating `DeepSeekHarness` `initializeTimeoutMs: 30_000` cold start).
  - Response: HTTP `2xx` maps to `{ connected: true, endpoint: '/api/dsh', providerId?, hasApiKey? }`; any failure or timeout degrades safely to `{ connected: false, endpoint, error? }`.
- **`GET /api/dsh/provider`** (`fetchDshProviderStatus()`) & **`POST /api/dsh/provider`** (`syncProviderToDsh(config)`):
  - `GET` runs outside `DshRuntimeManager`'s serialized harness queue (backed by mtime-cached `.credentials.yaml` inspection) and returns `{ preferences, configuredProviders, hasActiveApiKey }` without exposing secret keys.
  - `POST` accepts `{ providerId, baseUrl, apiKey, modelId }`, validated via `ProviderConfigSchema` + `assertSecureEndpoint` (HTTPS required for remote hosts; HTTP allowed only on `localhost`/`127.0.0.1`/`::1`), persists credentials to `$DSH_HOME/.credentials.yaml`, stores non-secret preferences in `$DSH_HOME/provider.json`, resets the cached harness subprocess, and returns `{ synced: true, preferences, configuredProviders, hasActiveApiKey }` (or `400` `{ synced: false, error }`).
- **`POST /api/dsh/models`** (`fetchDshModels()`):
  - Accepts `{ providerId, baseUrl, apiKey? }` (never leaks keys in URL query strings), validates endpoints via `assertSecureEndpoint`, uses either the draft `apiKey` or the saved credential from `$DSH_HOME/.credentials.yaml` (`readSavedApiKey`), queries `${baseUrl}/models` (`providerModels.ts`) with protocol-appropriate headers (`x-api-key` + `anthropic-version` for Anthropic, `Authorization: Bearer` for OpenAI-compatible providers, 10s timeout, 4 MiB limit), and returns `{ ok, models, error? }` for `ModelSelectMenu.tsx`.
- **`GET /api/dsh/sessions`** (`fetchDshSessions()`):
  - Runs outside the serialized harness queue, reading persisted session snapshots via `DshRuntimeManager.listSessions()` (`ctx.sessionPersistence.list()`, filtering out `subagent` origins) and returns up to 25 `{ id, updatedAt }` summaries sorted newest-first for the Tethered Chat session switcher.
- **`POST /api/dsh/run`** (`streamDshPrompt({ prompt, sessionId }, signal)`):
  - Streams `DshEvent` SSE frames (`assistant_delta`, `assistant_message`, `reasoning_delta`, `reasoning_message`, `tool_start`, `tool_end`, `subagent_spawn`, `subagent_done`, `deliverable_patch`, `usage`, `run_complete`, `run_error`), supporting CRLF/LF SSE framing in `dshClient.ts`.
  - Propagates both browser `AbortSignal` (`request.signal`) and stream `cancel()` to `DshRuntimeManager.runPrompt(..., signal)`, closing and discarding the active `DeepSeekHarness` subprocess cleanly.

### 3.2 Streaming & Telemetry Channel (`web/src/server/dshRuntime.ts`, `web/src/server/notifications.ts`)
- `DshRuntimeManager` launches `DeepSeekHarness` (`profile: 'sdk'`) with a generated `$DSH_HOME/vishwakarma.cordis.yml` inserting Vishwakarma plugins (`vishwakarma-providers`, `vishwakarma-canvas`, `vishwakarma-context`, `vishwakarma-surfaces`, `vishwakarma-subagents`, `vishwakarma-grounded`, `vishwakarma-creator`, `vishwakarma-unlimited-svg`).
- `projectNotification()` translates SDK notifications (`subagent.started`, `subagent.finished`, `session.event` for text/reasoning deltas, `usage`, `tool/call` with input preview, `tool/result` with output/error, `canvas/updated`, `assistant/message`, and error notifications) into `DshEvent` records validated by `DshEventSchema` (`web/src/lib/dshEvents.ts`).
- `WorkspaceShell.tsx` renders live streaming traces via `AgentTracePanel.tsx`, Markdown + inline `[Node Chips]` via `ChatMessageContent.tsx`, isolated draft/keyboard `/` shortcut input via `ChatComposer.tsx` + `SlashCommandMenu.tsx`, 3-state `dshStatus` (`connecting` / `connected` / `standby` + `Reconnect`), and per-branch chat transcript + canvas history isolation via `web/src/lib/branchTranscripts.ts`.
- `sceneStore.ingestCordisEvent()` updates live canvas telemetry (`activeTool`, `activeSubagents`), returns `ApplyCanvasUpdateResult` (`diffSummary`) for `TurnDiffPill` rendering in `WorkspaceShell.tsx`, and `clearTelemetry()` resets transient indicators when runs finish or abort.
- **Bidirectional Canvas-to-`dsh` Sync (`rules.md` §6, Phase 3–4):** Manual canvas interactions (node edits, simulation slider changes, timeline milestone toggles) synchronize back to `dsh` via `formatManualEditsForPrompt` on the next prompt.

### 3.3 `update_canvas` Tool Contract (`plugins/vishwakarma-canvas/src/index.ts`, `tool.ts`, `tool-parameters.ts`)
- **Implemented Phase 2 Contract:**
  - `CanvasService` registers `update_canvas` (`environment: 'independent'`) on `ctx.tools`, reads `ctx.agents.turnBoundaryOf(session)` to require an open turn, reduces patches via `reduceCanvasUpdate()`, appends durable `'canvas/updated'` events (`deliverableId: canvas:<sessionId>:<seq>`), and emits `'canvas/surface-changed'` so `plugins/vishwakarma-surfaces` swaps the active `SKILL.md`.
  - Validates full `CanvasUpdateSchema` (`web/src/types/scene.ts`): `switch_surface` across all 8 surfaces with optional `carryOverIds` + `payload`, and `patch_scene` (`add_node`, `update_node`, `remove_node`, `add_edge`, `group_nodes`, `add_annotation`, `focus`).

### 3.4 On-Demand `baidu/Unlimited-SVG` Proxy & Health Routes
- **`POST /api/unlimited-svg/health` (`web/src/app/api/unlimited-svg/health/route.ts`):**
  - Validates `{ endpoint, apiKey? }` (`http://` / `https://`) via `HttpEndpointSchema`, fetches `${endpoint.replace(/\/+$/, '')}/models` with a `4000ms` timeout, and returns `{ ok, models, error? }`.
- **`POST /api/unlimited-svg` (`web/src/app/api/unlimited-svg/route.ts`):**
  - Validates `{ preparedImageDataUrl, endpoint, apiKey?, imageMode, model? }` via `zod`, forwards `request.signal` and stream cancellation to abort upstream Kaggle GPU generation immediately, posts `<image> SVG:` to `/chat/completions` (`temperature: 0.1` for `diagram`, `0.6` for `photo`, `max_tokens: 16384`), pipes SSE directly back to the browser (zero CORS), and returns `503` JSON when the tunnel is offline or unreachable.
- **DOMPurify Sanitization & Compact Manifest (`web/src/lib/unlimitedSvgCore.ts`, `web/src/lib/unlimitedSvgPrep.ts`, `plugins/vishwakarma-unlimited-svg/src/index.ts`):**
  - Sanitizes streamed SVG with `DOMPurify.sanitize(svgMarkup, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_ATTR: ['data-svg-id', 'viewBox', 'preserveAspectRatio'] })`, stripping `<script>`, `<foreignObject>`, inline event handlers, and `javascript:` URIs.
  - Tags top-level `<g>` and vector shapes with `data-svg-id`, returning `{ html, layerIds, layerManifest }` where `layerManifest` (`{ viewBox, layers: [{ id, tag }] }`, max 60 layers) keeps raw 15,000-token SVG strings out of the primary chat LLM context while storing full SVG in `deliverables`.

---

## 4. Auth, Credentials & Multi-Provider Gateway

- **Auth Model:** Single-user BYOK local/hosted workbench. No multi-user accounts, OAuth session tables, or RBAC in V1.
- **Provider Gateway (`plugins/vishwakarma-providers/src/index.ts`):**
  - `V1_PROVIDER_PRESETS` defines adapters for `nvidia-nim` (`openai-compatible`), `openrouter` (`openai-compatible`), `openai` (`openai`), `anthropic` (`anthropic`), and `custom` (`openai-compatible`).
  - All outbound model requests execute inside `dsh` (`packages/llm/`) rather than the browser, avoiding CORS failures and keeping credentials off client network traces.
- **Provider Settings Sync (`ProviderSettingsModal.tsx`):**
  - `ProviderSettingsModal` refreshes `draft` from hydrated `config` whenever `open` transitions `false -> true` (via `wasOpenRef`) and clears API keys from browser state once synced to `dsh`.

---

## 5. Scaling, Performance & Token Budgets

| Layer | Target Budget | Mechanism |
| :--- | :--- | :--- |
| **Text Measurement** | `< 1 ms` per scene pass | `@chenglou/pretext` (`1.0.0`, `web/src/engine/pretextMeasurer.ts`): `prepareWithSegments` cached (max 2048 entries), `layoutWithLines`, `layoutNextLine`, `measureEdgePill`, headless Node fallback; zero `<foreignObject>` |
| **Layout Solver** | Interactive (`< 16 ms` typical) | `web/src/engine/layoutSolver.ts`: imports `ELK` from `elkjs/lib/elk.bundled.js` + `line` / `curveBasis` from `d3`, flattens nested `SceneGroup` bounds, filters dangling edges |
| **Pure-SVG Primitives & Viewport** | `60–120 fps` | `SvgViewport.tsx` (`d3-zoom`, `<pattern id="vishwakarma-dot-grid">`, `flyTo`, `fitToContent`), `SvgNodeCard.tsx`, `SvgEdgeLayer.tsx` (`motion/react` springs `stiffness: 240, damping: 26`), `CanvasStage.tsx` |
| **LLM Visual Context** | `~250 tokens` per turn | `plugins/vishwakarma-context` `SessionMessageProjection` on `'canvas/updated'` strips historical raw patch JSON and `agent/pre-step` injects one canonical Scene Graph summary |
| **Router Prompt Size** | 1 active surface at a time | `plugins/vishwakarma-surfaces/*` loads only the active surface's `SKILL.md` + schema via `ctx.effect()` |
| **Visual Complexity** | `<= 12` ungrouped nodes | `Declutter Subagent` (`plugins/vishwakarma-subagents`) clusters dense graphs automatically (Phase 3) |

---

## 6. Security & Input Validation

1. **Strict Schema Gate (`zod`):** Every `update_canvas` payload from the LLM or `dsh` stream must pass `CanvasUpdateSchema.safeParse()` (no `any`) before mutating `sceneStore` or `deliverables`.
2. **No Raw LLM SVG or HTML Injection:** The LLM emits structured scene JSON only. Frontend renderers emit native React SVG elements (`<g>`, `<rect>`, `<path>`, `<text>`, `<tspan>`)—never `dangerouslySetInnerHTML` on LLM output and never `<foreignObject>`.
3. **Sandboxed Simulation Math:** Phase 3 Simulation formulas must evaluate strictly through `mathjs` scoped evaluation—never `eval()` or `new Function()`.
4. **Export Safety:** `WorkspaceShell.tsx` exports `#vishwakarma-canvas-svg` cleanly via `XMLSerializer` (pure SVG attributes/defs/dot-grid/cards/edges outside HTML HUD overlays; Phase 4 adds embedded font/style serialization in `svgExporter.ts`, with zero `<script>` or `<foreignObject>`).
5. **Secrets Hygiene:** `.env` and `.env.local` are excluded in `.gitignore`. API keys must never be printed in console logs or serialized into SVG/session deliverables.

---

## 7. Error Handling & Resilience

| Failure Scenario | Expected Handling |
| :--- | :--- |
| **`dsh` backend unreachable** | `checkDshHealth()` times out at `2000ms` and returns `{ connected: false }`; UI shows `dsh: standby` and continues local UI/canvas operation without throwing. |
| **Malformed AI `update_canvas` patch** | Zod validation rejects the malformed op, logs a structured non-fatal warning, preserves the previous valid `sceneStore` snapshot, and notifies the user/agent cleanly. |
| **Missing font metrics / headless Node** | `ensureFontsLoaded()` checks `document.fonts?.ready` and resolves immediately in SSR/Node; `pretextMeasurer.ts` uses real Pretext when canvas 2D `measureText` exists and falls back deterministically in headless Node/Vitest environments. |
| **Empty labels, oversized strings, or missing IDs** | `update_node` / `remove_node` on non-existent IDs no-op safely; `remove_node` cascades cleanup across edges, groups, annotations, selection, measured cache, and layout; `solveSceneLayout` filters dangling edges before `elkjs` runs. |
| **Async layout races & Turn 1 reset** | `CanvasStage.tsx` uses a monotonic async run version/cancellation guard plus `needsLayout` derivation (`!hasCompleteMeasuredAndLayout(snapshot)`) so stale layout promises never overwrite newer turns and synchronous Turn 1 resets re-solve cleanly. |
| **Surface switch / plugin reload** | All Cordis tools and hooks mount inside `ctx.effect()` / `ctx.on()` so teardown removes stale listeners and schemas cleanly. |
