# Project Vishwakarma — Component & Plugin Purpose Map

Every frontend component and DeepSeek Harness (`dsh`) Cordis plugin in Vishwakarma has one clear responsibility so the chat, AI harness, typography engine, and 8 canvas surfaces stay cleanly decoupled.

## 1. DeepSeek Harness (`dsh`) Cordis Plugins (Backend Brain)

| Plugin / Subsystem | Path / Package | Purpose |
| :--- | :--- | :--- |
| **vishwakarma-providers** | `plugins/vishwakarma-providers/` | Extends `dsh` `packages/llm/` with V1 adapters for NVIDIA NIM, OpenRouter, OpenAI, Anthropic, and Custom Endpoints (offline `llama.cpp`/`Ollama` parked for V2). |
| **vishwakarma-canvas** | `plugins/vishwakarma-canvas/` | Mounts the strict `zod`-validated `update_canvas` tool on `ctx.tools`, stores turn patches in `packages/deliverables/`, and emits typed Cordis events to the frontend. |
| **vishwakarma-context** | `plugins/vishwakarma-context/` | Hooks a Cordis `waterfall` listener into `packages/context/` + `packages/compaction/` to strip verbose historical patch JSON and inject one compact canonical Scene Graph summary per turn. |
| **vishwakarma-subagents** | `plugins/vishwakarma-subagents/` | Uses `packages/subagent/` (`ctx.subagents.startActivation`) to run parallel **Critique** (burnt-amber circle callouts) and **Declutter** (>12 node clusters) child agents. |
| **vishwakarma-grounded** | `plugins/vishwakarma-grounded/` | Registers an in-process TypeScript `ctx.lsp` provider over `ctx.fs`, plus `codebase_to_blueprint` (`fs` + `lsp`) and `research_to_decision` (`web` + `mcpManager`). |
| **Surface Skill Packs** | `plugins/vishwakarma-surfaces/*` | Packages each of the 8 surfaces as a lightweight `packages/skill/` `SKILL.md` + `ctx.effect()` schema loaded on demand when the AI switches surfaces. |
| **vishwakarma-creator** | `plugins/vishwakarma-creator/` | Creator Mode Cordis plugin (`creator/register-surface`, `creator/unregister-surface`, `creator/list-surfaces`) validating safe pure-SVG custom surface templates with Zod. |
| **dsh Core Subsystems** | `packages/session/`, `fs/`, `lsp/`, `web/`, `mcp/`, `extensions/` | Provides durable append-only replay & session forking (time-travel), codebase/LSP/web grounding, MCP tools, and Creator Mode runtime plugins. |

## 2. Shell & Navigation Components (Frontend)

| Component | Path | Purpose |
| :--- | :--- | :--- |
| **WorkspaceShell** | `web/src/components/WorkspaceShell.tsx` | Manages the responsive 38% / 62% floating Material 3 dual-panel layout and global keyboard shortcuts. |
| **TopHeaderBar** | `web/src/components/TopHeaderBar.tsx` | Displays the Vishwakarma brand mark, current AI-selected surface pill, turn history / fork control (`Turn N/N`), Provider Settings trigger, and `Export SVG` button. |
| **ProviderSettingsModal** | `web/src/components/ProviderSettingsModal.tsx` | Configures NVIDIA NIM, OpenRouter, OpenAI, Anthropic, and Custom Endpoints, persisted securely via `dsh` `packages/settings/` & `packages/credentials/`. |

## 3. Left Pane — Tethered Chat Components

| Component | Path | Purpose |
| :--- | :--- | :--- |
| **ChatPane** | `web/src/components/chat/ChatPane.tsx` | Renders the scrollable conversation feed streamed from `dsh` `packages/sdk/`, links turns to `packages/session/` snapshots, and handles auto-scroll. |
| **MessageBubble** | `web/src/components/chat/MessageBubble.tsx` | Renders user prompts and AI explanations cleanly with inline clickable `[Node Chips]` and burnt-amber `+diff` turn tags. |
| **NodeChip** | `web/src/components/chat/NodeChip.tsx` | Interactive entity pill inside chat text. Hovering pulses the matching SVG node; clicking flies the canvas camera to it and pins it to the composer. |
| **TurnDiffPill** | `web/src/components/chat/TurnDiffPill.tsx` | Compact `+N nodes · M edges` tag under each AI turn; clicking replays `dsh`'s session log to that exact turn or forks a new branch. |
| **PromptComposer** | `web/src/components/chat/PromptComposer.tsx` | Google-style floating pill input bar showing any canvas-pinned `Focused: <Node> ×` context chip and sending prompts to `dsh` over JSON-RPC. |

