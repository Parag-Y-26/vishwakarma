# Project Vishwakarma — Architectural & Engineering Decisions

Chronological record of major technical decisions, rationale, and implications for Vishwakarma.

---

## ADR-001 — Build on Pinned DeepSeek Harness (`dsh`) via Isolated Cordis Plugins
- **Date:** 2026-12-05
- **Status:** Accepted
- **Decision:** Pin `deepseek-ai/deepseek-harness` at release `0.2.3-alpha.4` (commit `da0d9842537f4ce472691d53ad9467eaa5a0b0a8` in `harness.lock.json`, cloned via `scripts/setup-harness.sh` into gitignored `harness/`) and isolate all Vishwakarma backend behavior inside `plugins/vishwakarma-*` configured through `cordis.yml`.
- **Why:** Reuses `dsh` durable sessions (`packages/session/`), turn deliverables (`packages/deliverables/`), context compaction (`packages/compaction/`), credentials (`packages/credentials/`), MCP/LSP/FS grounding, and subagents (`packages/subagent/`) without risking merge conflicts when upgrading upstream developer-preview `dsh` releases.
- **Consequences:** All plugin effects must mount via `ctx.effect()` / `ctx.on()`; upstream `harness/` source must never be edited directly.

## ADR-002 — Measurement-First Pure-SVG Engine (`@chenglou/pretext` + `elkjs`/`d3`, Zero `<foreignObject>`)
- **Date:** 2026-12-05
- **Status:** Accepted
- **Decision:** Measure all multiline node labels and editorial copy in pure JavaScript using `@chenglou/pretext` (`prepareWithSegments`, `layoutWithLines`, `layoutNextLine`) prior to running deterministic layout (`elkjs`, `d3-force`, `d3-scale`), and render strictly native SVG `<text>` / `<tspan>` primitives inside `<SvgViewport>`.
- **Why:** Eliminates DOM reflow bottlenecks, prevents clipped or overlapping boxes caused by LLM-guessed coordinates or `<foreignObject>` scaling bugs, and guarantees clean standalone `.svg` exports.
- **Consequences:** Requires a font-load guard (`document.fonts.ready`) and deterministic wrapping cache in `web/src/engine/pretextMeasurer.ts` before geometry calculation.

## ADR-003 — Semantic `update_canvas` Patch Protocol + Cordis Scene Compaction
- **Date:** 2026-12-05
- **Status:** Accepted
- **Decision:** Constrain the LLM to emit strict `zod`-validated semantic scene operations (`switch_surface` and incremental `patch_scene` ops) rather than raw SVG coordinates, paired with a Phase 2 Cordis `waterfall` context hook that compacts historical patch logs into a ~250-token canonical Scene Graph summary per turn.
- **Why:** Prevents full-canvas wipes on incremental turns, enables 60fps spring morphing from prior `(x, y)` coordinates (`motion/react`), and keeps 20–50+ turn sessions within token budgets.
- **Consequences:** All scene mutations pass through a canonical TypeScript + Zod contract (`plugins/vishwakarma-canvas/src/index.ts` and `web/src/types/scene.ts`).

