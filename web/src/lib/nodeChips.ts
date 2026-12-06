import type {
  CanvasUpdate,
  PositionedNode,
  SceneNode,
  SceneSnapshot,
} from '@/types/scene';

/**
 * Interactive floating action kinds supported for canvas nodes.
 */
export type NodeActionKind = 'explain' | 'expand' | 'critique' | 'ask';

/**
 * Segment produced when parsing chat message text for inline `[Node Chips]`.
 */
export type ChatMessageSegment =
  | { type: 'text'; value: string }
  | { type: 'chip'; nodeId: string; label: string; matchedText: string };

/**
 * Pan/zoom transform state matching D3 zoom (`translate(x, y) scale(k)`).
 */
export interface CanvasViewportTransform {
  x: number;
  y: number;
  k: number;
}

/**
 * Anchored screen position for `<FloatingActionBar>` inside the canvas pane.
 */
export interface FloatingBarPosition {
  left: number;
  top: number;
  placement: 'above' | 'below';
}

const BRACKET_TOKEN_REGEX = /\[([^\]\r\n]{1,80})\]/g;

function normalizeMatchKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function resolveNodeForBracketToken(
  token: string,
  orderedNodes: SceneNode[],
): SceneNode | undefined {
  const trimmed = token.trim();
  if (trimmed.length === 0) return undefined;

  const lower = trimmed.toLowerCase();
  const exactIdMatch = orderedNodes.find((n) => n.id.toLowerCase() === lower);
  if (exactIdMatch) return exactIdMatch;

  const exactLabelMatch = orderedNodes.find((n) => n.label.toLowerCase() === lower);
  if (exactLabelMatch) return exactLabelMatch;

  const normalizedToken = normalizeMatchKey(trimmed);
  if (normalizedToken.length === 0) return undefined;

  return orderedNodes.find(
    (n) =>
      normalizeMatchKey(n.id) === normalizedToken ||
      normalizeMatchKey(n.label) === normalizedToken,
  );
}

function appendTextSegment(segments: ChatMessageSegment[], text: string): void {
  if (text.length === 0) return;
  const last = segments[segments.length - 1];
  if (last && last.type === 'text') {
    last.value += text;
    return;
  }
  segments.push({ type: 'text', value: text });
}

/**
 * Parses chat message text for `[Node]` / `[node-id]` tokens matching active nodes
 * in `snapshot`, preserving markdown `[link](url)` links and plain brackets cleanly.
 */
export function parseInlineNodeChips(
  text: string,
  snapshot: Pick<SceneSnapshot, 'nodes' | 'nodeOrder'>,
): ChatMessageSegment[] {
  if (text.length === 0) {
    return [];
  }

  const orderedNodes: SceneNode[] = [];
  for (const nodeId of snapshot.nodeOrder) {
    const node = snapshot.nodes[nodeId];
    if (node) orderedNodes.push(node);
  }

  if (orderedNodes.length === 0) {
    return [{ type: 'text', value: text }];
  }

  const segments: ChatMessageSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(BRACKET_TOKEN_REGEX)) {
    const matchIndex = match.index ?? 0;
    const rawFull = match[0];
    const token = match[1] ?? '';
    const matchEnd = matchIndex + rawFull.length;

    // Skip Markdown links `[label](url)` so standard links stay intact.
    if (text[matchEnd] === '(') {
      continue;
    }

    const matchedNode = resolveNodeForBracketToken(token, orderedNodes);
    if (!matchedNode) {
      continue;
    }

    if (matchIndex > cursor) {
      appendTextSegment(segments, text.slice(cursor, matchIndex));
    }

    segments.push({
      type: 'chip',
      nodeId: matchedNode.id,
      label: matchedNode.label,
      matchedText: rawFull,
    });
    cursor = matchEnd;
  }

  if (cursor < text.length) {
    appendTextSegment(segments, text.slice(cursor));
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}

function collectNodeConnections(
  nodeId: string,
  snapshot: Pick<SceneSnapshot, 'nodes' | 'edges' | 'edgeOrder'>,
): { incoming: string[]; outgoing: string[] } {
  const incoming: string[] = [];
  const outgoing: string[] = [];

  for (const edgeId of snapshot.edgeOrder) {
    const edge = snapshot.edges[edgeId];
    if (!edge) continue;

    if (edge.target === nodeId && snapshot.nodes[edge.source]) {
      const sourceLabel = snapshot.nodes[edge.source].label;
      incoming.push(edge.label ? `${sourceLabel} (${edge.label})` : sourceLabel);
    }
    if (edge.source === nodeId && snapshot.nodes[edge.target]) {
      const targetLabel = snapshot.nodes[edge.target].label;
      outgoing.push(edge.label ? `${targetLabel} (${edge.label})` : targetLabel);
    }
  }

  return { incoming, outgoing };
}

