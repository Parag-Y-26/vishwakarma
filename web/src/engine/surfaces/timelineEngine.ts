import { scaleLinear } from 'd3';
import type { NodeStatus, SceneSnapshot } from '@/types/scene';
import {
  asArray,
  asFiniteNumber,
  asRecord,
  asString,
  orderedNodes,
} from './shared';

export interface TimelineTaskItem {
  id: string;
  label: string;
  startWeek: number;
  durationWeeks: number;
  status: NodeStatus;
  dependsOn: string[];
  linkedNodeId?: string;
}

export interface EvaluatedTimelineTask extends TimelineTaskItem {
  effectiveStatus: NodeStatus;
  atDownstreamRisk: boolean;
  riskUpstreamIds: string[];
  barX: number;
  barWidth: number;
  rowY: number;
}

export interface TimelineSceneResult {
  title: string;
  totalWeeks: number;
  chartWidth: number;
  chartHeight: number;
  labelColWidth: number;
  plotWidth: number;
  weekTicks: { week: number; x: number }[];
  tasks: TimelineTaskItem[];
}

export function nextMilestoneStatus(current: NodeStatus): NodeStatus {
  const order: NodeStatus[] = ['normal', 'active', 'warning', 'done'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

/**
 * Extracts Gantt milestones and prerequisite edges from `payload.config` + `snapshot`.
 */
export function buildTimelineSpec(snapshot: SceneSnapshot): TimelineSceneResult {
  const config = asRecord(snapshot.payload?.config);
  const title =
    asString(config?.title) ||
    snapshot.payload?.title ||
    'Execution Roadmap & Risk Propagation';

  const rawTasks = asArray(config?.tasks);
  const tasks: TimelineTaskItem[] = [];

  for (const [idx, raw] of rawTasks.entries()) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const id = asString(rec.id, `task-${idx + 1}`);
    const statusRaw = asString(rec.status, 'normal');
    const status: NodeStatus =
      statusRaw === 'active' || statusRaw === 'warning' || statusRaw === 'done'
        ? statusRaw
        : 'normal';
    const deps = asArray(rec.dependsOn).filter((d): d is string => typeof d === 'string');
    tasks.push({
      id,
      label: asString(rec.label, id),
      startWeek: Math.max(0, asFiniteNumber(rec.startWeek ?? rec.start, idx * 1.5)),
      durationWeeks: Math.max(0.5, asFiniteNumber(rec.durationWeeks ?? rec.duration, 2)),
      status,
      dependsOn: deps,
      linkedNodeId: asString(rec.nodeId) || (snapshot.nodes[id] ? id : undefined),
    });
  }

  if (tasks.length === 0) {
    const sceneNodes = orderedNodes(snapshot);
    const depsByTarget = new Map<string, string[]>();
    for (const edgeId of snapshot.edgeOrder) {
      const edge = snapshot.edges[edgeId];
      if (!edge) continue;
      const list = depsByTarget.get(edge.target) ?? [];
      list.push(edge.source);
      depsByTarget.set(edge.target, list);
    }

    const sourceList =
      sceneNodes.length > 0
        ? sceneNodes.slice(0, 8)
        : [
            { id: 'ms-design', label: 'Schema & API Contract', status: 'done' as const },
            { id: 'ms-backend', label: 'Core Engine Build', status: 'active' as const },
            { id: 'ms-qa', label: 'End-to-End Verification', status: 'normal' as const },
            { id: 'ms-launch', label: 'Production Rollout', status: 'normal' as const },
          ];

    const startMap = new Map<string, number>();
    sourceList.forEach((node, idx) => {
      const deps = (depsByTarget.get(node.id) ?? []).filter((d) => startMap.has(d));
      const inferredStart =
        deps.length > 0
          ? Math.max(...deps.map((d) => (startMap.get(d) ?? 0) + 2))
          : idx === 0
            ? 0
            : idx * 1.5;
      startMap.set(node.id, inferredStart);
      tasks.push({
        id: node.id,
        label: node.label,
        startWeek: inferredStart,
        durationWeeks: 2,
        status: node.status,
        dependsOn: deps.length > 0 ? deps : idx > 0 ? [sourceList[idx - 1].id] : [],
        linkedNodeId: snapshot.nodes[node.id] ? node.id : undefined,
      });
    });
  }

  const maxEndWeek = tasks.reduce(
    (max, t) => Math.max(max, t.startWeek + t.durationWeeks),
    6,
  );
  const totalWeeks = Math.max(6, Math.ceil(maxEndWeek) + 1);
  const labelColWidth = 196;
  const plotWidth = 520;
  const chartWidth = labelColWidth + plotWidth + 32;
  const chartHeight = Math.max(240, 88 + tasks.length * 52 + 28);

  const xScale = scaleLinear().domain([0, totalWeeks]).range([labelColWidth, labelColWidth + plotWidth]);
  const weekTicks: { week: number; x: number }[] = [];
  for (let w = 0; w <= totalWeeks; w += 1) {
    weekTicks.push({ week: w, x: Math.round(xScale(w)) });
  }

  return {
    title,
    totalWeeks,
    chartWidth,
    chartHeight,
    labelColWidth,
    plotWidth,
    weekTicks,
    tasks,
  };
}

/**
 * Computes Gantt bar pixel geometry and automatically propagates transitive downstream
 * risk whenever a prerequisite milestone enters `'warning'` state.
 */
export function evaluateTimelineWithRisk(
  scene: TimelineSceneResult,
  statusOverrides: Record<string, NodeStatus>,
): EvaluatedTimelineTask[] {
  const xScale = scaleLinear()
    .domain([0, scene.totalWeeks])
    .range([scene.labelColWidth, scene.labelColWidth + scene.plotWidth]);

  const effectiveMap = new Map<string, NodeStatus>();
  for (const t of scene.tasks) {
    effectiveMap.set(t.id, statusOverrides[t.id] ?? t.status);
  }

  const downstreamRiskSources = new Map<string, Set<string>>();
  for (const t of scene.tasks) {
    downstreamRiskSources.set(t.id, new Set<string>());
  }

  // BFS transitive downstream propagation from every task in warning status
  const adj = new Map<string, string[]>();
  for (const t of scene.tasks) {
    for (const dep of t.dependsOn) {
      const children = adj.get(dep) ?? [];
      children.push(t.id);
      adj.set(dep, children);
    }
  }

  for (const t of scene.tasks) {
    if (effectiveMap.get(t.id) !== 'warning') continue;
    const queue = [...(adj.get(t.id) ?? [])];
    const visited = new Set<string>([t.id]);
    while (queue.length > 0) {
      const nextId = queue.shift()!;
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      downstreamRiskSources.get(nextId)?.add(t.id);
      for (const grandChild of adj.get(nextId) ?? []) {
        queue.push(grandChild);
      }
    }
  }

  return scene.tasks.map((task, idx) => {
    const effectiveStatus = effectiveMap.get(task.id) ?? task.status;
    const riskIds = [...(downstreamRiskSources.get(task.id) ?? [])];
    const barX = Math.round(xScale(task.startWeek));
    const barEndX = Math.round(xScale(task.startWeek + task.durationWeeks));
    return {
      ...task,
      effectiveStatus,
      atDownstreamRisk: riskIds.length > 0 && effectiveStatus !== 'done',
      riskUpstreamIds: riskIds,
      barX,
      barWidth: Math.max(24, barEndX - barX),
      rowY: 88 + idx * 52,
    };
  });
}
