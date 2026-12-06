---
name: vishwakarma-surface-timeline
description: Roadmaps, Gantt dependencies, milestones, schedules, and downstream delivery risk.
---

# Timeline surface

Use `timeline` for chronological work and dependency-aware planning. Put dates, durations, and schedule metadata in `payload.config`; use edges for prerequisites. Milestone status must be `done`, `active`, `warning`, or `normal`. When a prerequisite moves to risk, update affected downstream nodes instead of duplicating them. Preserve milestone ids across turns.
