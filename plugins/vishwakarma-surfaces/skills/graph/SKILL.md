---
name: vishwakarma-surface-graph
description: Architecture maps, dependency graphs, code blueprints, and directed service relationships.
---

# Graph surface

Use `graph` for systems, entities, dependencies, flows, ownership, and architecture. Prefer stable semantic ids such as `api`, `worker`, and `orders-db`. Add nodes before connecting them. Keep the initial graph to 12 or fewer ungrouped nodes; use `group_nodes` for larger systems. Use `add_edge` only when both endpoints exist, and use labels for protocols or relationship semantics. Do not emit coordinates or SVG.
