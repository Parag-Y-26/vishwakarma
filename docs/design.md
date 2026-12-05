# Project Vishwakarma — UI/UX Design Specification

## 1. Visual Direction
**Modern Google Material 3 Expressive** (inspired by Gemini and NotebookLM) infused with the **Chocolate Truffle** palette. The interface feels like a warm, sunlit architect's drafting studio—airy floating `24px` rounded cards, soft tonal elevation instead of harsh borders, pill-shaped controls, and surgical vector typography.

## 2. Chocolate Truffle Color Tokens

| Token | Value | Role |
| :--- | :--- | :--- |
| `--cream` | `#FDFBD4` | Primary right-pane SVG drafting canvas surface |
| `--espresso` | `#38240D` | Primary ink, headings, `Export SVG` button, circular Send button, edge label pills |
| `--cocoa` | `#713600` | Secondary structural lines, connector arrows, node borders, metadata, dot-grid dots (22% opacity) |
| `--amber` | `#C05800` | Active highlights, focused node rings, `+diff` pills, warning/bottleneck states, `perfect-freehand` AI ink |
| `--backdrop` | `#F4EFE4` | Warm stone-cream app shell behind the two floating cards |
| `--surface-card` | `#FFFFFF` | Left chat pane surface, elevated SVG node cards, floating toolbars |
| `--tonal` | `rgba(113, 54, 0, 0.08)` | User chat bubbles, inactive inline `[Node Chips]`, `Turn N/N` pill |
| `--amber-soft` | `rgba(192, 88, 0, 0.12)` | Active surface pill fill, composer `Focused:` context chip, active code-trace highlight |

## 3. Typography System
- **UI & Node Body:** `Inter` (400 Regular, 500 Medium, 600 SemiBold, 700 Bold).
- **Technical / Edge Pills / Code / Telemetry:** `JetBrains Mono` (400, 500, 600).
- **Measurement:** Every multiline SVG node label and editorial paragraph is measured via `@chenglou/pretext` (`prepareWithSegments` + `layoutWithLines`) so boxes shrinkwrap tightly with balanced padding (`16px` horizontal, `14px` vertical) and zero overflow.

## 4. Spatial Layout & Proportions
- **Top Chrome (`48px` height):**
  - Left: Geometric Vishwakarma compass/prism emblem (`36px`, `#38240D` square-pill) + wordmark.
  - Center: Compact **Active Surface Indicator Pill** (shows which surface the AI auto-selected, with optional manual override dropdown).
  - Right: `Turn N/N` pill, Provider Selector pill (e.g., `NIM · Llama 3.3`), and `#38240D` `Export SVG` pill button.
- **Dual Floating Cards (`16px` gap, `24px` border radius, subtle warm drop shadow):**
  - **Left Pane (38% desktop, full-width top on mobile):** `#FFFFFF` tethered chat card with quiet reading typography, inline `[Node Chips]`, burnt-amber `+diff` tags, and a docked Google-style pill composer at the bottom.
  - **Right Pane (62% desktop, min-height `540px`):** `#FDFBD4` dot-grid SVG canvas (`20px` spacing) with a floating top HUD pill (for mode-specific controls like sliders or playback), a floating selection action bar (`Explain · Expand · Critique · Ask`), and a translucent bottom status strip.

## 5. Component Anatomy
- **Pure-SVG Node Cards:** `#FFFFFF` fill, `16px–18px` corner radius, `1.4px` `#713600` stroke (`2.5px` `#C05800` when hovered, selected, or overloaded), soft espresso shadow `rgba(56, 36, 13, 0.08)`.
- **Edge Label Pills:** Solid `#38240D` pill (`height: 22px`, `rx: 11`) with `#FDFBD4` `10.5px` monospace text—guarantees crisp legibility over curved arrows and grid dots.
- **Inline Chat Chips:** `9999px` pill with an `8px` semantic color dot (`#713600`, `#C05800`, or `#38240D`). Inverts to `#38240D` background with `#FDFBD4` text when selected.
- **AI Ink Overlay:** `perfect-freehand` / dashed `#C05800` ellipses and arrows with gentle `1.8s` opacity pulsing to draw attention to bottlenecks or active tutor steps.

## 6. Motion & Micro-Interactions
- **Node Position Morphs:** Spring transitions (`stiffness: 240, damping: 26`) whenever `elkjs` or `d3-force` recomputes positions after an AI patch.
- **Camera Focus:** Smooth `450ms` ease-out `d3-zoom` pan/zoom when the AI emits a `focus` op or the user clicks a chat `[Node Chip]`.
- **Bidirectional Hover:** Hovering a chip in chat immediately elevates and outlines the matching SVG node (and vice versa) with zero layout shift.
