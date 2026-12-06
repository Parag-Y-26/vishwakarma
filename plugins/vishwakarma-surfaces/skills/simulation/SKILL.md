---
name: vishwakarma-surface-simulation
description: Interactive formulas, capacity models, throughput, latency, and bottleneck simulations.
---

# Simulation surface

Use `simulation` when values should change as inputs vary. Preserve entity ids from the related graph. Put machine-readable formulas, variables, ranges, and units in `payload.config`; use nodes for components and edges for flow. Formulas must be expressions, never JavaScript statements. Mark capacity risks with `warning` and explain the limiting assumption in chat. Do not evaluate formulas in the tool call.