/**
 * Formats user text with compact focused-node metadata when a canvas node is pinned.
 */
export function buildFocusedNodePrompt(params: {
  userText: string;
  focusedNode: SceneNode;
  snapshot: Pick<SceneSnapshot, 'nodes' | 'edges' | 'edgeOrder'>;
}): string {
  const { userText, focusedNode, snapshot } = params;
  const { incoming, outgoing } = collectNodeConnections(focusedNode.id, snapshot);

  const lines = [
    '[Focused Canvas Node]',
    `- id: "${focusedNode.id}"`,
    `- label: "${focusedNode.label}"`,
    `- kind: "${focusedNode.kind}", status: "${focusedNode.status}"`,
  ];

  if (focusedNode.subtitle && focusedNode.subtitle.trim().length > 0) {
    lines.push(`- subtitle: "${focusedNode.subtitle.trim()}"`);
  }
  if (incoming.length > 0) {
    lines.push(`- upstream: ${incoming.slice(0, 6).join(', ')}`);
  }
  if (outgoing.length > 0) {
    lines.push(`- downstream: ${outgoing.slice(0, 6).join(', ')}`);
  }

  lines.push(
    '- instruction: Reference diagram entities in your reply using [Node Label] brackets so they tether interactively.',
    '',
    userText.trim(),
  );

  return lines.join('\n');
}

/**
 * Returns clean user-facing chat bubble text using an inline `[Node]` chip reference.
 */
export function buildNodeActionDisplayText(
  action: Exclude<NodeActionKind, 'ask'>,
  node: SceneNode,
): string {
  const verbs: Record<Exclude<NodeActionKind, 'ask'>, string> = {
    explain: 'Explain',
    expand: 'Expand',
    critique: 'Critique',
  };
  return `${verbs[action]} [${node.label}]`;
}

/**
 * Builds the live `dsh` prompt for floating node action bar triggers.
 */
export function buildNodeActionPrompt(
  action: Exclude<NodeActionKind, 'ask'>,
  node: SceneNode,
  snapshot: Pick<SceneSnapshot, 'nodes' | 'edges' | 'edgeOrder'>,
): string {
  const instructions: Record<Exclude<NodeActionKind, 'ask'>, string> = {
    explain: `Explain the role, interactions, and failure considerations of [${node.label}] concisely. Reference related nodes in [Node Label] brackets and focus "${node.id}" on the canvas if helpful.`,
    expand: `Expand [${node.label}] by decomposing its internals or adding 2-3 cohesive subcomponents/dependencies via a patch_scene canvas update (preserving node ID "${node.id}") and briefly explain the additions using [Node Label] chips.`,
    critique: `Critique [${node.label}] for bottlenecks, resilience gaps, or coupling risks. Add concise burnt-amber warning annotations via add_annotation on "${node.id}" or impacted nodes, and summarize fixes using [Node Label] chips.`,
  };

  return buildFocusedNodePrompt({
    userText: instructions[action],
    focusedNode: node,
    snapshot,
  });
}

function createUniqueChildId(baseId: string, existingNodes: SceneSnapshot['nodes']): string {
  const cleanBase = `${baseId.replace(/-+$/, '')}-worker`.slice(0, 28);
  if (!existingNodes[cleanBase]) return cleanBase;
  let suffix = 2;
  while (existingNodes[`${cleanBase}-${suffix}`]) {
    suffix += 1;
  }
  return `${cleanBase}-${suffix}`;
}

/**
 * Generates deterministic standby/offline feedback (plus scene patches for Expand/Critique)
 * when `dsh` is not connected so Phase 3 node actions stay interactive offline.
 */
