import { z } from 'zod';

/**
 * Supported visual surfaces automatically selected by Vishwakarma.
 */
export const SurfaceTypeSchema = z.enum([
  'graph',
  'simulation',
  'editorial',
  'stepper',
  'decision',
  'wireframe',
  'timeline',
  'whiteboard',
]);

export type SurfaceType = z.infer<typeof SurfaceTypeSchema>;

/**
 * Visual status of a node, edge, or group on the canvas.
 */
export const NodeStatusSchema = z.enum(['normal', 'active', 'warning', 'done']);

export type NodeStatus = z.infer<typeof NodeStatusSchema>;

/**
 * Primitive JSON value for strictly typed surface configuration metadata.
 */
export const JsonPrimitiveSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export type JsonPrimitive = z.infer<typeof JsonPrimitiveSchema>;

export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

/**
 * Recursive JSON value schema without `any`.
 */
export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    JsonPrimitiveSchema,
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);

/**
 * Scalar metadata map attached to a semantic scene node.
 */
export const SceneMetaValueSchema = z.union([z.string(), z.number().finite(), z.boolean()]);

export type SceneMetaValue = z.infer<typeof SceneMetaValueSchema>;

/**
 * Optional visual media attached to a scene node: a loading shimmer placeholder,
 * a built-in pure-SVG sticker, a safe HTTPS internet image, or a sanitized inline SVG illustration.
 */
export const NodeVisualSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('loading'),
    label: z.string().optional(),
  }),
  z.object({
    type: z.literal('sticker'),
    stickerId: z.string().min(1),
  }),
  z.object({
    type: z.literal('image'),
    url: z.string().url(),
    alt: z.string().optional(),
  }),
  z.object({
    type: z.literal('svg'),
    svg: z.string().min(4).max(8000),
    viewBox: z.string().default('0 0 80 48'),
  }),
]);

export type NodeVisual = z.infer<typeof NodeVisualSchema>;

/**
 * Semantic graph/canvas node emitted by the LLM via `update_canvas`.
 * Wire-compatible with `plugins/vishwakarma-canvas`.
 */
export const SceneNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  subtitle: z.string().optional(),
  kind: z.string().default('default'),
  status: NodeStatusSchema.default('normal'),
  groupId: z.string().min(1).optional(),
  visual: NodeVisualSchema.optional(),
  meta: z.record(z.string(), SceneMetaValueSchema).optional(),
});

export type SceneNode = z.infer<typeof SceneNodeSchema>;

/**
 * Partial node patch schema without defaults so `update_node` only mutates
 * properties explicitly provided in `changes`.
 */
export const SceneNodeChangesSchema = z.object({
  label: z.string().min(1).optional(),
  subtitle: z.string().optional(),
  kind: z.string().optional(),
  status: NodeStatusSchema.optional(),
  groupId: z.string().min(1).optional(),
  visual: NodeVisualSchema.optional(),
  meta: z.record(z.string(), SceneMetaValueSchema).optional(),
});

export type SceneNodeChanges = z.infer<typeof SceneNodeChangesSchema>;

/**
 * Semantic connector edge between two scene nodes.
 * Wire-compatible with `plugins/vishwakarma-canvas`.
 */
export const SceneEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  label: z.string().optional(),
  status: NodeStatusSchema.optional(),
  dashed: z.boolean().optional(),
});

export type SceneEdge = z.infer<typeof SceneEdgeSchema>;

/**
 * Logical cluster or hierarchical container grouping multiple nodes.
 */
export const SceneGroupSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  nodeIds: z.array(z.string().min(1)),
  parentGroupId: z.string().min(1).optional(),
  status: NodeStatusSchema.optional(),
});

export type SceneGroup = z.infer<typeof SceneGroupSchema>;

/**
 * Ink annotation style rendered by `InkAnnotationLayer`.
 */
export const AnnotationStyleSchema = z.enum(['circle', 'arrow', 'underline']);

export type AnnotationStyle = z.infer<typeof AnnotationStyleSchema>;

/**
 * Expressive ink annotation anchored to a target node or group.
 */
export const SceneAnnotationSchema = z.object({
  id: z.string().min(1),
  targetId: z.string().min(1),
  style: AnnotationStyleSchema,
  note: z.string().optional(),
  color: z.string().optional(),
});

export type SceneAnnotation = z.infer<typeof SceneAnnotationSchema>;

/**
 * Optional structured payload supplied during `switch_surface`.
 */
export const SurfacePayloadSchema = z.object({
  title: z.string().optional(),
  nodes: z.array(SceneNodeSchema).optional(),
  edges: z.array(SceneEdgeSchema).optional(),
  groups: z.array(SceneGroupSchema).optional(),
  annotations: z.array(SceneAnnotationSchema).optional(),
  focusIds: z.array(z.string().min(1)).optional(),
  config: z.record(z.string(), JsonValueSchema).optional(),
});

export type SurfacePayload = z.infer<typeof SurfacePayloadSchema>;

/**
 * Individual incremental scene operation inside `patch_scene`.
 */
export const ScenePatchOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add_node'),
    node: SceneNodeSchema,
  }),
  z.object({
    op: z.literal('update_node'),
    id: z.string().min(1),
    changes: SceneNodeChangesSchema,
  }),
  z.object({
    op: z.literal('remove_node'),
    id: z.string().min(1),
  }),
  z.object({
    op: z.literal('add_edge'),
    edge: SceneEdgeSchema,
  }),
  z.object({
    op: z.literal('group_nodes'),
    groupId: z.string().min(1),
    label: z.string().min(1),
    nodeIds: z.array(z.string().min(1)),
  }),
  z.object({
    op: z.literal('add_annotation'),
    id: z.string().min(1).optional(),
    targetId: z.string().min(1),
    style: AnnotationStyleSchema,
    note: z.string().optional(),
    color: z.string().optional(),
  }),
  z.object({
    op: z.literal('focus'),
    nodeIds: z.array(z.string().min(1)),
  }),
]);

