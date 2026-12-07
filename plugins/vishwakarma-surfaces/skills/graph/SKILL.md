---
name: vishwakarma-surface-graph
description: Architecture maps, dependency graphs, code blueprints, and directed service relationships.
---

# Graph surface

Use `graph` for systems, entities, dependencies, flows, ownership, and architecture. Prefer stable semantic ids such as `api`, `worker`, and `orders-db`. Add nodes before connecting them. Keep the initial graph to 12 or fewer ungrouped nodes; use `group_nodes` for larger systems. Use `add_edge` only when both endpoints exist, and use labels for protocols or relationship semantics. Do not emit coordinates, raw SVG, or standalone `.html` files on disk.

## When to switch surfaces (`action: "switch_surface"`)

If the user's request is better served by another Vishwakarma surface, immediately call `update_canvas` with `action: "switch_surface"` instead of staying on `graph`:
- **`simulation`**: Interactive sliders, adjustable inputs/variables, or live formula outputs. Pass `payload.nodes`, `payload.edges`, and `payload.config` with `{ title, unit, variables: [{ id, label, value, min, max, step, unit }], formulas: { [nodeId]: mathjsExpr }, capacities: { [nodeId]: number } }`.
- **`stepper`**: Step-by-step sequences or animated algorithm/process frames.
- **`decision`**: Trade-off matrices and weighted comparisons.
- **`timeline`**: Roadmaps, milestones, and schedules.
- **`editorial`**: Structured visual explainers and briefings.
- **`wireframe`**: UI layout mockups.
- **`whiteboard`**: Freeform sketches and brainstorming.
