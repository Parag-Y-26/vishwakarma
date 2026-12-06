import { scaleLinear } from 'd3';
import type { SceneSnapshot } from '@/types/scene';
import {
  asArray,
  asFiniteNumber,
  asRecord,
  asString,
  clampNumber,
  orderedNodes,
} from './shared';

export interface DecisionCriterion {
  id: string;
  label: string;
  weight: number;
  axis: 'x' | 'y';
}

export interface DecisionOptionSpec {
  id: string;
  label: string;
  scores: Record<string, number>;
  rationale?: string;
}

export interface EvaluatedDecisionOption {
  id: string;
  label: string;
  weightedScore: number;
  xScore: number;
  yScore: number;
  plotX: number;
  plotY: number;
  isWinner: boolean;
  rationale?: string;
}

export interface DecisionSourceRef {
  title: string;
  url: string;
  snippet: string;
}

export interface DecisionMatrixSpec {
  title: string;
  xAxisLabel: string;
  yAxisLabel: string;
  criteria: DecisionCriterion[];
  options: DecisionOptionSpec[];
  sources: DecisionSourceRef[];
}

export interface DecisionEvaluationResult {
  options: EvaluatedDecisionOption[];
  winnerId: string | null;
}

/**
 * Extracts explicit criteria, options, and retrieved citations from `payload.config`
 * (or synthesizes decision alternatives from active scene nodes).
 */
export function buildDecisionSpec(snapshot: SceneSnapshot): DecisionMatrixSpec {
  const config = asRecord(snapshot.payload?.config);
  const title =
    asString(config?.topic) ||
    snapshot.payload?.title ||
    'Weighted Decision Quadrant Matrix';

  const criteria: DecisionCriterion[] = [];
  for (const [idx, raw] of asArray(config?.criteria).entries()) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const id = asString(rec.id, `crit-${idx + 1}`);
    const label = asString(rec.label, id);
    const weight = clampNumber(asFiniteNumber(rec.weight, 0.5), 0.05, 5);
    const axis = asString(rec.axis) === 'y' ? 'y' : idx % 2 === 0 ? 'x' : 'y';
    criteria.push({ id, label, weight, axis });
  }

  if (criteria.length === 0) {
    criteria.push(
      { id: 'impact', label: 'Architecture Impact', weight: 0.45, axis: 'x' },
      { id: 'velocity', label: 'Implementation Speed', weight: 0.35, axis: 'y' },
      { id: 'resilience', label: 'Operational Resilience', weight: 0.2, axis: 'x' },
    );
  }

  const options: DecisionOptionSpec[] = [];
  for (const [idx, raw] of asArray(config?.options).entries()) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const id = asString(rec.id, `opt-${idx + 1}`);
    const label = asString(rec.label, id);
    const scoresRec = asRecord(rec.scores);
    const scores: Record<string, number> = {};

    for (const crit of criteria) {
      const explicitScore = scoresRec ? asFiniteNumber(scoresRec[crit.id], NaN) : NaN;
      const axisFallback =
        crit.axis === 'x'
          ? asFiniteNumber(rec.x, NaN) / 10
          : asFiniteNumber(rec.y, NaN) / 10;
      const val = Number.isFinite(explicitScore)
        ? explicitScore
        : Number.isFinite(axisFallback)
          ? axisFallback
          : 5 + ((idx + criteria.indexOf(crit)) % 4);
      scores[crit.id] = clampNumber(val, 1, 10);
    }

    options.push({
      id,
      label,
      scores,
      ...(asString(rec.excerpt || rec.rationale) ? { rationale: asString(rec.excerpt || rec.rationale) } : {}),
    });
  }

  if (options.length === 0) {
    const sceneNodes = orderedNodes(snapshot);
    const sourceItems =
      sceneNodes.length >= 2
        ? sceneNodes.slice(0, 6)
        : [
            { id: 'opt-redis', label: 'Managed Cache Tier', status: 'active' as const },
            { id: 'opt-pg', label: 'Read Replicas Only', status: 'normal' as const },
            { id: 'opt-edge', label: 'Edge KV Cache', status: 'warning' as const },
          ];

    sourceItems.forEach((node, idx) => {
      const scores: Record<string, number> = {};
      criteria.forEach((crit, cIdx) => {
        const bonus = node.status === 'active' ? 2.2 : node.status === 'warning' ? -0.8 : 0.8;
        scores[crit.id] = clampNumber(5.5 + bonus + ((idx * 1.4 + cIdx * 1.7) % 3), 1, 10);
      });
      options.push({
        id: node.id,
        label: node.label,
        scores,
        rationale: 'subtitle' in node && node.subtitle ? node.subtitle : undefined,
      });
    });
  }

  const sources: DecisionSourceRef[] = asArray(config?.sources).flatMap((raw) => {
    const rec = asRecord(raw);
    if (!rec) return [];
    const url = asString(rec.url);
    if (!url) return [];
    return [{
      title: asString(rec.title, url),
      url,
      snippet: asString(rec.snippet, ''),
    }];
  });

  return {
    title,
    xAxisLabel: asString(config?.xAxisLabel, criteria.find((c) => c.axis === 'x')?.label ?? 'Impact'),
    yAxisLabel: asString(config?.yAxisLabel, criteria.find((c) => c.axis === 'y')?.label ?? 'Feasibility'),
    criteria,
    options,
    sources,
  };
}

