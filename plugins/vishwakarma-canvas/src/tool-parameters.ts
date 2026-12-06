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
  additionalProperties: { oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] },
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

const operation = (name: string, properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  additionalProperties: false,
  properties: {
    op: { type: 'string', const: name },
    ...properties,
  },
  required: ['op', ...required],
});

const operations = [
  operation('add_node', { node }, ['node']),
  operation('update_node', { id: string(), changes: nodeChanges }, ['id', 'changes']),
  operation('remove_node', { id: string() }, ['id']),
  operation('add_edge', { edge }, ['edge']),
  operation('group_nodes', {
    groupId: string(),
    label: { type: 'string', minLength: 1 },
    nodeIds: stringArray(),
  }, ['groupId', 'label', 'nodeIds']),
  operation('add_annotation', {
    id: string(),
    targetId: { type: 'string', minLength: 1 },
    style: { type: 'string', enum: ['circle', 'arrow', 'underline'] },
    note: string(),
    color: string(),
  }, ['targetId', 'style']),
  operation('focus', { nodeIds: stringArray() }, ['nodeIds']),
];

/** Model-facing JSON Schema for the semantic update_canvas argument object. */
export const CANVAS_UPDATE_TOOL_PARAMETERS: Record<string, unknown> = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', const: 'switch_surface' },
        surface: { type: 'string', enum: SURFACES },
        reason: string('Why this surface best matches the user intent.'),
        carryOverIds: stringArray(),
        payload,
      },
      required: ['action', 'surface', 'reason'],
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', const: 'patch_scene' },
        ops: { type: 'array', items: { oneOf: operations } },
      },
      required: ['action', 'ops'],
    },
  ],
};
