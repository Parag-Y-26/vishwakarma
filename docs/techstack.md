# Project Vishwakarma — Tech Stack & GitHub Repositories

## 1. AI Harness Engine — Customizing DeepSeek Harness (`dsh`)

**Primary Repo:** [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) · [Docs](https://deepseek-harness.github.io/deepseek-harness/) · [Cordis Primer](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-primer.md)

DeepSeek Harness (`dsh`) is an open-source agent harness built on **Cordis** ("everything is a plugin" spatiotemporal composability). Every capability—tools, LLM providers, durable sessions, context compaction, loop guards, and UI—mounts as a composable plugin on a shared `Context` (`ctx.tools`, `ctx.llm`, `ctx.sessions`, `ctx.deliverables`).

### Default On-Demand Image-to-SVG Specialist: `baidu/Unlimited-SVG`
- **Repos:** [baidu/Unlimited-SVG (GitHub)](https://github.com/baidu/Unlimited-SVG/) · [baidu/Unlimited-SVG (Hugging Face)](https://huggingface.co/baidu/Unlimited-SVG) · [Live Studio Space](https://huggingface.co/spaces/baidu/Unlimited-SVG)
- **Why It's Built In:** MIT-licensed multimodal MoE model (~0.5B active parameters/token, ~6.7 GB weights) built on DeepEncoder that compresses a `2048 × 2048` image into 1,024 vision tokens and streams structured, grouped, editable `<svg>` up to 30,000 tokens in real time via vLLM or SGLang.
- **Zero-Overhead Activation (`plugins/vishwakarma-unlimited-svg`):** Mounted by default in `cordis.yml` with `activateOnImageOnly: true`. It stays completely dormant on text-only turns and activates **only** when a user uploads or pastes an image in chat—preprocessing the image to a `2048 × 2048` gray (`#7F7F7F`) canvas with white alpha compositing and streaming live interactive vector layers onto the `traced_svg` surface.

### How We Customize `dsh` for Vishwakarma
1. **`plugins/vishwakarma-providers` (extends `packages/llm/`):** Adds clean provider presets for **NVIDIA NIM**, **OpenRouter**, **OpenAI**, **Anthropic**, and **Custom OpenAI-compatible Endpoints** (offline text LLMs `llama.cpp` / `Ollama` parked for V2).
2. **`plugins/vishwakarma-canvas` (mounts on `ctx.tools` & `ctx.deliverables`):** Registers the strict `zod`-validated `update_canvas` tool so the AI automatically picks or switches between all 8 surfaces (`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, `whiteboard`) and persists scene snapshots per turn.
3. **`plugins/vishwakarma-unlimited-svg` (hooks `turn/before-llm`):** Conditionally routes uploaded image attachments to `baidu/Unlimited-SVG` (`<image> SVG:`), using low temperature (`0.1`) for diagrams/CAD/UI and higher temperature (`0.6`) for photos.

## 2. Complete Tech Stack & Verified GitHub Repositories

| Layer | Technology | GitHub Repository | Role in Vishwakarma |
| :--- | :--- | :--- | :--- |
| **Agent Harness** | **DeepSeek Harness (`dsh`)** | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | Core agent loop, Cordis plugin runtime, durable sessions, compaction, MCP, credentials |
| **Image-to-SVG Model** | **Baidu Unlimited-SVG** | [baidu/Unlimited-SVG](https://github.com/baidu/Unlimited-SVG/) | Default on-demand multimodal model converting uploaded images into live, structured, editable SVG |
| **LLM SDK & Streaming** | **Vercel AI SDK (`ai`)** | [vercel/ai](https://github.com/vercel/ai) | Unified streaming & OpenAI-compatible / Anthropic / OpenAI provider adapters |
| **Schema Validation** | **Zod** | [colinhacks/zod](https://github.com/colinhacks/zod) | Strict discriminated-union validation for `update_canvas` and all surface payloads |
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

## 3. Serving `baidu/Unlimited-SVG` (Optional Self-Hosted vLLM Backend)
```bash
vllm serve baidu/Unlimited-SVG --host 0.0.0.0 --port 8000
```
Point **Provider Settings → baidu/Unlimited-SVG Endpoint** to `http://127.0.0.1:8000/v1` (or your hosted vLLM/SGLang URL).