## ADR-004 — Auto-Selected Surface Skill Packs & Entity ID Carry-Over
- **Date:** 2026-12-05
- **Status:** Accepted
- **Decision:** Package the 8 visual surfaces (`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, `whiteboard`) as on-demand `dsh` Skill packs + hot-swappable Cordis plugins, while preserving entity `id` values across `switch_surface` transitions (`carryOverIds`).
- **Why:** Keeps the base LLM router prompt small and ensures inline chat `[Node Chips]` and `dsh` session replay stay tethered to the same logical entities even as the diagram evolves across surfaces.

## ADR-005 — Multi-Provider BYOK in V1; Offline Local Models, Desktop App & CRDTs Deferred to V2
- **Date:** 2026-12-05
- **Status:** Accepted
- **Decision:** Ship V1 with 5 cloud/custom BYOK providers (`nvidia-nim`, `openrouter`, `openai`, `anthropic`, `custom`) routed server-side via Vercel AI SDK adapters inside `plugins/vishwakarma-providers`, while parking `llama.cpp` / `Ollama`, desktop packaging, and multi-user CRDT sync for V2.
- **Why:** Accelerates V1 web delivery while keeping all provider interfaces OpenAI-compatible so local endpoints drop in cleanly in V2.

## ADR-006 — Chocolate Truffle + Modern Material 3 Visual Design System
- **Date:** 2026-12-05
- **Status:** Accepted
- **Decision:** Standardize the UI on Chocolate Truffle tokens (`--cream: #FDFBD4`, `--espresso: #38240D`, `--cocoa: #713600`, `--amber: #C05800`, `--backdrop: #F4EFE4`), floating `24px` rounded cards (`m3-card`), `Inter` + `JetBrains Mono` typography, and `20px` SVG dot-grid drafting paper (`web/src/app/globals.css`).

## ADR-007 — Preserve Lowercase Core Docs Alongside Uppercase Engineering Specs
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:** Keep existing lowercase documentation files (`architecture.md`, `design.md`, `purpose.md`, `rules.md`, `techstack.md`, `TODO.md`) alongside `AIM.md` untouched as canonical references, and add `SYSTEM_DESIGN.md`, `WORKFLOW.md`, and `DECISIONS.md` to complete the document-driven engineering set.
- **Why:** Avoids breaking `README.md` links and avoids Windows case-insensitive NTFS file overwrites (where `DESIGN.md` would collide with `design.md`), while satisfying full system design, workflow, and ADR coverage.

## ADR-008 — Phase 0 Audit Findings & Phase 1 Contract/Testing Alignment
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:** Keep Phase 0 `TODO.md` checkmarks aligned to the committed Phase 0 scaffold while logging verified Phase 0 implementation gaps for Phase 1/2 resolution:
  1. `harness/` is intentionally gitignored and not yet cloned on disk (`pnpm setup:harness` requires bash/WSL/Git Bash before Phase 2 plugin runtime tests).
  2. `plugins/vishwakarma-canvas/src/index.ts` currently implements a Phase 0 subset (`switch_surface` without `payload`, and `patch_scene` without `group_nodes` / `add_annotation`); `web/src/types/scene.ts` defines the full Phase 1 frontend contract first, and `plugins/vishwakarma-canvas` will synchronize in Phase 2.
  3. `ProviderSettingsModal.tsx` (`useState(config)` on mount) needs draft synchronization with hydrated `localStorage` config, and `providers.ts` temporary `apiKey` storage in `localStorage` must move exclusively to `dsh` `packages/credentials/` in Phase 2.
  4. `web/package.json` pre-installed `zustand`, `immer`, and `zod` in Phase 0, and added `vitest` (`5.1.2`, `"test": "vitest run"` + `web/vitest.config.mts`) alongside Phase 1 canvas packages (`@chenglou/pretext` `1.0.0`, `elkjs` `0.12.2`, `d3` `7.9.2`, `motion` `15.0.1`) for deterministic unit and pipeline testing.
- **Why:** Gives Phase 1 and Phase 2 contributors an accurate baseline without mutating Phase 0 UI/plugin code prematurely.

## ADR-009 — Phase 1 Pure-SVG Engine Implementation & Bundled ELK / Pretext Choices
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:** Standardize the completed Phase 1 frontend pipeline around:
  1. **Canonical Contract (`web/src/types/scene.ts`):** Strict Zod + TS schemas with `SceneNodeChangesSchema` omitting `.default()` so partial `update_node` patches never overwrite existing `kind` or `status` fields.
  2. **`elkjs/lib/elk.bundled.js` Import (`web/src/engine/layoutSolver.ts`):** Import the self-contained bundled ELK module rather than `elkjs/lib/main.js` (which calls `require('web-worker')` and fails in Next.js/browser bundles).
  3. **`@chenglou/pretext` v1.0.0 API & Headless Fallback (`web/src/engine/pretextMeasurer.ts`):** Use v1.0.0's `layoutNextLine(prepared, maxWidth, start?)` argument order (`maxWidth` second, optional cursor third), measure outer node card boxes, kind pills, group label pills, and `#38240D` edge pills (`SvgNodeCard.tsx`, `SvgEdgeLayer.tsx`) via Pretext rather than character-width heuristics, and provide a deterministic fallback when headless Node lacks 2D canvas `measureText`.
  4. **Pure-SVG Stage Separation (`SvgViewport.tsx`, `CanvasStage.tsx`, `WorkspaceShell.tsx`):** Render the `#FDFBD4` cream rect and `#713600` 20px `<pattern id="vishwakarma-dot-grid">` inside `#vishwakarma-canvas-svg` while keeping interactive Chocolate Truffle HUD overlays outside `<svg>` so `XMLSerializer` `.svg` exports stay clean and `<foreignObject>`-free.
  5. **Automated Verification Baseline:** Verified via `vitest` (`42` tests passing across `scene.test.ts`, `sceneStore.test.ts`, `pretextMeasurer.test.ts`, `layoutSolver.test.ts`, and `phase1Pipeline.test.ts` running `demoPatches.ts` `PHASE1_DEMO_STEPS`), `pnpm -r typecheck`, `pnpm --filter @vishwakarma/web build`, and SSR check.
- **Why:** Prevents Next.js bundler/worker failures, guarantees identical Pretext bounding boxes across ELK and React SVG nodes, and locks in regression coverage before Phase 2 DeepSeek Harness integration.

## ADR-010 — On-Demand `baidu/Unlimited-SVG` Proxy, DOMPurify Sanitization & Compact Layer Manifest
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:**
  1. Proxy all Kaggle Cloudflare Tunnel (`https://<id>.trycloudflare.com/v1`) health checks (`/api/unlimited-svg/health`) and SSE traces (`/api/unlimited-svg`) through Next.js App Router Node routes with `zod` validation, `4s` health timeouts, `AbortSignal` forwarding, and `503` offline JSON responses.
  2. Activate `baidu/Unlimited-SVG` strictly when the user uploads, pastes, or drops an image (when enabled), switching `activeSurface` to `'traced_svg'`, running `prepareImageForUnlimitedSvg` (`2048×2048` `#7F7F7F` gray padding + `#FFFFFF` alpha composite), and throttling progressive SVG DOM updates to ~`150ms`.
  3. Sanitize every progressive/final SVG frame via `DOMPurify` (`USE_PROFILES: { svg: true, svgFilters: true }`), share DOM-free `extractProgressiveSvg` and `buildLayerManifest` (max `60` layers) between `web/src/lib/unlimitedSvgPrep.ts` and `plugins/vishwakarma-unlimited-svg/src/index.ts`, store full SVG in `deliverables`, and pass only `{ layerManifest, focusedLayerId }` to primary chat LLMs.
- **Why:** Eliminates browser CORS blocks, cancels GPU generation immediately on client abort, protects the DOM against untrusted SVG scripts/foreignObjects, keeps text-only turns zero-overhead, and avoids stuffing 15,000-token SVG strings into primary chat LLM context windows.

## ADR-011 — Node Strip-Only Plugin Syntax, Replay-Safe Canvas Compaction & Integration Test Root Resolution
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:**
  1. **Node Strip-Only Compatibility (`plugins/vishwakarma-providers/src/adapter.ts`, `plugins/vishwakarma-surfaces/src/controller.ts`):** Replace TypeScript constructor parameter properties with explicit fields and constructor assignments because `dsh` loads plugin `.ts` entries via Node's strip-only TypeScript mode (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`).
  2. **Replay-Safe Surface Compaction (`plugins/vishwakarma-context/src/index.ts`, `history.ts`):** Replace `ctx.on('llm/stream')` mutation of frozen `GenerateOptions.messages` (which threw `Cannot assign to read only property 'messages'`) with `ctx.sessions.registerMessageProjection` on `'canvas/updated'` plus idempotent `tool/result` checks in `compactRawCanvasPatches`, paired with `agent/pre-step` canonical `<scene_graph>` injection.
  3. **CWD-Independent Integration Test Root (`web/src/server/dshRuntime.integration.test.ts`):** Resolve `projectRoot` via `VISHWAKARMA_ROOT` or `import.meta.url` (`../../..`) instead of `process.cwd()` so `pnpm test` executes the live `dsh` SDK integration test against `harness/` rather than skipping when run from `web/`.
- **Why:** Running the real `dsh` SDK integration test exposed both the strip-only loader failure on plugin startup and the frozen `llm/stream` request guard in `dsh 0.2.3-alpha.4`; adopting `SessionMessageProjection` preserves append-only event history for UI replay while keeping model prompts compact.

## ADR-012 — Phase 2 End-to-End Cancellation, 5-Plugin Runtime Patch & Live Turn Telemetry
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:**
  1. **End-to-End Stream Cancellation:** Propagate `AbortSignal` from `WorkspaceShell.tsx` (Stop button + unmount cleanup) -> `streamDshPrompt` -> `POST /api/dsh/run` (`request.signal` + stream `cancel()`) -> `DshRuntimeManager.runPrompt(..., signal)` which immediately clears `this.harness` and calls `close()` to reap the active `DeepSeekHarness` subprocess.
  2. **5-Plugin SDK Runtime Patch & Startup Headroom:** Insert `vishwakarma-unlimited-svg` alongside the 4 core Vishwakarma plugins in `DshRuntimeManager.writeRuntimePatch()`, raise `checkDshHealth()` timeout in `web/src/lib/dshClient.ts` to `22_000ms` (`initializeTimeoutMs: 20_000` + headroom), and normalize CRLF/LF SSE frame parsing via `parseSseFrame`.
  3. **Live Turn Diff Summaries & Telemetry Hygiene:** Return `ApplyCanvasUpdateResult` from `sceneStore.ingestCordisEvent('deliverable_patch')` for `TurnDiffPill` rendering in `WorkspaceShell.tsx`, add `clearTelemetry()` in `sceneStore.ts` to reset stale indicators after completed/aborted runs, and guard `CanvasStage.tsx` against wiping live turns on subsequent health re-checks.
- **Why:** Completes Phase 2 end-to-end streaming, credential storage, hot-swappable surface skills, replay-safe patch compaction, and live canvas telemetry across all 5 Cordis plugins and the Next.js workbench.

## ADR-013 — Phase 3 Bidirectional Tethering, Subagent Critique/Declutter, Grounded Tools & 8 Pure-SVG Surfaces
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:**
  1. **Bidirectional Chat ↔ Canvas Tethering:** Extract bracketed `[Node Chips]` parsing (`web/src/lib/nodeChips.ts`) + reusable `NodeChip.tsx`, add repeat-focus trigger `focusRequestCount` in `web/src/store/sceneStore.ts`, render animated hover pulse halos in `SvgNodeCard.tsx`, and anchor `FloatingActionBar.tsx` (`Explain · Expand · Critique · Ask`) using transformed node screen coordinates clamped inside the canvas container alongside the `Focused: <Node> ×` composer context pin.
  2. **Parallel Subagents & `perfect-freehand` Ink:** Mount `plugins/vishwakarma-subagents/` (`critique_canvas`, `declutter_canvas`, `review_canvas_parallel`) using `ctx.subagents.startActivation(..., { delivery: 'caller', outputSchema })` plus an `agent/pre-step` policy reminder when ungrouped nodes exceed 12; render burnt-amber `#C05800` hand-drawn warning circles on the frontend via `web/src/lib/inkStrokes.ts` and `InkAnnotationLayer.tsx`.
  3. **Grounded `fs` + `lsp` + `web` + `mcp` Integration:** Mount `@deepseek-ai/dsh-lsp`, `@deepseek-ai/dsh-tool-lsp`, and `plugins/vishwakarma-grounded/` in `DshRuntimeManager.writeRuntimePatch()`. Supply an in-process TypeScript Compiler API `ctx.lsp` provider over `ctx.fs` so `lsp` and `codebase_to_blueprint` work cross-platform without requiring global external LSP binaries, alongside `research_to_decision` (`ctx.web` + `ctx.mcpManager`).
  4. **All 8 Pure-SVG Surfaces (`web/src/engine/surfaces/*`, `web/src/components/canvas/surfaces/*`):** Keep `#vishwakarma-canvas-svg` 100% pure SVG (`mathjs` live evaluation, `@chenglou/pretext` obstacle prose wrapping + `d3` chart + `katex` MathML->SVG fractions, discrete `Stepper` cells/pointers/code, `d3.scaleLinear` 2×2 `Decision` matrix, `roughjs` `Wireframe`, `d3` `Timeline` with BFS downstream risk propagation, `roughjs` + `perfect-freehand` `Whiteboard` ink) while isolating interactive HTML controls in `SurfaceHudOverlay` outside `<svg>`.
- **Why:** Guarantees zero `<foreignObject>` issues on standalone SVG exports, deterministic Vitest unit verification without DOM mocks, and real `dsh` SDK multi-plugin interoperability.

## ADR-014 — Phase 4 Session Forking, Ignorable Canvas Records, Creator Mode, Manual Edit Sync & SVG Export
- **Date:** 2026-12-06
- **Status:** Accepted
- **Decision:**
  1. **Ignorable `plugin:vishwakarma-canvas/updated` Session Records (`plugins/vishwakarma-canvas/`, `plugins/vishwakarma-context/`, `web/src/server/notifications.ts`):** Persist canvas snapshots via `@deepseek-ai/dsh-session-store` `appendPluginRecord(session, 'plugin:vishwakarma-canvas/updated', ...)` so `ignorable: true` is stamped automatically and `dsh` `packages/session/` storage readers accept persisted logs during native fork and resume.
  2. **Native `dsh` Session Forking (`POST /api/dsh/session/fork`, `DshRuntimeManager.forkSession`, `TurnDiffPill.tsx`):** Open persisted sessions read-only via `JsonlSessionPersistence` (`DSH_HOME/sessions`) + `PersistedSessionDataService`, resolve the target turn's closing `turn/end` sequence boundary, fork via `parentData.fork(...)` with `origin: 'side'`, and auto-resume persisted/forked sessions via `harness.resumeSession` before `harness.run` (degrading cleanly to local standby branches when unpersisted). Set Next.js server webpack externals for `@deepseek-ai/*` in `web/next.config.ts` so linked `dsh` ESM packages load natively under Node without bundler worker errors.
  3. **Manual Canvas Edit Sync & Standalone Export (`sceneStore.ts`, `SurfaceDispatcher.tsx`, `FloatingActionBar.tsx`, `WorkspaceShell.tsx`):** Track compacted `pendingManualEdits` across Simulation sliders, Timeline milestones, and inline Node Rename/Delete controls; prepend `formatManualEditsForPrompt` on the next `handleLiveSend` prompt (clearing on completion); and delegate `handleExportSvg` to `downloadStandaloneSvg`.
  4. **Creator Mode Mounting (`cordis.yml`, `DshRuntimeManager.writeRuntimePatch`):** Mount `plugins/vishwakarma-creator/src/index.ts` alongside the core Vishwakarma plugins and add cold-start headroom (`initializeTimeoutMs: 30_000`, `DSH_HEALTH_TIMEOUT_MS: 32_000`).
- **Why:** Reuses real `dsh` JSONL session forking and continuation end-to-end while keeping the chat log readable, exports standalone Chocolate Truffle `.svg` artifacts, and unblocks runtime Creator Mode surface templates.

## ADR-015 — Live `dsh` Streaming Trace, Session Switcher, Branch Transcript Isolation & Webpack Dev Runtime
- **Date:** 2026-12-07
- **Status:** Accepted
- **Decision:**
  1. **Streaming Deltas, Tool I/O, Usage & Persisted Session Switcher (`notifications.ts`, `dshEvents.ts`, `dshRuntime.ts`, `GET /api/dsh/sessions`, `AgentTracePanel.tsx`, `ChatMessageContent.tsx`, `SlashCommandMenu.tsx`):** Stream text/reasoning deltas, compact tool input/output previews, and token usage to Tethered Chat; render Markdown + inline `[Node Chips]` and `/` command shortcuts; expose recent persisted `dsh` sessions for resume.
  2. **Per-Branch Chat Transcript & Canvas History Isolation (`web/src/lib/branchTranscripts.ts`, `web/src/store/sceneStore.ts`, `WorkspaceShell.tsx`):** Snapshot `{ messages, turnIndex, history }` per branch ID when forking or switching branches (`saveBranchTranscript`, `seedForkedTranscript`, `restoreHistory`), and reset `branchStateById` when starting a new chat or resuming a saved session.
  3. **Webpack Dev Externalization & Unified `zod` `^4.6.6` (`web/package.json`, `web/next.config.ts`, `plugins/*`):** Run Next.js dev without `--turbopack` (keeping `outputFileTracingRoot` and `turbopack.root` configured) so `link:`-ed `harness/packages/*` ESM modules externalize cleanly under Node, and align all plugin `zod` specifiers to `^4.6.6`.
  4. **Native `ctx.sessionPersistence.list()` & `finishReason: "completed"` Handling (`web/src/server/dshRuntime.ts`):** Read persisted session snapshots through `sessionPersistenceJsonl` (`listSessions()`, filtering out `subagent` origins) instead of `readdir($DSH_HOME/sessions)` (which listed project folder names), and treat `dsh`'s `finishReason: "completed"` as a valid terminal turn outcome even when `finalResponse` is empty after a tool-only canvas patch.
- **Why:** Prevents Turbopack from mis-bundling `link:`-ed `harness/` worker URLs into `/api/dsh` 500s, gives live visibility into `dsh` reasoning/tool execution, keeps parallel forked branches cleanly separated in both chat history and canvas turn state, and ensures persisted sessions and tool-only `dsh` turns behave reliably end-to-end.

## ADR-016 — API-Fetched Model Selection Menu (`POST /api/dsh/models` & `ModelSelectMenu.tsx`)
- **Date:** 2026-12-07
- **Status:** Accepted
- **Decision:** Replace the raw `Model ID` text input in `ProviderSettingsModal.tsx` with `ModelSelectMenu.tsx`, backed by `POST /api/dsh/models` (`web/src/server/providerModels.ts` + `DshRuntimeManager.listModels()`). The modal automatically fetches `/models` on open, on provider preset change, on URL/key blur, and via an explicit Refresh button, reusing saved credentials from `$DSH_HOME/.credentials.yaml` when no draft API key is typed.
- **Why:** Prevents typos in long provider model identifiers (NVIDIA NIM, OpenRouter, OpenAI, Anthropic, Custom), keeps API keys server-side without CORS failures or URL query leakage, and still allows filtering or custom model entry when a provider endpoint requires auth or returns many models.

## ADR-017 — Non-Blocking Read Routes, Isolated `ChatComposer`, Parallel Research & Scene Reducer Parity
- **Date:** 2026-12-07
- **Status:** Accepted
- **Decision:**
  1. **Non-Blocking Read-Only `dsh` Routes (`web/src/server/dshRuntime.ts`):** Run `getProviderStatus()`, `listSessions()`, and `listModels()` outside `this.serialize(...)` and cache `.credentials.yaml` status by `mtimeMs` so settings, session switching, and model discovery remain instant even while a prompt stream holds the harness queue.
  2. **Isolated `ChatComposer`, Escape Handling & 3-State `dsh` Status (`ChatComposer.tsx`, `SlashCommandMenu.tsx`, `ProviderSettingsModal.tsx`, `WorkspaceShell.tsx`):** Move composer draft state into `ChatComposer` with `↑`/`↓`/`Enter`/`Esc` slash-menu navigation, add `Escape` closing to `ProviderSettingsModal` (yielding when `ModelSelectMenu` consumes `Escape`), and add `connecting`/`connected`/`standby` + `Reconnect` status tracking.
  3. **Core Reducer, Research & SVG Throttle Alignment (`plugins/vishwakarma-canvas/src/scene.ts`, `plugins/vishwakarma-grounded/src/research.ts`, `web/src/lib/unlimitedSvgStream.ts`):** Align server-side `removeNodeFromGroups` / `updateNode` group cleanup with `sceneStore`, run `web.search` and `web.fetch` concurrently in `gatherResearchToDecision`, and scale Unlimited-SVG DOM update throttling (`150ms` -> `350ms` -> `650ms`) with payload size.
- **Why:** Eliminates mid-stream UI stalls and keystroke re-renders across large chat transcripts while keeping server-side canvas snapshots consistent with the frontend store.
