import { z } from 'zod';

/**
 * Bidirectional Manual Canvas Edit Sync (Phase 4)
 * Captures user-driven canvas mutations (renaming, deleting, dragging, slider tweaks,
 * milestone toggles) and compacts them into a concise `<user_canvas_edits>` block
 * for the next DeepSeek Harness turn.
 */

export const ManualCanvasEditSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('rename_node'),
    nodeId: z.string().min(1),
    previousLabel: z.string(),
    nextLabel: z.string().min(1),
    timestamp: z.number(),
  }),
  z.object({
    kind: z.literal('delete_node'),
    nodeId: z.string().min(1),
    label: z.string().optional(),
    timestamp: z.number(),
  }),
  z.object({
    kind: z.literal('move_node'),
    nodeId: z.string().min(1),
    x: z.number(),
    y: z.number(),
    timestamp: z.number(),
  }),
  z.object({
    kind: z.literal('set_slider'),
    sliderId: z.string().min(1),
    label: z.string().optional(),
    value: z.number(),
    unit: z.string().optional(),
    timestamp: z.number(),
  }),
  z.object({
    kind: z.literal('toggle_milestone'),
    milestoneId: z.string().min(1),
    status: z.enum(['done', 'active', 'risk', 'planned']),
    timestamp: z.number(),
  }),
]);

export type ManualCanvasEdit = z.infer<typeof ManualCanvasEditSchema>;

/**
 * Deduplicates consecutive edits to the same target (e.g., dragging a slider 40 times
 * collapses into the single latest value) so LLM context stays compact.
 */
export function compactManualEdits(edits: readonly ManualCanvasEdit[]): ManualCanvasEdit[] {
  const byKey = new Map<string, ManualCanvasEdit>();
  for (const edit of edits) {
    const key =
      edit.kind === 'set_slider'
        ? `slider:${edit.sliderId}`
        : edit.kind === 'toggle_milestone'
          ? `milestone:${edit.milestoneId}`
          : `${edit.kind}:${edit.nodeId}`;
    byKey.set(key, edit);
  }
  return Array.from(byKey.values()).sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Formats pending manual canvas edits into a concise XML block prepended to the next
 * user prompt sent to DeepSeek Harness.
 */
export function formatManualEditsForPrompt(
  edits: readonly ManualCanvasEdit[],
): string | null {
  const compacted = compactManualEdits(edits);
  if (compacted.length === 0) return null;

  const lines = compacted.map((edit) => {
    switch (edit.kind) {
      case 'rename_node':
        return `- Renamed node "${edit.nodeId}" from "${edit.previousLabel}" to "${edit.nextLabel}"`;
      case 'delete_node':
        return `- Deleted node "${edit.nodeId}"${edit.label ? ` ("${edit.label}")` : ''}`;
      case 'move_node':
        return `- Moved node "${edit.nodeId}" to (${Math.round(edit.x)}, ${Math.round(edit.y)})`;
      case 'set_slider':
        return `- Adjusted slider "${edit.label ?? edit.sliderId}" to ${edit.value}${edit.unit ? ` ${edit.unit}` : ''}`;
      case 'toggle_milestone':
        return `- Set timeline milestone "${edit.milestoneId}" status to "${edit.status}"`;
    }
  });

  return `<user_canvas_edits>\n${lines.join('\n')}\n</user_canvas_edits>`;
}
