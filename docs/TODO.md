# Project Vishwakarma — Engineering TODO List

## Phase 0 — DeepSeek Harness (`dsh`) Setup, Tokens & App Shell
- [x] Clone and pin a commit of `deepseek-ai/deepseek-harness` (`da0d9842537f4ce472691d53ad9467eaa5a0b0a8` / `0.2.3-alpha.4` via `harness.lock.json` & `scripts/setup-harness.sh`)
- [x] Create isolated plugin workspace (`plugins/vishwakarma-providers`, `plugins/vishwakarma-canvas`, `cordis.yml`) so upstream `dsh` updates don't break app code
- [x] Initialize Next.js (App Router) + React + TypeScript + Tailwind CSS frontend (`web/`) with `dshClient.ts` bridge
- [x] Configure Google Fonts (`Inter` for UI/nodes, `JetBrains Mono` for edge pills, code, and telemetry)
- [x] Define **Chocolate Truffle** CSS variables (`#FDFBD4`, `#38240D`, `#713600`, `#C05800`, tonal fills, `24px` Material 3 card tokens) in `web/src/app/globals.css`
- [x] Build the responsive 38% / 62% split-screen layout with floating `24px` rounded panels and minimal top chrome (`WorkspaceShell.tsx`, `TopHeaderBar.tsx`)
- [x] Build Provider Settings modal (`ProviderSettingsModal.tsx`) for NVIDIA NIM, OpenRouter, OpenAI, Anthropic, and Custom OpenAI-compatible Endpoint

## Phase 1 — Precision Pure-SVG & Pretext Engine (Frontend Core)
- [x] Install `@chenglou/pretext` (`1.0.0`), `elkjs` (`0.12.2`), `d3` (`7.9.2` + `@types/d3`), `motion` (`15.0.1`), `zustand` (`5.0.3`), `immer` (`10.1.1`), `zod` (`3.24.2`), and `vitest` (`5.1.2` + `web/vitest.config.mts`), and define strict shared scene contracts in `web/src/types/scene.ts` (`web/src/types/scene.test.ts`)
- [x] Build `web/src/engine/pretextMeasurer.ts` wrapping `prepareWithSegments`, `layoutWithLines`, and `layoutNextLine` with font-load guard (`ensureFontsLoaded`), bounded cache, edge/kind pill sizing, and headless fallback (`web/src/engine/pretextMeasurer.test.ts`)
- [x] Build pure-SVG `<SvgNodeCard>` (`web/src/components/canvas/primitives/SvgNodeCard.tsx`) rendering exact Pretext line arrays as `<text>`/`<tspan>` (zero `<foreignObject>`)
- [x] Build `web/src/components/canvas/SvgViewport.tsx` using `d3-zoom` with smooth pan/zoom, SVG `<pattern>` dot-grid scaling, `fitToContent`, and programmatic `camera.flyTo(nodeIds)`
- [x] Wire `elkjs` (`elkjs/lib/elk.bundled.js`) layout pass (`web/src/engine/layoutSolver.ts`, `web/src/engine/layoutSolver.test.ts`) consuming Pretext `(width, height)` bounding boxes and `d3` `line`/`curveBasis` edge routing with `SvgEdgeLayer.tsx` (`#38240D` espresso edge pills)
- [x] Build `web/src/store/sceneStore.ts` (`Zustand` + `immer`, `web/src/store/sceneStore.test.ts`) synced to `CordisStreamEvent` and `CanvasUpdate` deliverable patches
- [x] Verify 60fps spring morphing (`motion`) and full 4-stage pipeline in `web/src/components/canvas/CanvasStage.tsx` and `web/src/components/WorkspaceShell.tsx` using `web/src/engine/demoPatches.ts` (`PHASE1_DEMO_STEPS`) and `web/src/engine/phase1Pipeline.test.ts` (42 Vitest tests passing)

