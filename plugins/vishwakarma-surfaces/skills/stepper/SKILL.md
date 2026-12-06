---
name: vishwakarma-surface-stepper
description: Algorithm traces, execution playback, array states, pointers, and step-by-step debugging.
---

# Stepper surface

Use `stepper` for state transitions over discrete steps. Put ordered frames, current-frame index, code lines, and playback metadata in `payload.config`. Represent memory cells, pointers, and call frames as nodes with stable ids. Each incremental turn should update only changed state; do not create a duplicate graph for every frame.