export type ScenePatchOp = z.infer<typeof ScenePatchOpSchema>;

/**
 * Top-level `update_canvas` tool contract validated before mutating `sceneStore`.
 */
export const CanvasUpdateSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('switch_surface'),
    surface: SurfaceTypeSchema,
    reason: z.string(),
    carryOverIds: z.array(z.string().min(1)).optional(),
    payload: SurfacePayloadSchema.optional(),
  }),
  z.object({
    action: z.literal('patch_scene'),
    ops: z.array(ScenePatchOpSchema),
  }),
]);

export type CanvasUpdate = z.infer<typeof CanvasUpdateSchema>;

/**
 * Segment/grapheme cursor returned by `@chenglou/pretext`.
 */
export const TextCursorSchema = z.object({
  segmentIndex: z.number().int().nonnegative(),
  graphemeIndex: z.number().int().nonnegative(),
});

export type TextCursor = z.infer<typeof TextCursorSchema>;

/**
 * Single laid-out text line produced by `@chenglou/pretext` for native SVG `<tspan>` rendering.
 */
export const MeasuredLineSchema = z.object({
  text: z.string(),
  width: z.number().nonnegative(),
  start: TextCursorSchema.optional(),
  end: TextCursorSchema.optional(),
});

export type MeasuredLine = z.infer<typeof MeasuredLineSchema>;

/**
 * Pretext measurement output for a node or text block, including exact bounding box dimensions.
 */
export const MeasuredTextSchema = z.object({
  lines: z.array(MeasuredLineSchema),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
  lineHeight: z.number().positive(),
  lineCount: z.number().int().nonnegative(),
  font: z.string().min(1),
  subtitleLines: z.array(MeasuredLineSchema).optional(),
  subtitleLineHeight: z.number().positive().optional(),
  subtitleFont: z.string().min(1).optional(),
});

export type MeasuredText = z.infer<typeof MeasuredTextSchema>;

/**
 * 2D point in canvas SVG coordinates.
 */
export const PointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export type Point = z.infer<typeof PointSchema>;

/**
 * Positioned node bounding box output by the deterministic layout solver (`elkjs` / `d3`).
 */
export const PositionedNodeSchema = z.object({
  id: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
  groupId: z.string().min(1).optional(),
});

export type PositionedNode = z.infer<typeof PositionedNodeSchema>;

/**
 * Positioned container bounding box for a `SceneGroup`.
 */
export const PositionedGroupSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export type PositionedGroup = z.infer<typeof PositionedGroupSchema>;

/**
 * Routed edge geometry produced from ELK edge sections and `d3-shape` curve generators.
 */
export const RoutedEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  label: z.string().optional(),
  points: z.array(PointSchema),
  path: z.string(),
  labelPosition: PointSchema.optional(),
  status: NodeStatusSchema.optional(),
  dashed: z.boolean().optional(),
});

export type RoutedEdge = z.infer<typeof RoutedEdgeSchema>;

/**
 * Solved layout geometry for the active scene.
 */
export const SceneLayoutSchema = z.object({
  nodes: z.record(z.string(), PositionedNodeSchema),
  edges: z.array(RoutedEdgeSchema),
  groups: z.record(z.string(), PositionedGroupSchema).optional(),
});

export type SceneLayout = z.infer<typeof SceneLayoutSchema>;

/**
 * Bidirectional chat-to-canvas selection, hover, and camera focus state.
 */
export const SceneSelectionSchema = z.object({
  selectedNodeIds: z.array(z.string().min(1)),
  hoveredNodeId: z.string().min(1).nullable(),
  focusedNodeIds: z.array(z.string().min(1)),
});

export type SceneSelection = z.infer<typeof SceneSelectionSchema>;

/**
 * Canonical serializable snapshot of the canvas scene (for `sceneStore`, replay, and deliverables).
 */
export const SceneSnapshotSchema = z.object({
  version: z.number().int().nonnegative().default(1),
  turn: z.number().int().nonnegative().default(0),
  activeSurface: SurfaceTypeSchema.default('graph'),
  surfaceReason: z.string().optional(),
  nodes: z.record(z.string(), SceneNodeSchema),
  nodeOrder: z.array(z.string().min(1)),
  edges: z.record(z.string(), SceneEdgeSchema),
  edgeOrder: z.array(z.string().min(1)),
  groups: z.record(z.string(), SceneGroupSchema),
  annotations: z.array(SceneAnnotationSchema),
  measured: z.record(z.string(), MeasuredTextSchema),
  layout: SceneLayoutSchema,
  selection: SceneSelectionSchema.default({
    selectedNodeIds: [],
    hoveredNodeId: null,
    focusedNodeIds: [],
  }),
  payload: SurfacePayloadSchema.optional(),
});

export type SceneSnapshot = z.infer<typeof SceneSnapshotSchema>;

/**
 * Creates an empty, schema-valid `SceneSnapshot` for initial state or resets.
 */
export function createEmptySceneSnapshot(activeSurface: SurfaceType = 'graph'): SceneSnapshot {
  return {
    version: 1,
    turn: 0,
    activeSurface,
    nodes: {},
    nodeOrder: [],
    edges: {},
    edgeOrder: [],
    groups: {},
    annotations: [],
    measured: {},
    layout: {
      nodes: {},
      edges: [],
    },
    selection: {
      selectedNodeIds: [],
      hoveredNodeId: null,
      focusedNodeIds: [],
    },
  };
}
