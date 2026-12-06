import { describe, expect, it } from 'vitest';
import { createEmptySceneSnapshot } from '@/types/scene';
import { buildSimulationSpec, evaluateSimulation } from './simulationEngine';
import { buildEditorialLayout, parseLatexForSvg } from './editorialEngine';
import { buildStepperSpec } from './stepperEngine';
import { buildDecisionSpec, evaluateDecisionMatrix } from './decisionEngine';
import { buildWireframeScene } from './wireframeEngine';
import {
  buildTimelineSpec,
  evaluateTimelineWithRisk,
  nextMilestoneStatus,
} from './timelineEngine';
import { buildWhiteboardFreehandPath, buildWhiteboardScene } from './whiteboardEngine';
import { computeSurfaceFitLayout } from './surfaceLayout';

describe('simulationEngine (mathjs capacity evaluator)', () => {
  it('evaluates node formulas safely with mathjs and flags overloaded components', () => {
    const snap = createEmptySceneSnapshot('simulation');
    snap.nodes = {
      api: { id: 'api', label: 'API Pods', kind: 'service', status: 'active' },
      db: { id: 'db', label: 'Orders DB', kind: 'database', status: 'normal' },
    };
    snap.nodeOrder = ['api', 'db'];

    const spec = buildSimulationSpec(snap);
    const lowLoad = evaluateSimulation(spec, { rps: 1000, cache_hit: 0.9, replicas: 4 });
    const highLoad = evaluateSimulation(spec, { rps: 5000, cache_hit: 0.2, replicas: 1 });

    const dbLow = lowLoad.find((n) => n.nodeId === 'db');
    const dbHigh = highLoad.find((n) => n.nodeId === 'db');

    expect(dbLow?.overloaded).toBe(false);
    expect(dbHigh?.overloaded).toBe(true);
    expect(dbHigh?.computedLoad).toBeGreaterThan(dbLow?.computedLoad ?? 0);
  });
});

describe('editorialEngine (Pretext layoutNextLine + KaTeX parser)', () => {
  it('wraps prose around the live inline diagram obstacle and parses LaTeX fractions via KaTeX', () => {
    const snap = createEmptySceneSnapshot('editorial');
    snap.nodes = {
      ingress: { id: 'ingress', label: 'Edge Gateway', kind: 'gateway', status: 'active' },
    };
    snap.nodeOrder = ['ingress'];

    const layout = buildEditorialLayout(snap);
    expect(layout.blocks.length).toBeGreaterThanOrEqual(1);
    expect(layout.blocks[0].lines.length).toBeGreaterThanOrEqual(2);
    expect(layout.blocks[0].lines[0].width).toBeLessThan(layout.diagramBox.x - 32);

    const parsed = parseLatexForSvg('\\rho = \\frac{\\lambda}{\\mu}');
    expect(parsed.numerator).toContain('λ');
    expect(parsed.denominator).toContain('μ');
  });
});

