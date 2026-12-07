import { evaluate } from 'mathjs';
import type { SceneSnapshot } from '@/types/scene';
import {
  asArray,
  asFiniteNumber,
  asRecord,
  asString,
  clampNumber,
  orderedNodes,
} from './shared';

export interface SimulationVariable {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export interface SimulationNodeSpec {
  nodeId: string;
  label: string;
  subtitle?: string;
  kind: string;
  formula: string;
  capacity: number;
  unit: string;
}

export interface EvaluatedSimulationNode extends SimulationNodeSpec {
  computedLoad: number;
  utilization: number;
  overloaded: boolean;
  error?: string;
}

export interface SimulationModelSpec {
  title: string;
  variables: SimulationVariable[];
  nodes: SimulationNodeSpec[];
}

function sanitizeVarId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, 'v_$1');
  return clean.length > 0 ? clean : 'x';
}

/**
 * Extracts interactive `mathjs` variables and per-node capacity formulas from
 * `snapshot.payload.config`, synthesizing sensible defaults when switching from a graph.
 */
export function buildSimulationSpec(snapshot: SceneSnapshot): SimulationModelSpec {
  const config = asRecord(snapshot.payload?.config);
  const title =
    asString(config?.title) ||
    snapshot.payload?.title ||
    'Live Capacity & Bottleneck Simulation';

  const rawVariables = asArray(config?.variables);
  const variables: SimulationVariable[] = [];

  for (let i = 0; i < rawVariables.length; i += 1) {
    const item = asRecord(rawVariables[i]);
    if (!item) continue;
    const id = sanitizeVarId(asString(item.id) || asString(item.name) || `var_${i + 1}`);
    const min = asFiniteNumber(item.min, 0);
    const max = Math.max(min + 1, asFiniteNumber(item.max, 10000));
    const value = clampNumber(asFiniteNumber(item.value ?? item.default, (min + max) / 2), min, max);
    const step = Math.max(0.01, asFiniteNumber(item.step, (max - min) >= 100 ? 50 : 1));
    variables.push({
      id,
      label: asString(item.label, id),
      value,
      min,
      max,
      step,
      unit: asString(item.unit, ''),
    });
  }

  if (variables.length === 0) {
    variables.push(
      { id: 'rps', label: 'Incoming RPS', value: 1800, min: 200, max: 6000, step: 100, unit: 'req/s' },
      { id: 'cache_hit', label: 'Cache Hit Ratio', value: 0.72, min: 0.1, max: 0.98, step: 0.02, unit: '%' },
      { id: 'replicas', label: 'Service Replicas', value: 3, min: 1, max: 12, step: 1, unit: 'pods' },
    );
  }

  const varIds = new Set(variables.map((v) => v.id));
  const hasDefaultInfraVars =
    varIds.has('rps') && varIds.has('cache_hit') && varIds.has('replicas');
  const primaryVar = variables[0]!;
  const secondaryVar = variables[1];

  const formulasRecord = asRecord(config?.formulas);
  const capacitiesRecord = asRecord(config?.capacities);
  const sceneNodes = orderedNodes(snapshot);

  const nodes: SimulationNodeSpec[] = sceneNodes.map((node, index) => {
    const customFormula =
      asString(formulasRecord?.[node.id]) ||
      (typeof node.meta?.formula === 'string' ? node.meta.formula : '');
    const customCapacity =
      asFiniteNumber(capacitiesRecord?.[node.id], NaN) ||
      (typeof node.meta?.capacity === 'number' && Number.isFinite(node.meta.capacity)
        ? node.meta.capacity
        : NaN);

    let defaultFormula = primaryVar.id;
    let defaultCapacity = Math.max(1, primaryVar.max);

    if (hasDefaultInfraVars) {
      defaultFormula = 'rps / replicas';
      defaultCapacity = 800;

      const kindLower = node.kind.toLowerCase();
      const idLower = node.id.toLowerCase();
      if (kindLower === 'gateway' || idLower.includes('gateway')) {
        defaultFormula = 'rps * 1.05';
        defaultCapacity = 4200;
      } else if (kindLower === 'cache' || idLower.includes('cache') || idLower.includes('redis')) {
        defaultFormula = 'rps * cache_hit';
        defaultCapacity = 3500;
      } else if (kindLower === 'database' || kindLower === 'db' || idLower.includes('db')) {
        defaultFormula = 'rps * (1 - cache_hit) * 1.4';
        defaultCapacity = 900;
      } else if (kindLower === 'worker' || kindLower === 'queue') {
        defaultFormula = '(rps * 0.45) / replicas';
        defaultCapacity = 500;
      } else if (index === 0) {
        defaultFormula = 'rps';
        defaultCapacity = 3600;
      }
    } else if (secondaryVar && index > 0) {
      defaultFormula =
        index === 1
          ? secondaryVar.id
          : `(${primaryVar.id} + ${secondaryVar.id}) / 2`;
      defaultCapacity =
        index === 1
          ? Math.max(1, secondaryVar.max)
          : Math.max(1, (primaryVar.max + secondaryVar.max) / 2);
    }

    return {
      nodeId: node.id,
      label: node.label,
      subtitle: node.subtitle,
      kind: node.kind,
      formula: customFormula || defaultFormula,
      capacity: Number.isFinite(customCapacity) && customCapacity > 0 ? customCapacity : defaultCapacity,
      unit: asString(config?.unit, 'ops/s'),
    };
  });

  return { title, variables, nodes };
}

/**
 * Safely evaluates every node's mathematical formula against current slider values via `mathjs`.
 */
export function evaluateSimulation(
  spec: SimulationModelSpec,
  overrides: Record<string, number>,
): EvaluatedSimulationNode[] {
  const scope: Record<string, number> = {};
  for (const variable of spec.variables) {
    const candidate = overrides[variable.id];
    scope[variable.id] = Number.isFinite(candidate) ? candidate : variable.value;
  }

  return spec.nodes.map((node) => {
    try {
      const raw: unknown = evaluate(node.formula, { ...scope });
      const numeric =
        typeof raw === 'number' && Number.isFinite(raw)
          ? Math.max(0, raw)
          : Number.NaN;
      if (!Number.isFinite(numeric)) {
        return {
          ...node,
          computedLoad: 0,
          utilization: 0,
          overloaded: false,
          error: 'Formula must return a finite number',
        };
      }
      const utilization = node.capacity > 0 ? numeric / node.capacity : 0;
      return {
        ...node,
        computedLoad: Number(numeric.toFixed(2)),
        utilization: Number(utilization.toFixed(3)),
        overloaded: utilization >= 0.85,
      };
    } catch (err) {
      return {
        ...node,
        computedLoad: 0,
        utilization: 0,
        overloaded: false,
        error: err instanceof Error ? err.message : 'Invalid formula',
      };
    }
  });
}