export function buildOfflineNodeActionResult(
  action: Exclude<NodeActionKind, 'ask'>,
  node: SceneNode,
  snapshot: Pick<SceneSnapshot, 'nodes' | 'edges' | 'edgeOrder' | 'annotations'>,
): { replyText: string; update?: CanvasUpdate } {
  const { incoming, outgoing } = collectNodeConnections(node.id, snapshot);
  const neighborChips: string[] = [];

  for (const edgeId of snapshot.edgeOrder) {
    const edge = snapshot.edges[edgeId];
    if (!edge) continue;
    if (edge.target === node.id && snapshot.nodes[edge.source]) {
      neighborChips.push(`[${snapshot.nodes[edge.source].label}]`);
    } else if (edge.source === node.id && snapshot.nodes[edge.target]) {
      neighborChips.push(`[${snapshot.nodes[edge.target].label}]`);
    }
  }
  const uniqueNeighborChips = Array.from(new Set(neighborChips));

  if (action === 'explain') {
    const upstreamDesc =
      incoming.length > 0 ? `receives calls from ${incoming.join(', ')}` : 'acts as an entry point';
    const downstreamDesc =
      outgoing.length > 0 ? `calls ${outgoing.join(', ')}` : 'is a terminal sink';
    const subtitlePart = node.subtitle ? ` (${node.subtitle})` : '';
    const chipTail =
      uniqueNeighborChips.length > 0
        ? ` Hover ${uniqueNeighborChips.join(' or ')} to highlight paths on canvas.`
        : '';

    return {
      replyText: `[${node.label}]${subtitlePart} is a ${node.kind} node currently in "${node.status}" state — it ${upstreamDesc} and ${downstreamDesc}.${chipTail}`,
    };
  }

  if (action === 'expand') {
    const childId = createUniqueChildId(node.id, snapshot.nodes);
    const childLabel = `${node.label} Worker`;
    const edgeId = `e-${node.id}-${childId}`;

    const update: CanvasUpdate = {
      action: 'patch_scene',
      ops: [
        {
          op: 'add_node',
          node: {
            id: childId,
            label: childLabel,
            subtitle: `Async companion for ${node.label}`,
            kind: 'worker',
            status: 'active',
          },
        },
        {
          op: 'add_edge',
          edge: {
            id: edgeId,
            source: node.id,
            target: childId,
            label: 'async',
            dashed: true,
          },
        },
        {
          op: 'focus',
          nodeIds: [node.id, childId],
        },
      ],
    };

    return {
      replyText: `Expanded [${node.label}] locally with [${childLabel}] via an async dashed edge. Connect a live LLM in Provider Settings for AI-authored decompositions.`,
      update,
    };
  }

  const totalDegree = incoming.length + outgoing.length;
  const note =
    node.status === 'warning'
      ? 'Active warning — inspect latency/errors'
      : totalDegree >= 2
        ? `Fan-in/out (${totalDegree}) — check SPOF risk`
        : 'Add timeout & retry budget';

  const existingCount = snapshot.annotations.length;
  const annotationId = `critique-${node.id}-${existingCount + 1}`;
  const update: CanvasUpdate = {
    action: 'patch_scene',
    ops: [
      {
        op: 'update_node',
        id: node.id,
        changes: { status: 'warning' },
      },
      {
        op: 'add_annotation',
        id: annotationId,
        targetId: node.id,
        style: 'circle',
        note,
      },
      {
        op: 'focus',
        nodeIds: [node.id],
      },
    ],
  };

  return {
    replyText: `Critiqued [${node.label}]: flagged "${note}" directly on the canvas with an amber callout ring.`,
    update,
  };
}

/**
 * Computes clamped floating toolbar screen coordinates anchored above (or below)
 * a selected `PositionedNode` within the canvas container.
 */
export function computeFloatingBarPosition(params: {
  node: PositionedNode;
  transform: CanvasViewportTransform;
  container: { width: number; height: number };
  barSize?: { width: number; height: number };
}): FloatingBarPosition | null {
  const { node, transform, container } = params;
  const barWidth = params.barSize?.width ?? 316;
  const barHeight = params.barSize?.height ?? 40;

  if (
    container.width <= 0 ||
    container.height <= 0 ||
    !Number.isFinite(node.x) ||
    !Number.isFinite(node.y) ||
    !Number.isFinite(node.width) ||
    !Number.isFinite(node.height) ||
    !Number.isFinite(transform.x) ||
    !Number.isFinite(transform.y) ||
    !Number.isFinite(transform.k) ||
    transform.k <= 0
  ) {
    return null;
  }

  const edgePad = 12;
  const topSafe = 58;
  const bottomSafe = 68;
  const gapPx = 12;

  const screenLeft = node.x * transform.k + transform.x;
  const screenTop = node.y * transform.k + transform.y;
  const screenWidth = node.width * transform.k;
  const screenHeight = node.height * transform.k;

  const minCenterX = Math.min(container.width / 2, edgePad + barWidth / 2);
  const maxCenterX = Math.max(container.width / 2, container.width - edgePad - barWidth / 2);
  const rawCenterX = screenLeft + screenWidth / 2;
  const clampedCenterX = Math.min(Math.max(rawCenterX, minCenterX), maxCenterX);

  const aboveTop = screenTop - barHeight - gapPx;
  const belowTop = screenTop + screenHeight + gapPx;
  const maxTop = Math.max(topSafe, container.height - bottomSafe - barHeight);

  let placement: 'above' | 'below' = 'above';
  let chosenTop = aboveTop;

  if (aboveTop < topSafe && belowTop <= maxTop) {
    placement = 'below';
    chosenTop = belowTop;
  }

  chosenTop = Math.min(Math.max(chosenTop, topSafe), maxTop);

  return {
    left: Math.round(clampedCenterX - barWidth / 2),
    top: Math.round(chosenTop),
    placement,
  };
}