describe('stepperEngine, decisionEngine, wireframeEngine, timelineEngine, whiteboardEngine', () => {
  it('builds discrete Stepper playback frames with pointers and code lines', () => {
    const snap = createEmptySceneSnapshot('stepper');
    snap.nodes = {
      n1: { id: 'n1', label: 'Queue Head', kind: 'worker', status: 'active' },
      n2: { id: 'n2', label: 'Worker Pool', kind: 'worker', status: 'warning' },
    };
    snap.nodeOrder = ['n1', 'n2'];

    const spec = buildStepperSpec(snap);
    expect(spec.frames.length).toBe(2);
    expect(spec.codeLines.length).toBeGreaterThan(3);
    expect(spec.frames[0].pointers[0].name).toBe('ptr');
  });

  it('recomputes Decision 2x2 coordinates and winner ring dynamically from weighted criteria', () => {
    const snap = createEmptySceneSnapshot('decision');
    snap.payload = {
      config: {
        criteria: [
          { id: 'perf', label: 'Latency', weight: 0.5, axis: 'x' },
          { id: 'ops', label: 'Ops Ease', weight: 0.5, axis: 'y' },
        ],
        options: [
          { id: 'redis', label: 'Redis', scores: { perf: 9.5, ops: 5.0 } },
          { id: 'sqlite', label: 'SQLite', scores: { perf: 5.5, ops: 9.5 } },
        ],
      },
    };
    const spec = buildDecisionSpec(snap);
    const plotBox = { x: 40, y: 40, width: 320, height: 240 };

    const preferPerf = evaluateDecisionMatrix({
      spec,
      weightsOverride: { perf: 0.9, ops: 0.1 },
      plotBox,
    });
    expect(preferPerf.winnerId).toBe('redis');

    const preferOps = evaluateDecisionMatrix({
      spec,
      weightsOverride: { perf: 0.1, ops: 0.9 },
      plotBox,
    });
    expect(preferOps.winnerId).toBe('sqlite');
  });

  it('generates roughjs SVG wireframe geometry across layout swaps', () => {
    const snap = createEmptySceneSnapshot('wireframe');
    snap.nodes = {
      nav: { id: 'nav', label: 'Header Nav', kind: 'component', status: 'normal' },
      side: { id: 'side', label: 'Sidebar Filters', kind: 'component', status: 'normal' },
      body: { id: 'body', label: 'Main Grid', kind: 'component', status: 'active' },
    };
    snap.nodeOrder = ['nav', 'side', 'body'];

    const split = buildWireframeScene({ snapshot: snap, variantOverride: 'split' });
    const mobile = buildWireframeScene({ snapshot: snap, viewportOverride: 'mobile' });
    expect(split.blocks.length).toBe(3);
    expect(split.blocks[0].strokePaths.length).toBeGreaterThan(0);
    expect(mobile.frameWidth).toBe(320);
  });

  it('propagates transitive downstream timeline risk when a prerequisite enters warning state', () => {
    const snap = createEmptySceneSnapshot('timeline');
    snap.payload = {
      config: {
        tasks: [
          { id: 't1', label: 'Schema Migration', startWeek: 0, durationWeeks: 2, status: 'done', dependsOn: [] },
          { id: 't2', label: 'API Switchover', startWeek: 2, durationWeeks: 2, status: 'active', dependsOn: ['t1'] },
          { id: 't3', label: 'Global Launch', startWeek: 4, durationWeeks: 2, status: 'normal', dependsOn: ['t2'] },
        ],
      },
    };
    const spec = buildTimelineSpec(snap);
    const updated = evaluateTimelineWithRisk(spec, { t1: 'warning' });

    expect(updated.find((t) => t.id === 't2')?.atDownstreamRisk).toBe(true);
    expect(updated.find((t) => t.id === 't3')?.atDownstreamRisk).toBe(true);
    expect(nextMilestoneStatus('active')).toBe('warning');
  });

  it('builds roughjs whiteboard cards and perfect-freehand ink stroke paths', () => {
    const snap = createEmptySceneSnapshot('whiteboard');
    snap.nodes = {
      concept: { id: 'concept', label: 'CAP Theorem', kind: 'concept', status: 'active' },
    };
    snap.nodeOrder = ['concept'];

    const board = buildWhiteboardScene(snap);
    expect(board.cards[0].sketchPaths.length).toBeGreaterThan(0);
    const path = buildWhiteboardFreehandPath([
      [10, 10, 0.5],
      [40, 22, 0.6],
      [75, 18, 0.45],
    ]);
    expect(path.startsWith('M ')).toBe(true);
  });

  it('exposes per-node PositionedNode bounding boxes across non-graph surfaces for FloatingActionBar anchoring', () => {
    const simSnap = createEmptySceneSnapshot('simulation');
    simSnap.nodes = {
      gw: { id: 'gw', label: 'Gateway', kind: 'gateway', status: 'active' },
    };
    simSnap.nodeOrder = ['gw'];

    const simSpec = buildSimulationSpec(simSnap);
    const simEval = evaluateSimulation(simSpec, {});
    const simLayout = computeSurfaceFitLayout({
      snapshot: simSnap,
      simEvaluated: simEval,
      editorialLayout: null,
      stepperSpec: null,
      stepperIndex: 0,
      decisionOptions: [],
      wireframeScene: null,
      timelineScene: null,
      timelineTasks: [],
      whiteboardScene: null,
    });
    expect(simLayout.nodes.__surface_bounds).toBeDefined();
    expect(simLayout.nodes.gw).toMatchObject({ id: 'gw', width: 216, height: 114 });

    const decSnap = createEmptySceneSnapshot('decision');
    const decSpec = buildDecisionSpec(decSnap);
    const decEval = evaluateDecisionMatrix({
      spec: decSpec,
      weightsOverride: {},
      plotBox: { x: 48, y: 74, width: 420, height: 320 },
    });
    const firstOptId = decEval.options[0].id;
    const decLayout = computeSurfaceFitLayout({
      snapshot: decSnap,
      simEvaluated: [],
      editorialLayout: null,
      stepperSpec: null,
      stepperIndex: 0,
      decisionOptions: decEval.options,
      wireframeScene: null,
      timelineScene: null,
      timelineTasks: [],
      whiteboardScene: null,
    });
    expect(decLayout.nodes[firstOptId]).toBeDefined();
    expect(decLayout.nodes[firstOptId].width).toBe(40);
  });
});

