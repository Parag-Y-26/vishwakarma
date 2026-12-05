# Project Vishwakarma — Tech Stack & GitHub Repositories

## 1. AI Harness Engine — Customizing DeepSeek Harness (`dsh`)

**Primary Repo:** [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) · [Docs](https://deepseek-harness.github.io/deepseek-harness/) · [Cordis Primer](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-primer.md)

DeepSeek Harness (`dsh`) is an open-source agent harness built on **Cordis** ("everything is a plugin" spatiotemporal composability). Every capability—tools, LLM providers, durable sessions, context compaction, loop guards, and UI—mounts as a composable plugin on a shared `Context` (`ctx.tools`, `ctx.llm`, `ctx.sessions`, `ctx.deliverables`).

### What Vishwakarma Inherits from `dsh`
- **Durable Replayable Sessions (`packages/session/`):** Append-only session logs with trajectory inspection, fork, and replay—directly powering Vishwakarma's **turn-by-turn canvas time-travel**.
- **Context Compaction & Guards (`packages/compaction/`, `packages/guard/`):** Keeps 20+ turn visual conversations within token budgets and prevents runaway tool loops.
- **Settings, Credentials & MCP (`packages/settings/`, `packages/credentials/`, `packages/mcp/`):** Built-in user settings, API key management, and external MCP tool extensibility.

### How We Customize `dsh` for Vishwakarma
1. **`dsh-plugin-vishwakarma-providers` (extends `packages/llm/`):** Adds clean provider presets for **NVIDIA NIM**, **OpenRouter**, **OpenAI**, **Anthropic**, and **Custom OpenAI-compatible Endpoints** (offline `llama.cpp` / `Ollama` parked for V2).
2. **`dsh-plugin-vishwakarma-canvas` (mounts on `ctx.tools` & `ctx.deliverables`):** Registers the strict `zod`-validated `update_canvas` tool so the AI automatically picks or switches between all 8 surfaces (`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, `whiteboard`) and persists scene snapshots per turn.
3. **Custom Chocolate Truffle Frontend (connects via `packages/api/` & `packages/sdk/`):** Replaces the default chat UI with Vishwakarma's Material 3 split-screen Pure-SVG living canvas.

> **Stability Note:** DeepSeek Harness is currently in developer preview with potential breaking changes. Pin a specific commit/release tag and keep all Vishwakarma logic isolated inside dedicated Cordis plugins rather than modifying core `dsh` internals directly.

## 2. Complete Tech Stack & Verified GitHub Repositories

| Layer | Technology | GitHub Repository | Role in Vishwakarma |
| :--- | :--- | :--- | :--- |
| **Agent Harness** | **DeepSeek Harness (`dsh`)** | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | Core agent loop, Cordis plugin runtime, durable sessions, compaction, MCP, credentials |
| **LLM SDK & Streaming** | **Vercel AI SDK (`ai`)** | [vercel/ai](https://github.com/vercel/ai) | Unified streaming & OpenAI-compatible / Anthropic / OpenAI provider adapters inside our LLM plugin |
| **Schema Validation** | **Zod** | [colinhacks/zod](https://github.com/colinhacks/zod) | Strict discriminated-union validation for `update_canvas` and all 8 surface payloads |
| **Frontend Framework** | **Next.js (React + TS)** | [vercel/next.js](https://github.com/vercel/next.js/) | Split-screen web app shell, TypeScript bundling, API proxy routes |
| **Styling & Primitives** | **Tailwind CSS + Radix Primitives** | [radix-ui/primitives](https://github.com/radix-ui/primitives) | Chocolate Truffle CSS tokens, accessible Material 3 pills, popovers, sliders, dialogs |
| **Client Scene State** | **Zustand + Immer** | [pmndrs/zustand](https://github.com/pmndrs/zustand) · [immerjs/immer](https://github.com/immerjs/immer) | Canonical Scene Graph store, atomic JSON patch reducer, turn-by-turn snapshot scrubbing |
| **Typography & Sizing** | **Pretext (`@chenglou/pretext`)** | [chenglou/pretext](https://github.com/chenglou/pretext) | Zero-DOM multiline text measurement (`prepareWithSegments`, `layoutWithLines`, `layoutNextLine`) for shrinkwrapped SVG nodes & editorial wrap |
| **Math Typesetting** | **KaTeX** | [KaTeX/KaTeX](https://github.com/KaTeX/KaTeX) | Fast, zero-reflow LaTeX math rendering inside Editorial and Whiteboard surfaces |
| **Structured Layout** | **ELKjs** | [kieler/elkjs](https://github.com/kieler/elkjs) | Hierarchical, layered, nested-group, and orthogonal edge layout consuming Pretext `(w, h)` boxes |
| **Organic, Zoom & Scales** | **D3 (`d3-zoom`, `d3-force`, `d3-shape`, `d3-scale`)** | [d3/d3](https://github.com/d3/d3) | Infinite pan/zoom camera, `flyTo()`, force concept webs, Bezier connectors, 2×2 matrix scales |
| **Motion & Physics** | **Motion (`motion/react`)** | [motiondivision/motion](https://github.com/motiondivision/motion) | 60–120fps spring transitions as nodes morph to new layout coordinates after AI patches |
| **Sketchy Wireframes** | **Rough.js** | [rough-stuff/rough](https://github.com/rough-stuff/rough) | Hand-drawn vector strokes for Wireframe and Whiteboard modes |
| **AI Ink Annotations** | **perfect-freehand** | [steveruizok/perfect-freehand](https://github.com/steveruizok/perfect-freehand) | Pressure-sensitive burnt-amber (`#C05800`) circles, underlines, and callout arrows |
| **Embedded SVG Charts** | **visx** | [airbnb/visx](https://github.com/airbnb/visx) | Composable pure-SVG React charts, sparklines, and heatmaps embedded inside canvas nodes |
| **Live Simulation Math** | **math.js** | [josdejong/mathjs](https://github.com/josdejong/mathjs) | Safe sandboxed expression evaluation powering real-time Simulation slider recalculations |

## 3. V1 Model Providers (Configured Inside `dsh-plugin-vishwakarma-providers`)

| Provider | Protocol | Endpoint / Mode | Status |
| :--- | :--- | :--- | :--- |
| **NVIDIA NIM** | OpenAI-compatible | `https://integrate.api.nvidia.com/v1` | V1 Active |
| **OpenRouter** | OpenAI-compatible | `https://openrouter.ai/api/v1` | V1 Active |
| **OpenAI** | Native / OpenAI SDK | Native API | V1 Active |
| **Anthropic** | Native / Anthropic SDK | Native API | V1 Active |
| **Custom Endpoint** | OpenAI-compatible | User-provided `{ baseURL, apiKey, modelId }` | V1 Active |
| **`llama.cpp` / `Ollama`** | OpenAI-compatible | Localhost (`:8080/v1`, `:11434/v1`) | Parked for V2 |

## 4. Quick Install Reference

### Harness Setup (DeepSeek Harness)
```bash
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
```

### Vishwakarma Frontend Packages
```bash
pnpm add @chenglou/pretext elkjs d3 roughjs perfect-freehand mathjs katex motion zustand immer zod ai @ai-sdk/openai-compatible @ai-sdk/openai @ai-sdk/anthropic @visx/shape @visx/scale @visx/group @radix-ui/react-dialog @radix-ui/react-popover @radix-ui/react-slider
```