## 4. Right Pane — Living SVG Canvas Core

| Component | Path | Purpose |
| :--- | :--- | :--- |
| **CanvasStage** | `web/src/components/canvas/CanvasStage.tsx` | Hosts the `#FDFBD4` dot-grid card, mounts the active surface renderer from the Surface Registry, and shows live `dsh` telemetry (e.g., subagent active pulse). |
| **SvgViewport** | `web/src/components/canvas/SvgViewport.tsx` | Wraps the `<svg>` element in `d3-zoom` for silky pan/zoom, pinch gestures, and programmatic `flyTo(nodeIds)` animations. |
| **FloatingActionBar** | `web/src/components/canvas/FloatingActionBar.tsx` | Contextual Material 3 pill toolbar (`Explain · Expand · Critique · Ask`) anchored near the selected canvas node (`Critique` spawns the Critique Subagent). |
| **SvgNodeCard** | `web/src/components/canvas/primitives/SvgNodeCard.tsx` | Pure-SVG card component rendering Pretext-measured multiline `<text>`/`<tspan>` lines inside shrinkwrapped rounded containers. |
| **InkAnnotationLayer** | `web/src/components/canvas/primitives/InkAnnotationLayer.tsx` | Renders `perfect-freehand` and `roughjs` burnt-amber circles, underlines, and callout arrows emitted by the main agent or Critique Subagent. |

## 5. Surface Renderers (Auto-Selected by AI)

| Renderer | Surface Key | Purpose |
| :--- | :--- | :--- |
| **GraphSurface** | `graph` | Default structured architecture and codebase-grounded (`fs/` + `lsp/`) diagrams laid out by `elkjs` or `d3-force`. |
| **SimulationSurface** | `simulation` | Live computational node graphs with interactive sliders, `mathjs` formula evaluation, and overload bottleneck pulsing. |
| **EditorialSurface** | `editorial` | Explorable explanation sheets where `@chenglou/pretext` (`layoutNextLine`) wraps prose around interactive `visx` charts, `KaTeX` math, and token graphs. |
| **StepperSurface** | `stepper` | Execution and algorithm visualizers with animated array/memory cells, pointer badges (`L`, `Mid`, `R`), synchronized code highlighting, and playback controls. |
| **DecisionSurface** | `decision` | Grounded (`web/` + `mcp/`) spatial 2×2 trade-off matrices and weighted comparison boards with live priority sliders and winner rings. |
| **WireframeSurface** | `wireframe` | Sketchy `roughjs` mobile/web UI mockups with clickable regions for layout swaps and interactive design critique. |
| **TimelineSurface** | `timeline` | Dependency-aware Gantt roadmaps where clicking milestones toggles status (`Done` / `Active` / `At Risk`) and propagates downstream risk highlights. |
| **WhiteboardSurface** | `whiteboard` | Hand-drawn tutor board combining `roughjs` schematics, live response curves, and step-by-step ink callouts. |

## 6. Frontend Engines & State

| Module | Path | Purpose |
| :--- | :--- | :--- |
| **pretextMeasurer** | `web/src/engine/pretextMeasurer.ts` | Wraps `@chenglou/pretext` to cache font metrics (`prepareWithSegments`) and return exact line breaks and `(w, h)` bounding boxes in sub-millisecond time. |
| **layoutSolver** | `web/src/engine/layoutSolver.ts` | Feeds Pretext bounding boxes into `elkjs` (structured/orthogonal) or `d3-force` (organic) and computes clean edge paths via `d3-shape`. |
| **sceneStore** | `web/src/store/sceneStore.ts` | `Zustand` + `immer` client store hydrated from `dsh` session deliverables, handling instant local hover/slider reactivity and syncing user edits back to `dsh`. |
| **svgExporter** | `web/src/engine/svgExporter.ts` | Serializes the active pure-SVG canvas with embedded typography/color styles into a downloadable `.svg` file. |
