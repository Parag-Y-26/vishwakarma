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
- [ ] Install `@chenglou/pretext`, `elkjs`, `d3`, `motion`, `zustand`, `immer`, `zod`
- [ ] Build `web/src/engine/pretextMeasurer.ts` wrapping `prepareWithSegments`, `layoutWithLines`, and `layoutNextLine` with font-load guard and cache
- [ ] Build pure-SVG `<SvgNodeCard>` component that renders exact Pretext line arrays as `<text>`/`<tspan>` (zero `<foreignObject>`)
- [ ] Build `web/src/components/canvas/SvgViewport.tsx` using `d3-zoom` with smooth pan/zoom, dot-grid scaling, and programmatic `camera.flyTo(nodeIds)`
- [ ] Wire `elkjs` layout pass consuming Pretext `(width, height)` bounding boxes and `d3-shape` edge routing with `#38240D` espresso edge pills
- [ ] Build `web/src/store/sceneStore.ts` (`Zustand` + `immer`) synced to `dsh` Cordis events and deliverable patches
- [ ] Verify 60fps spring morphing (`motion`) using hardcoded JSON patches

## Phase 2 — DeepSeek Harness Cordis Plugins & Auto-Surface Routing
- [ ] Build `plugins/vishwakarma-providers` (extends `packages/llm/`) supporting NVIDIA NIM, OpenRouter, OpenAI, Anthropic, and Custom Endpoints via Vercel AI SDK
- [ ] Build `plugins/vishwakarma-canvas` (mounts on `ctx.tools` & `ctx.deliverables`) registering the strict `zod`-validated `update_canvas` tool
- [ ] Package each canvas surface (`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, `whiteboard`) as a lightweight **`dsh` Skill (`packages/skill/`) + hot-swappable Cordis plugin** (`ctx.effect()`) so the router prompt stays lean
- [ ] Hook a Cordis `waterfall` listener into `packages/context/` + `packages/compaction/` to strip old raw patch JSON and inject one compact canonical Scene Graph summary (~250 tokens) per turn
- [ ] Stream Cordis lifecycle events (`tool_start`, `subagent_spawn`, `deliverable_patch`) over `packages/sdk/` to animate live AI telemetry on the SVG canvas

## Phase 3 — Bidirectional Tethering, Grounded Tools & All 8 Surfaces
- [ ] Build inline `[Node Chips]` parser in chat messages with bidirectional hover pulsing and click-to-fly-to-node
- [ ] Build floating Material 3 node action bar (`Explain · Expand · Critique · Ask`) and composer context pin (`Focused: <Node> ×`)
- [ ] Wire `packages/subagent/` for parallel **Critique Subagent** (auto-draws burnt-amber `perfect-freehand` warning circles) and **Declutter Subagent** (auto-clusters >12 nodes)
- [ ] Wire `packages/fs/` + `packages/lsp/` for **Codebase → Living Blueprint** and `packages/web/` + `packages/mcp/` for **Live Research → Decision Matrix**
- [ ] Implement **Simulation** renderer (`mathjs` live formula evaluation + slider HUD + overload pulse rings)
- [ ] Implement **Editorial** renderer (`@chenglou/pretext` `layoutNextLine` prose wrapping around live `visx` / SVG diagrams + `KaTeX`)
- [ ] Implement **Stepper** renderer (animated array/state cells, pointer badges, synchronized code trace, Play/Prev/Next controls)
- [ ] Implement **Decision** renderer (`d3-scale` 2×2 quadrant matrix + weighted priority slider + live winner ring)
- [ ] Implement **Wireframe** renderer (`roughjs` sketchy mobile/web UI blocks + clickable layout swaps)
- [ ] Implement **Timeline** renderer (`elkjs` / Gantt dependency bars + click-to-toggle status + automatic downstream risk propagation)
- [ ] Implement **Whiteboard** renderer (`roughjs` + `perfect-freehand` live ink callouts + step-by-step tutor overlay)

## Phase 4 — Session Time-Travel, Forking, Creator Mode & Export
- [ ] Wire turn diff pills (`+2 nodes · 1 edge`) to `dsh` `packages/session/` replay for instant canvas time-travel
- [ ] Add **"Fork from here"** button on turns/nodes using `dsh` native session forking for side-by-side architecture comparisons
- [ ] Enable **Creator Mode** (`packages/extensions/`) so users can generate and hot-mount custom SVG surface plugins via chat
- [ ] Sync manual canvas edits (rename, delete, drag, slider change) back into `dsh` session context for the next AI turn
- [ ] Implement clean standalone `.svg` export (`XMLSerializer`) with embedded styles

## Parked / Future Phases (On Hold for V1)
- [ ] Offline local model presets inside `vishwakarma-providers` (`llama.cpp` on `localhost:8080/v1` with JSON/GBNF grammar constraints, and `Ollama` on `localhost:11434/v1`)
- [ ] Desktop packaging via `dsh` desktop host / Tauri for zero-CORS local execution
- [ ] Real-time Voice Tutor mode (Gemini Live API / Web Audio waveform synced to live ink strokes)