/**
 * Evaluates all decision options under interactive slider weights and maps them onto a 2x2 plot box
 * via `d3.scaleLinear`, tagging the highest-scoring option with the winner ring.
 */
export function evaluateDecisionMatrix(params: {
  spec: DecisionMatrixSpec;
  weightsOverride: Record<string, number>;
  plotBox: { x: number; y: number; width: number; height: number };
}): DecisionEvaluationResult {
  const { spec, weightsOverride, plotBox } = params;
  if (spec.options.length === 0) {
    return { options: [], winnerId: null };
  }

  const resolvedWeights = spec.criteria.map((c) => ({
    ...c,
    weight: Math.max(0.05, Number.isFinite(weightsOverride[c.id]) ? weightsOverride[c.id] : c.weight),
  }));
  const totalWeight = resolvedWeights.reduce((sum, c) => sum + c.weight, 0) || 1;

  const xScale = scaleLinear().domain([0, 10]).range([plotBox.x + 28, plotBox.x + plotBox.width - 28]);
  const yScale = scaleLinear().domain([0, 10]).range([plotBox.y + plotBox.height - 24, plotBox.y + 24]);

  const evaluated = spec.options.map((opt) => {
    let weightedSum = 0;
    let xNum = 0;
    let xDen = 0;
    let yNum = 0;
    let yDen = 0;

    for (const crit of resolvedWeights) {
      const score = clampNumber(opt.scores[crit.id] ?? 5, 0, 10);
      const normW = crit.weight / totalWeight;
      weightedSum += score * normW;

      if (crit.axis === 'x') {
        xNum += score * crit.weight;
        xDen += crit.weight;
      } else {
        yNum += score * crit.weight;
        yDen += crit.weight;
      }
    }

    const xScore = xDen > 0 ? clampNumber(xNum / xDen, 0, 10) : weightedSum;
    const yScore = yDen > 0 ? clampNumber(yNum / yDen, 0, 10) : weightedSum;

    return {
      id: opt.id,
      label: opt.label,
      weightedScore: Number(weightedSum.toFixed(2)),
      xScore: Number(xScore.toFixed(2)),
      yScore: Number(yScore.toFixed(2)),
      plotX: Math.round(xScale(xScore)),
      plotY: Math.round(yScale(yScore)),
      isWinner: false,
      ...(opt.rationale ? { rationale: opt.rationale } : {}),
    };
  });

  let bestIdx = 0;
  for (let i = 1; i < evaluated.length; i += 1) {
    if (evaluated[i].weightedScore > evaluated[bestIdx].weightedScore) {
      bestIdx = i;
    }
  }

  evaluated[bestIdx].isWinner = true;
  return {
    options: evaluated,
    winnerId: evaluated[bestIdx].id,
  };
}
