---
name: vishwakarma-surface-simulation
description: Interactive formulas, slider models, capacity/throughput/rate simulations, and live mathjs diagrams.
---

# Simulation surface

Use `simulation` via `update_canvas({ action: "switch_surface", surface: "simulation", ... })` whenever the user asks for interactive sliders, adjustable inputs/variables, or live outputs that recompute as inputs change. Never write standalone `.html` files on disk.

## Exact `payload.config` schema (parsed by `simulationEngine.ts`)

Provide `payload.nodes`, `payload.edges` (for directed process flow arrows), and `payload.config` with:
- `title` (`string`): Title displayed at the top of the simulation board.
- `unit` (`string`): Output unit displayed on cards (e.g., `"μmol/m²/s"`, `"units/s"`, `"req/s"`).
- `variables` (`Array<{ id, label, value, min, max, step, unit }>`): Rendered as live interactive sliders. Variable `id`s must be valid identifiers (letters, digits, underscores, e.g. `light_intensity`, `co2_level`).
- `formulas` (`Record<nodeId, string>`): Safe `mathjs` expressions referencing variable `id`s (e.g. `min(...)`, `max(...)`, arithmetic). Never use JavaScript statements.
- `capacities` (`Record<nodeId, number>`): Positive max capacity per `nodeId` (utilization `>= 85%` highlights the card in `#C05800` burnt amber).

## Worked example

```json
{
  "action": "switch_surface",
  "surface": "simulation",
  "reason": "Interactive photosynthesis model with live light and CO2 sliders",
  "payload": {
    "nodes": [
      { "id": "light-reactions", "label": "Light Reactions", "subtitle": "Thylakoid", "kind": "stage" },
      { "id": "atp-output", "label": "ATP Output", "subtitle": "Energy carrier", "kind": "metric" },
      { "id": "nadph-output", "label": "NADPH Output", "subtitle": "Electron carrier", "kind": "metric" },
      { "id": "glucose-output", "label": "Glucose Synthesis", "subtitle": "Calvin Cycle", "kind": "output" }
    ],
    "edges": [
      { "id": "e1", "source": "light-reactions", "target": "atp-output", "label": "Photophosphorylation" },
      { "id": "e2", "source": "light-reactions", "target": "nadph-output", "label": "Electron transport" },
      { "id": "e3", "source": "atp-output", "target": "glucose-output", "label": "18 ATP" },
      { "id": "e4", "source": "nadph-output", "target": "glucose-output", "label": "12 NADPH" }
    ],
    "config": {
      "title": "Interactive Photosynthesis Simulation",
      "unit": "μmol/s",
      "variables": [
        { "id": "light_intensity", "label": "Light Intensity", "value": 60, "min": 0, "max": 100, "step": 5, "unit": "%" },
        { "id": "co2_level", "label": "CO2 Concentration", "value": 400, "min": 100, "max": 1000, "step": 25, "unit": "ppm" }
      ],
      "formulas": {
        "light-reactions": "light_intensity * 0.9",
        "atp-output": "light_intensity * 0.65",
        "nadph-output": "light_intensity * 0.45",
        "glucose-output": "min(light_intensity * 0.5, co2_level * 0.08)"
      },
      "capacities": {
        "light-reactions": 100,
        "atp-output": 75,
        "nadph-output": 55,
        "glucose-output": 60
      }
    }
  }
}
```
