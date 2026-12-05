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
5. **50-Turn Token Efficiency (`packages/context/`, `packages/compaction/`):** A Cordis `waterfall` hook strips verbose historical patch JSON and injects one compact canonical Scene Graph summary (~250 tokens) per turn.
6. **Creator Mode Extensibility (`packages/extensions/`):** Users can prompt Vishwakarma to generate and hot-mount brand-new custom SVG surface plugins at runtime.

## 3. The 4-Stage Frontend Canvas Pipeline

1. **Stage 1 — Cordis Event Stream & `zod` Validation:** The Next.js frontend subscribes to `dsh` over `packages/sdk/` (JSON-RPC / WebSocket), receiving chat text tokens, live telemetry (`tool_start`, `subagent_spawn`), and `zod`-validated `update_canvas` patches.
2. **Stage 2 — Pretext Measurement Pass (`@chenglou/pretext`):** `pretextMeasurer.ts` calls `prepareWithSegments(text, font)` (cached) and `layoutWithLines` / `layoutNextLine` in pure math (<1ms, zero DOM reflow) to compute exact line arrays and tight `(width, height)` boxes.
3. **Stage 3 — Deterministic Geometry Solver (`elkjs` / `d3`):** Pretext `(w, h)` boxes feed `elkjs` (Blueprint & Timeline), `d3-scale`/`d3-shape` (Decision & Editorial), or `d3-force`/`d3-delaunay` (Concept Webs).
4. **Stage 4 — Pure-SVG Rendering & Motion:** The Surface Registry (`RENDERERS[scene.surface]`) renders pure SVG `<g>`, `<path>`, and line-by-line `<text>`/`<tspan>` nodes layered with `roughjs`, `perfect-freehand`, `visx`, `KaTeX`, and `mathjs`, while `motion` springs animate transitions and `d3-zoom` flies the camera to `focus` targets.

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

## 6. Recommended Monorepo Structure

```text
vishwakarma/
├── harness/                         # Pinned DeepSeek Harness (dsh) submodule / checkout
├── plugins/                         # Isolated Cordis plugins (safe from upstream dsh updates)
│   ├── vishwakarma-providers/       # NIM, OpenRouter, OpenAI, Anthropic, Custom endpoints
│   ├── vishwakarma-canvas/          # update_canvas zod tool + deliverable snapshots
│   ├── vishwakarma-context/         # Waterfall canonical scene injection + compaction hook
│   ├── vishwakarma-subagents/       # Parallel Critique & Declutter subagents
│   └── vishwakarma-surfaces/        # Per-surface SKILL.md + hot-swappable schema plugins
├── web/                             # Next.js + React + Chocolate Truffle Material 3 UI
│   └── src/
│       ├── app/                     # globals.css (Chocolate Truffle tokens) + page.tsx
│       ├── engine/                  # pretextMeasurer.ts, layoutSolver.ts, formulaRunner.ts, svgExporter.ts
│       ├── store/                   # sceneStore.ts (Zustand + immer synced to dsh SDK)
│       └── components/
│           ├── WorkspaceShell.tsx
│           ├── TopHeaderBar.tsx
│           ├── ProviderSettingsModal.tsx
│           ├── chat/                # ChatPane, MessageBubble, NodeChip, TurnDiffPill, PromptComposer
│           └── canvas/
│               ├── CanvasStage.tsx
│               ├── SvgViewport.tsx
│               ├── FloatingActionBar.tsx
│               ├── primitives/      # SvgNodeCard, InkAnnotationLayer
│               └── surfaces/        # Graph, Simulation, Editorial, Stepper, Decision, Wireframe, Timeline, Whiteboard
├── prototype/
│   └── vishwakarma_showcase.html    # Interactive 7-mode Chocolate Truffle UI prototype
└── docs/                            # TODO.md, AIM.md, rules.md, purpose.md, design.md, architecture.md, techstack.md
```
