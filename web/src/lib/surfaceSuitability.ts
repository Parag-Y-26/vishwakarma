import type { SurfaceType } from '@/types/scene';

export interface SurfaceChoiceInfo {
  id: SurfaceType;
  label: string;
  hint: string;
}

export const SURFACE_CHOICES: SurfaceChoiceInfo[] = [
  { id: 'graph', label: 'Graph', hint: 'Processes, systems & flows' },
  { id: 'simulation', label: 'Simulation', hint: 'Live sliders & formulas' },
  { id: 'stepper', label: 'Stepper', hint: 'Algorithms & code trace' },
  { id: 'decision', label: 'Decision', hint: 'Comparisons & trade-offs' },
  { id: 'timeline', label: 'Timeline', hint: 'Roadmaps & schedules' },
  { id: 'editorial', label: 'Editorial', hint: 'Visual explainer & brief' },
  { id: 'wireframe', label: 'Wireframe', hint: 'UI & screen mockups' },
  { id: 'whiteboard', label: 'Whiteboard', hint: 'Freeform sketches' },
];

export interface SurfaceSuitabilityResult {
  suitable: boolean;
  recommended: SurfaceType;
  reason: string;
}

const SIGNALS: Record<SurfaceType, RegExp> = {
  simulation:
    /\b(simulat|slider|adjust|interactive|formula|throughput|latency|capacity|bottleneck|rps|rate|variable|output|equation|calculate|model)\b/i,
  stepper:
    /\b(algorithm|sort|search|traversal|pointer|array|linked list|code|function|trace|loop|recursion|execution|step[- ]by[- ]step code)\b/i,
  decision:
    /\b(compare|comparison|vs\.?|versus|trade[- ]?off|pros? and cons?|matrix|evaluate|which is better|choose between|rank)\b/i,
  timeline:
    /\b(timeline|roadmap|milestone|schedule|gantt|quarter|q[1-4]|sprint|release plan|deadline|chronolog|history of)\b/i,
  wireframe:
    /\b(wireframe|ui|ux|mockup|landing page|dashboard|screen|layout|navbar|sidebar|form|checkout|mobile app|webpage)\b/i,
  editorial:
    /\b(article|brief|report|essay|overview|summary|explainer|guide|breakdown)\b/i,
  whiteboard:
    /\b(brainstorm|sketch|sticky|mind[- ]?map|whiteboard|ideate|rough notes)\b/i,
  graph:
    /\b(process|diagram|flow|architecture|pipeline|system|network|cycle|pathway|purification|workflow|map|relationship|dependency)\b/i,
};

function recommendSurface(prompt: string): SurfaceType {
  const ordered: SurfaceType[] = [
    'simulation',
    'decision',
    'timeline',
    'wireframe',
    'stepper',
    'whiteboard',
    'graph',
    'editorial',
  ];
  for (const candidate of ordered) {
    if (SIGNALS[candidate].test(prompt)) {
      return candidate;
    }
  }
  return 'graph';
}

/**
 * Checks whether a user-requested `/graph <surface>` choice fits the prompt before
 * sending it to `dsh`, returning a recommendation + explanation when mismatched.
 */
export function assessSurfaceSuitability(
  requested: SurfaceType,
  prompt: string,
): SurfaceSuitabilityResult {
  const trimmed = prompt.trim();
  if (trimmed.length === 0) {
    return { suitable: true, recommended: requested, reason: '' };
  }

  // Graph, editorial, and whiteboard are general-purpose and fit almost any request.
  if (requested === 'graph' || requested === 'editorial' || requested === 'whiteboard') {
    return { suitable: true, recommended: requested, reason: '' };
  }

  if (SIGNALS[requested].test(trimmed)) {
    return { suitable: true, recommended: requested, reason: '' };
  }

  const recommended = recommendSurface(trimmed);
  const explanations: Record<Exclude<SurfaceType, 'graph' | 'editorial' | 'whiteboard'>, string> = {
    simulation:
      'Simulation works best when there are adjustable variables, sliders, or mathematical formulas. This prompt looks better suited for a clear visual diagram.',
    stepper:
      'Stepper is designed for algorithm and code execution traces with pointers/frames. This prompt does not look like a code/algorithm walkthrough.',
    decision:
      'Decision Matrix is built for comparing 2+ competing options across weighted criteria. This prompt is not a multi-option comparison.',
    timeline:
      'Timeline is meant for schedules, roadmaps, or chronological milestones with dates or phases.',
    wireframe:
      'Wireframe is specifically for UI/UX screen and page layout mockups.',
  };

  return {
    suitable: false,
    recommended: recommended === requested ? 'graph' : recommended,
    reason: explanations[requested],
  };
}
