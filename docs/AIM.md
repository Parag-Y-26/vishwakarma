# Project Vishwakarma — AIM & Product Vision

## Core Mission
Transform AI conversation from a passive, linear 1D scroll of text into a **grounded, self-extending, interactive visual intelligence workbench**. In **Vishwakarma**, talking to an AI simultaneously drafts, reshapes, simulates, and annotates a persistent pure-SVG canvas—powered underneath by a customized **DeepSeek Harness (`dsh`)** Cordis plugin engine.

## The Problem We Are Solving
- **Linear chat loses structure:** Complex architectures, trade-offs, math, code traces, and project plans quickly get buried in walls of scrolling text.
- **Static diagrams die immediately:** Even when existing AI tools output Mermaid charts or images, they are static, isolated snapshots—you cannot click a node to critique it, drag a slider to stress-test it, or fork an architecture mid-conversation.
- **Disconnected visuals hallucinate:** Most AI diagrammers only see chat text rather than real repositories, language servers, or live web research.
- **SVG text layout is historically brittle:** Relying on `<foreignObject>` or LLM-guessed pixel coordinates produces clipped labels, overlapping boxes, and broken exports.

## Product Thesis
1. **Stateful Co-Editing & Time-Travel Over One-Off Generation:** The chat (left) and living canvas (right) share a single canonical scene backed by `dsh`'s durable append-only session log (`packages/session/`). Every turn patches and morphs the workspace, supports instant time-travel replay, and lets you fork competing branches.
2. **Automatic Surface Selection via Composable Skills:** The user never has to pick a diagram type manually. Each canvas surface (`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, `whiteboard`) is a hot-swappable Cordis plugin + `dsh` Skill loaded on demand.
3. **Grounded Visual Intelligence:** Leveraging `dsh`'s built-in `fs/`, `lsp/`, `web/`, `mcp/`, and `subagent/` subsystems lets Vishwakarma draw accurate diagrams from real codebases, live web benchmarks, and parallel red-team critic agents.
4. **Sub-Pixel Precision Meets Dynamic Creativity:** Combining `@chenglou/pretext` (zero-DOM multiline text measurement) with deterministic layout solvers (`elkjs`, `d3-force`) and expressive vector libraries (`roughjs`, `perfect-freehand`, `visx`) makes the canvas both architecturally exact and creatively fluid.
5. **Provider Freedom (BYOK) & Runtime Extensibility:** Users bring their own models (NVIDIA NIM, OpenRouter, OpenAI, Anthropic, Custom Endpoints) and can even create custom SVG surfaces at runtime via `dsh` Creator Mode (`packages/extensions/`).

## V1 Success Criteria
- A user can hold a 20+ turn conversation (protected by `dsh` context compaction) where the canvas smoothly morphs across at least 3 different surface types automatically with zero overlapping text.
- Clicking any chat chip or canvas node links context bidirectionally, and clicking `Critique` spawns a `dsh` subagent that annotates the canvas in real time.
- Clicking any past turn replays that exact canvas state from `dsh`'s session log, and every canvas exports cleanly as a standalone `.svg`.
- Users can switch AI providers (NIM, OpenRouter, OpenAI, Anthropic, Custom) through `dsh` credentials/settings without changing app behavior.

## Explicit V1 Non-Goals (On Hold)
- **Offline Local Models (`llama.cpp`, `Ollama`):** Parked for V2 so V1 ships rapidly as a web app; `dsh-plugin-vishwakarma-providers` keeps everything OpenAI-compatible for drop-in local support later.
- **Native Desktop Packaging:** Deferred alongside offline local model execution.
- **Multi-User Real-Time Collaboration (CRDTs):** V1 focuses on a single-user AI co-architect experience first.
