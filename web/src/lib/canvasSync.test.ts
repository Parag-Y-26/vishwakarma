import { describe, expect, it } from 'vitest';
import {
  compactManualEdits,
  formatManualEditsForPrompt,
  type ManualCanvasEdit,
} from './canvasSync';

describe('canvasSync manual edit compaction', () => {
  it('collapses repeated slider drags and formats a compact XML context block', () => {
    const edits: ManualCanvasEdit[] = [
      { kind: 'set_slider', sliderId: 'rps', label: 'Traffic', value: 20, unit: 'k/s', timestamp: 10 },
      { kind: 'set_slider', sliderId: 'rps', label: 'Traffic', value: 85, unit: 'k/s', timestamp: 20 },
      { kind: 'rename_node', nodeId: 'db', previousLabel: 'Postgres', nextLabel: 'Primary DB', timestamp: 30 },
      { kind: 'toggle_milestone', milestoneId: 'ms-ai', status: 'risk', timestamp: 40 },
    ];

    const compacted = compactManualEdits(edits);
    expect(compacted).toHaveLength(3);

    const block = formatManualEditsForPrompt(edits);
    expect(block).toContain('<user_canvas_edits>');
    expect(block).toContain('Adjusted slider "Traffic" to 85 k/s');
    expect(block).not.toContain('20 k/s');
    expect(block).toContain('Renamed node "db" from "Postgres" to "Primary DB"');
    expect(block).toContain('Set timeline milestone "ms-ai" status to "risk"');
  });

  it('returns null when no manual edits are pending', () => {
    expect(formatManualEditsForPrompt([])).toBeNull();
  });
});