## Phase 2 — DeepSeek Harness Cordis Plugins & Auto-Surface Routing
- [x] Build `plugins/vishwakarma-providers` (extends `packages/llm/`) supporting NVIDIA NIM, OpenRouter, OpenAI, Anthropic, and Custom Endpoints via Vercel AI SDK
- [x] Build `plugins/vishwakarma-canvas` (mounts `update_canvas` on `ctx.tools` and persists durable `canvas/updated` deliverables on `Session`) registering the strict `zod`-validated `update_canvas` tool
- [x] Package each canvas surface (`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, `whiteboard`) as a lightweight **`dsh` Skill (`packages/skill/`) + hot-swappable Cordis plugin** (`ctx.effect()`) so the router prompt stays lean
- [x] Hook `SessionMessageProjection` (`canvas/updated`) + Cordis `agent/pre-step` `waterfall` listener in `plugins/vishwakarma-context` to strip old raw patch JSON and inject one compact canonical Scene Graph summary (~250 tokens) per turn
- [x] Stream Cordis lifecycle events (`tool_start`, `tool_end`, `subagent_spawn`, `subagent_done`, `deliverable_patch`) over `packages/sdk/` (`/api/dsh/run`) to animate live AI telemetry and turn diffs on the SVG canvas
- [x] Fix project-root resolution in `web/src/server/dshRuntime.integration.test.ts` so the `dsh` SDK integration test runs against `harness/` instead of skipping
- [x] Replace TypeScript constructor parameter properties in `plugins/vishwakarma-providers/src/adapter.ts` and `plugins/vishwakarma-surfaces/src/controller.ts` so Node strip-only TS loading activates them in `dsh`
- [x] Switch `plugins/vishwakarma-context/src/index.ts` from mutating frozen `llm/stream` requests to `ctx.sessions.registerMessageProjection` on `canvas/updated`
- [x] Fix strict input typing and projection coverage in `plugins/vishwakarma-canvas` (`index.test.ts`, `tool.test.ts`) and `plugins/vishwakarma-context` (`index.test.ts`), and add unit tests for `vishwakarma-providers` (`adapter`, `discovery`, `apply`) and `vishwakarma-surfaces` (`apply`)
- [x] Wire `AbortSignal` cancellation and full 5-plugin patch insertion across `web/src/app/api/dsh/run/route.ts` and `web/src/server/dshRuntime.ts`, plus `checkDshHealth()` startup timeout in `web/src/lib/dshClient.ts`
- [x] Return `ApplyCanvasUpdateResult` from `ingestCordisEvent` in `web/src/store/sceneStore.ts`, wire live `TurnDiffPill` summaries, prompt cancellation, and telemetry cleanup in `web/src/components/WorkspaceShell.tsx` and `CanvasStage.tsx`
- [x] Verify multi-turn `dsh` SDK integration (API key auth, `switch_surface` skill hot-swap, `SessionMessageProjection` compaction) and add `notifications.test.ts`, `dshClient.test.ts`, and `/api/dsh/routes.test.ts`

## On-Demand `baidu/Unlimited-SVG` Image-to-SVG System
- [x] Install `dompurify` and `@types/dompurify` in `web/`
- [x] Create server-side proxy (`web/src/app/api/unlimited-svg/route.ts`) and health check (`web/src/app/api/unlimited-svg/health/route.ts`) routes
- [x] Add **Test Connection** pill button and live status pill to `baidu/Unlimited-SVG` settings in `web/src/components/ProviderSettingsModal.tsx`
- [x] Add `extractProgressiveSvg`, `DOMPurify` sanitization, and compact `layerManifest` (max 60 layers) in `web/src/lib/unlimitedSvgPrep.ts`
- [x] Wire strict on-demand gating, upload/paste/drop image triggers, 150ms throttled live SVG streaming, Cancel Trace pill, offline banner, and `Explain · Expand · Critique · Convert to Graph` handoff in `web/src/components/WorkspaceShell.tsx`
- [x] Sync `plugins/vishwakarma-unlimited-svg/src/index.ts` (`activateOnImageOnly: true`, `buildLayerManifest`, deliverables vs context separation) and verify `pnpm typecheck`, `pnpm test`, and `pnpm build:web`

## Phase 3 — Bidirectional Tethering, Grounded Tools & All 8 Surfaces
- [x] Build inline `[Node Chips]` parser in chat messages with bidirectional hover pulsing and click-to-fly-to-node
- [x] Build floating Material 3 node action bar (`Explain · Expand · Critique · Ask`) and composer context pin (`Focused: <Node> ×`)
- [x] Wire `packages/subagent/` for parallel **Critique Subagent** (auto-draws burnt-amber `perfect-freehand` warning circles) and **Declutter Subagent** (auto-clusters >12 nodes)
- [x] Wire `packages/fs/` + `packages/lsp/` for **Codebase → Living Blueprint** and `packages/web/` + `packages/mcp/` for **Live Research → Decision Matrix**
- [x] Implement **Simulation** renderer (`mathjs` live formula evaluation + slider HUD + overload pulse rings)
- [x] Implement **Editorial** renderer (`@chenglou/pretext` `layoutNextLine` prose wrapping around live `visx` / SVG diagrams + `KaTeX`)
- [x] Implement **Stepper** renderer (animated array/state cells, pointer badges, synchronized code trace, Play/Prev/Next controls)
- [x] Implement **Decision** renderer (`d3-scale` 2×2 quadrant matrix + weighted priority slider + live winner ring)
- [x] Implement **Wireframe** renderer (`roughjs` sketchy mobile/web UI blocks + clickable layout swaps)
- [x] Implement **Timeline** renderer (`elkjs` / Gantt dependency bars + click-to-toggle status + automatic downstream risk propagation)
- [x] Implement **Whiteboard** renderer (`roughjs` + `perfect-freehand` live ink callouts + step-by-step tutor overlay)
- [x] Polish Phase 3 UI: tuck 8-surface switcher into `TopHeaderBar` popover dropdown and anchor `FloatingActionBar` on all 8 surfaces

## Phase 4 — Session Time-Travel, Forking, Creator Mode & Export
- [x] Wire turn diff pills (`+2 nodes · 1 edge`) to `dsh` `packages/session/` replay for instant canvas time-travel
- [x] Add **"Fork from here"** button on turns/nodes using `dsh` native session forking for side-by-side architecture comparisons
- [x] Enable **Creator Mode** (`packages/extensions/`) so users can generate and hot-mount custom SVG surface plugins via chat
- [x] Sync manual canvas edits (rename, delete, drag, slider change) back into `dsh` session context for the next AI turn
- [x] Implement clean standalone `.svg` export (`XMLSerializer`) with embedded styles
- [x] Wire live text/reasoning delta streaming, inline `AgentTracePanel`, `ChatMessageContent` Markdown, `SlashCommandMenu`, `GET /api/dsh/sessions` switcher, and per-branch transcript isolation (`branchTranscripts.ts`) in `WorkspaceShell.tsx`
- [x] Run Phase 4 full workspace verification (`pnpm -r typecheck`, `pnpm -r test`, `build:web`), fix regressions (`listSessions`, branch `history` isolation, `finishReason: "completed"`), and pass live Next.js + `dsh` smoke test
- [x] Replace raw `Model ID` text input in `ProviderSettingsModal.tsx` with an API-fetched Model selection menu backed by `POST /api/dsh/models`
- [x] Unblock read-only `dsh` routes (`getProviderStatus`, `listSessions`, `listModels`), extract isolated `ChatComposer.tsx` with keyboard `SlashCommandMenu`, add 3-state `dsh` status + `Reconnect`, parallelize research fetches, align plugin `scene.ts` reducer, and add adaptive SVG stream throttling

## Parked / Future Phases (On Hold for V1)
- [ ] Offline local model presets inside `vishwakarma-providers` (`llama.cpp` on `localhost:8080/v1` with JSON/GBNF grammar constraints, and `Ollama` on `localhost:11434/v1`)
- [ ] Desktop packaging via `dsh` desktop host / Tauri for zero-CORS local execution
- [ ] Real-time Voice Tutor mode (Gemini Live API / Web Audio waveform synced to live ink strokes)
