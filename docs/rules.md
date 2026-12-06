# Project Vishwakarma — Engineering, Harness & Design Rules

## 1. DeepSeek Harness (`dsh`) & Cordis Plugin Rules
- **Isolate all Vishwakarma code inside Cordis plugins (`plugins/vishwakarma-*`).** Never scatter custom edits across upstream `dsh` core files; pin a specific `dsh` commit/tag because `dsh` is in developer preview.
- **Register reversible effects cleanly.** Every tool, context hook, and event listener must be mounted via `ctx.effect()` or `ctx.on()` so switching surfaces or reloading plugins unwinds state cleanly.
- **Keep the base router prompt lean.** Load per-surface instructions and schemas on demand through `packages/skill/` (`SKILL.md`) rather than stuffing all 8 surfaces into every turn's system prompt.
- **Compact visual history before every LLM call.** Use `ctx.sessions.registerMessageProjection` on `'canvas/updated'` (`plugins/vishwakarma-context`) to strip superseded raw patch JSON on the model-visible session surface without mutating frozen `llm/stream` requests, and inject one concise canonical Scene Graph JSON (~250 tokens) via `agent/pre-step`.
- **Keep plugin TypeScript syntax Node strip-only safe.** Never use TypeScript constructor parameter properties, `enum`, or `namespace` inside `plugins/vishwakarma-*` so Node's native strip-only TypeScript loader in `dsh` activates every plugin cleanly.
- **Use `dsh` native subsystems instead of reinventing them.** Delegate durable turn history/forking to `packages/session/`, patch artifacts to `packages/deliverables/`, credentials to `packages/credentials/`, and background critique/declutter agents to `packages/subagent/`.

## 2. Visual & SVG Engine Rules
- **Never let the LLM write raw SVG coordinates or `<svg>` markup.** The LLM emits strictly typed semantic JSON scene patches (`update_canvas`); frontend solvers compute all `(x, y)` geometry.
- **Zero `<foreignObject>` hacks for core SVG nodes.** Measure all multiline text with `@chenglou/pretext` (`prepareWithSegments` + `layoutWithLines` / `layoutNextLine`) and render crisp native SVG `<text>` / `<tspan>` elements so zooming, panning, and `.svg` export remain pixel-perfect.
- **Measurement always precedes layout.** Every node, pill, and editorial block must pass through Pretext to determine exact `(width, height)` *before* `elkjs` or `d3-force` runs.
- **Never wipe and redraw on incremental turns.** Apply atomic patches (`add_node`, `update_node`, `add_edge`) and spring-animate from previous coordinates to new coordinates.
- **Preserve standalone SVG exportability.** Every visual element rendered on the right canvas must serialize cleanly into a self-contained `.svg` file.

## 3. Automatic Surface Selection & Interactivity Rules
- **Auto-select by default.** The AI chooses the active surface (`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, `whiteboard`) automatically from user intent—do not force the user to manually pick a mode before chatting.
- **Carry over entity IDs across surface transitions.** When upgrading a `graph` into a `simulation` or `timeline`, preserve existing entity `id`s so chat `[Node Chips]` and `dsh` session replay stay tethered.
- **Keep every interactive control real.** No dead buttons, stubbed sliders, or fake telemetry; Simulation sliders must evaluate real formulas (`mathjs`) and update connected nodes immediately.

## 4. AI & Multi-Provider Rules
- **Validate every AI patch with `zod` before touching state.** Malformed tool calls must fail gracefully without corrupting the canonical scene store.
- **Keep provider adapters strictly inside `plugins/vishwakarma-providers`.** Frontend UI components must never import provider SDKs directly or expose user API keys in client logs.
- **Maintain OpenAI-compatible contracts.** All V1 providers (NVIDIA NIM, OpenRouter, OpenAI, Anthropic, Custom Endpoints) must work through the same `update_canvas` tool contract so offline `llama.cpp` and `Ollama` can be plugged in later without refactoring.

## 5. Design System Rules (Chocolate Truffle + Material 3)
- **Strict palette discipline:** Use only the Chocolate Truffle tokens (`#FDFBD4` canvas cream, `#38240D` espresso ink/CTAs, `#713600` cocoa structure, `#C05800` burnt amber focus/warnings) and their defined tonal alpha tints.
- **Tonal elevation over harsh borders:** Separate panels using floating `24px` rounded cards over `#F4EFE4` backdrop rather than dark 1px split lines.
- **Typography floors:** Use `Inter` for prose/UI and `JetBrains Mono` for edge pills, code traces, and telemetry. Maintain WCAG ≥4.5:1 text contrast on all cards and pills.

## 6. State & Code Quality Rules
- **Sync user edits back to `dsh`.** If the user edits a node, drags a slider, or toggles a milestone on the canvas, push the updated state to `sceneStore.ts` and the active `dsh` session context immediately.
- **Strict TypeScript everywhere:** No `any` on scene schemas, Cordis service types, patch reducers, or provider configs.
