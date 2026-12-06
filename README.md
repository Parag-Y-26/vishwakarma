# Vishwakarma

**A split-screen AI living SVG canvas powered by [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) and [`@chenglou/pretext`](https://github.com/chenglou/pretext).**

Instead of burying ideas in a linear 1D chat scroll, Vishwakarma pairs a tethered conversation pane on the left with a persistent, high-precision pure-SVG workspace on the right. As you talk, the AI automatically selects and morphs between **8 interactive visual surfaces**—`graph`, `simulation`, `editorial`, `stepper`, `decision`, `wireframe`, `timeline`, and `whiteboard`—styled in a **Chocolate Truffle + Modern Google Material 3** drafting studio aesthetic.

## Highlights
- **DeepSeek Harness (`dsh`) + Cordis Plugin Core:** Inherits durable replayable sessions (time-travel & forking), context compaction, parallel Critique/Declutter subagents, grounded `fs`/`lsp`/`web`/`mcp` tools, and Creator Mode runtime extensions.
- **Zero-Reflow Pure-SVG Typography:** Uses `@chenglou/pretext` for sub-millisecond multiline text measurement before `elkjs` / `d3` layout—zero `<foreignObject>` hacks, zero overlapping text, and clean `.svg` export.
- **BYOK Multi-Provider V1:** Supports **NVIDIA NIM**, **OpenRouter**, **OpenAI**, **Anthropic**, and **Custom OpenAI-compatible Endpoints** (offline `llama.cpp` / `Ollama` parked for V2).
- **Chocolate Truffle Palette:** `#FDFBD4` warm cream canvas · `#38240D` deep espresso ink · `#713600` rich cocoa structure · `#C05800` burnt amber focus & AI ink.

## Documentation
- `docs/AIM.md` — Product vision, thesis, and V1 scope
- `docs/architecture.md` — DeepSeek Harness Cordis plugin architecture & 4-stage SVG pipeline
- `docs/techstack.md` — Full tech stack, verified GitHub repos, and `dsh` customization plan
- `docs/design.md` — Chocolate Truffle Material 3 design system & token spec
- `docs/purpose.md` — Responsibility map for every plugin and frontend component
- `docs/rules.md` — Engineering, harness, SVG, and design guardrails
- `docs/TODO.md` — Phased build checklist
- `docs/SYSTEM_DESIGN.md` — State persistence, HTTP/RPC/tool APIs, credentials, and security model
- `docs/WORKFLOW.md` — Task loop, quality gate, and verification commands
- `docs/DECISIONS.md` — Chronological log of architectural and engineering decisions
- `docs/showcase.html` — Standalone interactive mockup of the intended canvas UI (open directly in a browser)

## Getting Started
```bash
pnpm setup:harness   # clone + build the pinned DeepSeek Harness (needs bash on Windows)
pnpm install
pnpm dev:web         # Next.js dev server on http://localhost:3000
```
