const SURFACES = [
  'graph',
  'simulation',
  'editorial',
  'stepper',
  'decision',
  'wireframe',
  'timeline',
  'whiteboard',
] as const;

const STATUSES = ['normal', 'active', 'warning', 'done'] as const;

const OPERATION_KINDS = [
  'add_node',
  'update_node',
  'remove_node',
  'add_edge',
  'group_nodes',
  'add_annotation',
  'focus',
] as const;

const string = (description?: string): Record<string, unknown> => ({
  type: 'string',
  ...(description ? { description } : {}),
});

const stringArray = (): Record<string, unknown> => ({
  type: 'array',
  items: { type: 'string', minLength: 1 },
});

const status = { type: 'string', enum: STATUSES };

const meta = {
  type: 'object',
  additionalProperties: true,
};

const nodeVisual = {
  type: 'object',
  description: 'Optional visual media for the node: { type: "sticker", stickerId }, { type: "image", url, alt? }, or { type: "svg", viewBox?, svg }.',
  properties: {
    type: { type: 'string', enum: ['sticker', 'image', 'svg'] },
    stickerId: { type: 'string', minLength: 1 },
    url: { type: 'string', minLength: 1 },
    alt: { type: 'string' },
    svg: { type: 'string', minLength: 4 },
    viewBox: { type: 'string' },
  },
  required: ['type'],
  additionalProperties: false,
};

const node = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', minLength: 1 },
    label: { type: 'string', minLength: 1 },
    subtitle: string(),
    kind: string(),
    status,
    groupId: string(),
    visual: nodeVisual,
    meta,
  },
  required: ['id', 'label'],
};

const nodeChanges = {
  type: 'object',
  additionalProperties: false,
  properties: {
    label: { type: 'string', minLength: 1 },
    subtitle: string(),
    kind: string(),
    status,
    groupId: string(),
    visual: nodeVisual,
    meta,
  },
};

const edge = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', minLength: 1 },
    source: { type: 'string', minLength: 1 },
    target: { type: 'string', minLength: 1 },
    label: string(),
    status,
    dashed: { type: 'boolean' },
  },
  required: ['id', 'source', 'target'],
};

const group = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', minLength: 1 },
    label: { type: 'string', minLength: 1 },
    nodeIds: stringArray(),
    parentGroupId: string(),
    status,
  },
  required: ['id', 'label', 'nodeIds'],
};

const annotation = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: string(),
    targetId: { type: 'string', minLength: 1 },
    style: { type: 'string', enum: ['circle', 'arrow', 'underline'] },
    note: string(),
    color: string(),
  },
  required: ['targetId', 'style'],
};

const payload = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: string(),
    nodes: { type: 'array', items: node },
    edges: { type: 'array', items: edge },
    groups: { type: 'array', items: group },
    annotations: { type: 'array', items: annotation },
    focusIds: stringArray(),
    config: { type: 'object', additionalProperties: true },
  },
};

const operation = {
  type: 'object',
  additionalProperties: false,
  properties: {
    op: {
      type: 'string',
      enum: OPERATION_KINDS,
      description: 'Scene patch operation kind.',
    },
    node,
    id: string('Target node or annotation id.'),
    changes: nodeChanges,
    edge,
    groupId: string('Group id for group_nodes.'),
    label: { type: 'string', minLength: 1, description: 'Group label for group_nodes.' },
    nodeIds: stringArray(),
    targetId: { type: 'string', minLength: 1, description: 'Target node or group id for add_annotation.' },
    style: { type: 'string', enum: ['circle', 'arrow', 'underline'] },
    note: string('Optional annotation note.'),
    color: string('Optional annotation hex color.'),
  },
  required: ['op'],
};

/** Model-facing JSON Schema for the semantic update_canvas argument object. */
export const CANVAS_UPDATE_TOOL_PARAMETERS: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ['switch_surface', 'patch_scene'],
      description:
        'Use switch_surface to change the active canvas surface, or patch_scene for incremental scene operations.',
    },
    surface: {
      type: 'string',
      enum: SURFACES,
      description: 'Target surface type. Required when action is switch_surface.',
    },
    reason: string('Why this surface best matches the user intent. Required when action is switch_surface.'),
    carryOverIds: stringArray(),
    payload,
    ops: {
      type: 'array',
      items: operation,
      description: 'Ordered list of scene patch operations. Required when action is patch_scene.',
    },
  },
  required: ['action'],
};
