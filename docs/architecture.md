# Project Vishwakarma — Technical Architecture

## 1. High-Level System Overview

Vishwakarma pairs a **customized DeepSeek Harness (`dsh`)** backend (built on Cordis's "everything is a plugin" runtime) with a **Next.js + TypeScript Chocolate Truffle frontend** running a **4-stage measurement-first pure-SVG pipeline**.

```mermaid
flowchart LR
  U["User Prompt or Canvas Click"] --> SDK["dsh API / JSON-RPC SDK"]
  SDK --> CTX["Cordis Context Waterfall (Compact Scene + Compaction)"]
  CTX --> PROV["dsh-plugin-vishwakarma-providers (NIM, OpenRouter, OpenAI, Anthropic, Custom)"]
  PROV --> CORE["dsh Core Agent + Skills + Subagents (fs, lsp, web, mcp)"]
  CORE --> CANVAS["dsh-plugin-vishwakarma-canvas (update_canvas + Deliverables + Session Log)"]
  CANVAS -->|"Live Cordis Events"| STORE["Zustand + Immer Scene Store"]
  STORE --> PT["@chenglou/pretext Measurement (<1ms)"]
  PT --> SOLVER["Layout Solver (elkjs / d3-force / d3-scale)"]
  SOLVER --> SVG["Pure-SVG Surface Renderer + Motion + d3-zoom"]
  SVG -->|"Slider / Click / Fork"| SDK
```

## 2. Getting Maximum Leverage from DeepSeek Harness (`dsh`)

Instead of rebuilding agent plumbing from scratch, Vishwakarma mounts dedicated Cordis plugins inside `plugins/vishwakarma-*` (against a pinned `dsh` commit) and inherits six core `dsh` subsystems:

1. **Hot-Swappable Surface Plugins + Skills (`packages/skill/`, `ctx.effect()`):** Each of the 8 surfaces ships as a lightweight `SKILL.md` + Cordis plugin. The base router stays compact, loading only the active surface's schema when needed and unmounting cleanly on switch.
2. **Free Time-Travel & Multiverse Forking (`packages/session/`, `packages/deliverables/`):** Every `update_canvas` patch is persisted as a turn deliverable in `dsh`'s append-only session log. Clicking a past turn replays the exact canvas; clicking **Fork** branches a parallel architecture without losing history.
3. **Grounded Visual Intelligence (`packages/fs/`, `packages/lsp/`, `packages/web/`, `packages/mcp/`):** Real codebase imports/types drive accurate Blueprints, while live web/MCP research grounds 2×2 Decision Matrices with real benchmarks.
4. **Parallel Architect + Critic Subagents (`packages/subagent/`, `packages/team/`):** Clicking `Critique` on a node spawns a background Critique Subagent that stress-tests bottlenecks and draws burnt-amber `perfect-freehand` warning circles directly on the canvas; a Declutter Subagent auto-groups crowded graphs (>12 nodes).
5. **50-Turn Token Efficiency (`packages/context/`, `packages/compaction/`):** `plugins/vishwakarma-context` registers a `SessionMessageProjection` on `'canvas/updated'` to strip superseded raw patch JSON from model-visible messages (keeping original events intact) and injects one compact canonical Scene Graph summary (~250 tokens) via `agent/pre-step`.
6. **Creator Mode Extensibility (`packages/extensions/`):** Users can prompt Vishwakarma to generate and hot-mount brand-new custom SVG surface plugins at runtime.

## 3. The 4-Stage Frontend Canvas Pipeline

1. **Stage 1 — Cordis Event Stream & `zod` Validation (`web/src/types/scene.ts`, `web/src/store/sceneStore.ts`):** The Next.js frontend validates `CanvasUpdate` patches and `CordisStreamEvent` streams (`tool_start`, `tool_end`, `subagent_spawn`, `subagent_done`, `deliverable_patch`) against strict `zod` schemas (`CanvasUpdateSchema`) before applying atomic `Zustand` + `immer` updates (Phase 1 ships local `PHASE1_DEMO_STEPS` playback in `web/src/engine/demoPatches.ts`; Phase 2 connects live `dsh` `packages/sdk/` streaming).
2. **Stage 2 — Pretext Measurement Pass (`web/src/engine/pretextMeasurer.ts`):** Calls `ensureFontsLoaded()` and `@chenglou/pretext` (`prepareWithSegments(text, font)`, `layoutWithLines`, and `layoutNextLine`) with bounded caching (and deterministic headless fallback for SSR/Node tests) in sub-millisecond pure math (zero DOM reflow) to compute exact line arrays, edge/kind pill dimensions, and outer `(width, height)` card boxes.
3. **Stage 3 — Deterministic Geometry Solver (`web/src/engine/layoutSolver.ts`):** Imports `ELK` from `elkjs/lib/elk.bundled.js` (self-contained worker bundle safe for Next.js SSR/browser without `web-worker`) and `line` / `curveBasis` from `d3`. Consumes Pretext `(width, height)` node boxes and `measureEdgePill` dimensions, supports nested `SceneGroup` compound flattening, filters dangling edges, and emits unified absolute `PositionedNode`, `PositionedGroup`, and `RoutedEdge` SVG paths with `labelPosition` midpoints.
4. **Stage 4 — Pure-SVG Rendering & Motion (`web/src/components/canvas/`):** `CanvasStage.tsx` orchestrates async font/measure/layout runs (with version cancellation) inside `SvgViewport.tsx` (`d3-zoom` pan/zoom, SVG `<pattern>` dot grid, programmatic `flyTo` / `fitToContent`) rendering `SvgEdgeLayer.tsx`, `SvgNodeCard.tsx` (`motion/react` springs with `{ stiffness: 240, damping: 26 }` and native `<text>`/`<tspan>`), and pure-SVG burnt-amber annotations—while Phase 3–4 extend the Surface Registry with `roughjs`, `perfect-freehand`, `visx`, `KaTeX`, `mathjs`, and standalone `.svg` style embedding.

## 4. Automatic Surface Selection & Scene Patch Protocol

```ts
type CanvasUpdate =
  | {
      action: 'switch_surface';
      surface: 'graph' | 'simulation' | 'editorial' | 'stepper' | 'decision' | 'wireframe' | 'timeline' | 'whiteboard';
      reason: string;
      carryOverIds?: string[];
      payload: SurfacePayload;
    }
  | {
      action: 'patch_scene';
      ops: Array<
        | { op: 'add_node'; node: SceneNode }
        | { op: 'update_node'; id: string; changes: Partial<SceneNode> }
        | { op: 'remove_node'; id: string }
        | { op: 'add_edge'; edge: SceneEdge }
        | { op: 'group_nodes'; groupId: string; label: string; nodeIds: string[] }
        | { op: 'add_annotation'; targetId: string; style: 'circle' | 'arrow' | 'underline'; note?: string }
        | { op: 'focus'; nodeIds: string[] }
      >;
    };
```

## 5. Multi-Provider AI Gateway (`dsh-plugin-vishwakarma-providers`)

All provider traffic runs through `dsh` (zero browser CORS issues, keys managed by `packages/credentials/`):

| Provider | Adapter | Base URL | Status |
| :--- | :--- | :--- | :--- |
| **NVIDIA NIM** | `@ai-sdk/openai-compatible` | `https://integrate.api.nvidia.com/v1` | V1 Active |
| **OpenRouter** | `@ai-sdk/openai-compatible` | `https://openrouter.ai/api/v1` | V1 Active |
| **OpenAI** | `@ai-sdk/openai` | Native | V1 Active |
| **Anthropic** | `@ai-sdk/anthropic` | Native | V1 Active |
| **Custom Endpoint** | `@ai-sdk/openai-compatible` | User-provided `baseURL` + `apiKey` + `modelId` | V1 Active |
| **Offline (`llama.cpp` / `Ollama`)** | `@ai-sdk/openai-compatible` | `127.0.0.1:8080/v1`, `127.0.0.1:11434/v1` | On hold for V2 |

## 6. Monorepo Structure (Current & Phased Modules)

```text
vishwakarma/
├── harness.lock.json                # Pinned DeepSeek Harness commit (0.2.3-alpha.4)
├── scripts/setup-harness.sh         # Clones & builds pinned dsh into gitignored harness/
├── cordis.yml                       # Cordis plugin configuration
├── plugins/                         # Isolated Cordis plugins (safe from upstream dsh updates)
│   ├── vishwakarma-providers/       # NIM, OpenRouter, OpenAI, Anthropic, Custom adapters + model discovery
│   ├── vishwakarma-canvas/          # CanvasService, update_canvas tool, durable canvas/updated events & scene reducer
│   ├── vishwakarma-context/         # SessionMessageProjection raw-patch compaction + agent/pre-step canonical summary
│   ├── vishwakarma-subagents/       # Parallel Critique (burnt-amber circles) & Declutter (>12 node clusters) subagents
│   ├── vishwakarma-grounded/        # In-process TypeScript ctx.lsp + codebase_to_blueprint (fs+lsp) & research_to_decision (web+mcp)
│   ├── vishwakarma-surfaces/        # 8 surface SKILL.md packs + hot-swappable SurfaceSkillController
│   ├── vishwakarma-creator/         # Creator Mode custom pure-SVG surface template registry (Cordis events)
│   └── vishwakarma-unlimited-svg/   # On-demand image-to-SVG specialist (deliverables + compact manifest)
├── web/                             # Next.js + React + Chocolate Truffle Material 3 UI
│   ├── vitest.config.mts            # Vitest node test runner configuration
│   └── src/
│       ├── app/                     # globals.css, layout.tsx, page.tsx, api/dsh/* (incl. models, sessions, session/fork), api/unlimited-svg/*
│       ├── lib/                     # dshClient.ts, dshEvents.ts, providers.ts, nodeChips.ts, inkStrokes.ts, canvasSubagents.ts, canvasSync.ts, sessionBranching.ts, branchTranscripts.ts, unlimitedSvg*
│       ├── server/                  # dshRuntime.ts, notifications.ts, providerModels.ts (+ unit & dsh SDK integration tests)
│       ├── types/                   # scene.ts (strict Zod + TS scene contracts) & scene.test.ts
│       ├── engine/                  # pretextMeasurer.ts, layoutSolver.ts, demoPatches.ts, svgExporter.ts, surfaces/*
│       ├── store/                   # sceneStore.ts (Zustand + immer) & sceneStore.test.ts
│       └── components/
│           ├── WorkspaceShell.tsx
│           ├── TopHeaderBar.tsx
│           ├── ProviderSettingsModal.tsx
│           ├── ModelSelectMenu.tsx
│           ├── chat/                # ChatComposer.tsx, NodeChip.tsx, TurnDiffPill.tsx (turn scrub + fork), AgentTracePanel.tsx, ChatMessageContent.tsx, SlashCommandMenu.tsx
│           └── canvas/
│               ├── CanvasStage.tsx
│               ├── SvgViewport.tsx
│               ├── FloatingActionBar.tsx    # Anchored M3 Explain · Expand · Critique · Ask · Rename · Delete toolbar
│               ├── primitives/              # SvgNodeCard.tsx, SvgEdgeLayer.tsx, InkAnnotationLayer.tsx
│               └── surfaces/                # SurfaceDispatcher + 7 specialized pure-SVG surfaces & interactive HUDs
└── docs/                            # AIM.md, architecture.md, SYSTEM_DESIGN.md, design.md, rules.md, WORKFLOW.md, TODO.md, DECISIONS.md, purpose.md, techstack.md
```
