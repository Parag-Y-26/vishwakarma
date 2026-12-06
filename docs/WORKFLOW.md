# Project Vishwakarma — Engineering Workflow

This document defines the mandatory document-driven development loop, quality gates, and verification commands for all contributors and agents working on Vishwakarma.

---

## 1. Canonical Documentation Map

To preserve existing links and avoid case-insensitive filename conflicts on Windows, Vishwakarma uses both the original lowercase product docs and uppercase engineering specifications:

| Document | Role |
| :--- | :--- |
| [AIM.md](./AIM.md) | Product mission, problem thesis, V1 success criteria, and non-goals |
| [design.md](./design.md) | Chocolate Truffle + Material 3 palette, typography, spacing, and motion specs |
| [architecture.md](./architecture.md) | Cordis plugin architecture, 4-stage SVG pipeline, `CanvasUpdate` protocol, monorepo layout |
| [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md) | State persistence, HTTP/RPC/tool APIs, credentials, scaling budgets, security, error handling |
| [rules.md](./rules.md) | Non-negotiable harness, SVG, surface-selection, AI, palette, and TypeScript rules |
| [WORKFLOW.md](./WORKFLOW.md) | This task-execution loop, quality checklist, and verification commands |
| [TODO.md](./TODO.md) | Canonical task checklist across Phases 0–4 and Parked V2 items (`[ ]`, `[~]`, `[x]`, `[!]`) |
| [DECISIONS.md](./DECISIONS.md) | Chronological log of architectural and engineering decisions (what, why, date) |
| [purpose.md](./purpose.md) | Component and plugin single-responsibility ownership map |
| [techstack.md](./techstack.md) | Verified technology stack, DeepSeek Harness subsystems, and install reference |

---

## 2. Standard Task Work Loop

Follow every step below for every task—never skip steps even for small fixes:

1. **Read Context First:** Inspect [rules.md](./rules.md), [architecture.md](./architecture.md), [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md), and [TODO.md](./TODO.md) before editing code.
2. **Claim Next Task:** Pick the next ready item in [TODO.md](./TODO.md) and mark it `[~]` (or `[!]` with a blocker note if blocked).
3. **Write a 3-Line Plan:** Before writing code, state:
   - Target files/modules to change
   - Core implementation approach and contract impact
   - Verification command/test plan
4. **Implement Small & Clean:**
   - Keep Vishwakarma backend code strictly inside `plugins/vishwakarma-*` (never edit upstream `harness/` core).
   - Keep frontend pure-SVG layout/typography inside `web/src/engine/`, state in `web/src/store/`, shared contracts in `web/src/types/`, and UI in `web/src/components/`.
   - Keep functions small, cohesive, and free of duplicated logic.
5. **Run Quality Check Gate (Section 3):** Verify every quality rule passes before considering the task done.
6. **Run Automated Verification (Section 4):** Execute typecheck, unit tests, and build; fix any failures immediately.
7. **Update `TODO.md`:** Mark the completed task `[x]` and append any newly discovered follow-up tasks or edge-case fixes.
8. **Update Living Docs:** If schemas, components, architecture, or behavior changed, update `architecture.md`, `SYSTEM_DESIGN.md`, `design.md`, `purpose.md`, and log major trade-offs in `DECISIONS.md`.
9. **Report Concise Progress:** Summarize verified file paths, symbol names, and observed command output in plain language.

---

## 3. Quality Check Gate (Mandatory Before `[x]`)

Every item must pass before marking a task complete:

- [ ] **Architecture & Rules Compliance:** Follows [rules.md](./rules.md), [architecture.md](./architecture.md), and [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md).
- [ ] **Measurement-First Pure SVG:** Zero `<foreignObject>` in core SVG nodes; `@chenglou/pretext` computes `(width, height)` before `elkjs` / `d3` layout runs; elements remain standalone `.svg` exportable.
- [ ] **Strict TypeScript & Zod Validation:** Zero `any` in scene schemas, reducers, Cordis plugins, or provider configs; boundary inputs validated with `zod`.
- [ ] **Design System Fidelity:** Uses Chocolate Truffle CSS/Tailwind tokens (`#FDFBD4`, `#38240D`, `#713600`, `#C05800`, `#F4EFE4`) and `Inter` / `JetBrains Mono`.
- [ ] **Code Hygiene:** No duplicate logic, no dead code, no hardcoded secrets/API keys, small single-purpose functions.
- [ ] **Edge Cases & Error Handling:** Handles empty inputs, missing node/edge IDs, malformed payloads, unloaded fonts, and offline `dsh` standby gracefully.
- [ ] **Tests Present & Passing:** Critical logic (`pretextMeasurer`, `layoutSolver`, `sceneStore`, Zod schemas) has deterministic unit tests.
- [ ] **Cordis Lifecycle Cleanliness (Plugins):** Effects, tools, and hooks mount inside `ctx.effect()` / `ctx.on()` for clean teardown.

---

## 4. Workspace Verification Commands

Run from `vishwakarma/` unless noted otherwise:

| Check | Command | Notes |
| :--- | :--- | :--- |
| **Workspace Typecheck** | `pnpm typecheck` | Runs `pnpm -r typecheck` across `web` and `plugins/*` |
| **Web Typecheck** | `pnpm --filter @vishwakarma/web typecheck` | Runs `tsc --noEmit` inside `web/` |
| **Web Unit Tests** | `pnpm --filter @vishwakarma/web test` | Runs `vitest run` (`web/vitest.config.mts`, unit + pipeline suite) |
| **Web Production Build** | `pnpm --filter @vishwakarma/web build` | Runs `next build` |
| **Harness Checkout & Build** | `pnpm setup:harness` | Runs `bash scripts/setup-harness.sh` (requires bash / Git Bash / WSL on Windows) |

---

## 5. Communication & Sync Discipline

- State only observed file paths, symbol names, behaviors, and post-edit test/build results.
- Flag uncertainties, environment blocks (e.g., Windows bash requirement for `setup-harness.sh`), or Phase gaps explicitly rather than guessing silently.
- Never allow code and `docs/` to drift out of sync.
