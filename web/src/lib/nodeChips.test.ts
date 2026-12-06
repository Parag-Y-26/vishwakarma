import { describe, expect, it } from 'vitest';
import {
  buildFocusedNodePrompt,
  buildNodeActionDisplayText,
  buildNodeActionPrompt,
  buildOfflineNodeActionResult,
  computeFloatingBarPosition,
  parseInlineNodeChips,
} from './nodeChips';
import { createEmptySceneSnapshot } from '@/types/scene';

function makeSampleSnapshot() {
  const snap = createEmptySceneSnapshot('graph');
  snap.nodes = {
    'api-gateway': {
      id: 'api-gateway',
      label: 'API Gateway',
      subtitle: 'Edge Router',
      kind: 'gateway',
      status: 'active',
    },
    'orders-db': {
      id: 'orders-db',
      label: 'Orders DB',
      subtitle: 'PostgreSQL 16',
      kind: 'database',
      status: 'normal',
    },
  };
  snap.nodeOrder = ['api-gateway', 'orders-db'];
  snap.edges = {
    'e-1': {
      id: 'e-1',
      source: 'api-gateway',
      target: 'orders-db',
      label: 'SQL',
      dashed: false,
    },
  };
  snap.edgeOrder = ['e-1'];
  return snap;
}

describe('parseInlineNodeChips', () => {
  it('replaces bracketed node ids and labels with interactive chip segments', () => {
    const snap = makeSampleSnapshot();
    const segments = parseInlineNodeChips(
      'Route traffic from [API Gateway] into [orders-db] while keeping [Unknown] plain.',
      snap,
    );

    expect(segments).toEqual([
      { type: 'text', value: 'Route traffic from ' },
      { type: 'chip', nodeId: 'api-gateway', label: 'API Gateway', matchedText: '[API Gateway]' },
      { type: 'text', value: ' into ' },
      { type: 'chip', nodeId: 'orders-db', label: 'Orders DB', matchedText: '[orders-db]' },
      { type: 'text', value: ' while keeping [Unknown] plain.' },
    ]);
  });

  it('matches normalized slug/spacing variations and preserves markdown links', () => {
    const snap = makeSampleSnapshot();
    const segments = parseInlineNodeChips(
      'See [Orders DB](https://example.com) and inspect [api gateway] latency.',
      snap,
    );

    expect(segments).toEqual([
      {
        type: 'text',
        value: 'See [Orders DB](https://example.com) and inspect ',
      },
      { type: 'chip', nodeId: 'api-gateway', label: 'API Gateway', matchedText: '[api gateway]' },
      { type: 'text', value: ' latency.' },
    ]);
  });

  it('returns plain text segment when scene has no nodes', () => {
    const empty = createEmptySceneSnapshot('graph');
    expect(parseInlineNodeChips('Hello [API Gateway]', empty)).toEqual([
      { type: 'text', value: 'Hello [API Gateway]' },
    ]);
  });
});

describe('focused node prompts & offline actions', () => {
  it('prepends focused node context with upstream/downstream connections', () => {
    const snap = makeSampleSnapshot();
    const prompt = buildFocusedNodePrompt({
      userText: 'How do we cache reads?',
      focusedNode: snap.nodes['orders-db'],
      snapshot: snap,
    });

    expect(prompt).toContain('[Focused Canvas Node]');
    expect(prompt).toContain('id: "orders-db"');
    expect(prompt).toContain('upstream: API Gateway (SQL)');
    expect(prompt).toContain('How do we cache reads?');
  });

  it('formats action display text using inline node chip syntax', () => {
    const snap = makeSampleSnapshot();
    expect(buildNodeActionDisplayText('explain', snap.nodes['api-gateway'])).toBe(
      'Explain [API Gateway]',
    );
    expect(buildNodeActionPrompt('critique', snap.nodes['orders-db'], snap)).toContain(
      'Critique [Orders DB]',
    );
  });

  it('produces valid canvas patches for offline expand and critique actions', () => {
    const snap = makeSampleSnapshot();

    const expand = buildOfflineNodeActionResult('expand', snap.nodes['api-gateway'], snap);
    expect(expand.update?.action).toBe('patch_scene');
    expect(expand.replyText).toContain('[API Gateway]');

    const critique = buildOfflineNodeActionResult('critique', snap.nodes['orders-db'], snap);
    expect(critique.update?.action).toBe('patch_scene');
    if (critique.update?.action === 'patch_scene') {
      expect(critique.update.ops.some((op) => op.op === 'add_annotation')).toBe(true);
    }
  });
});

describe('computeFloatingBarPosition', () => {
  it('places the bar centered above the node and clamps inside viewport safe zones', () => {
    const pos = computeFloatingBarPosition({
      node: { id: 'n1', x: 300, y: 200, width: 180, height: 70 },
      transform: { x: 0, y: 0, k: 1 },
      container: { width: 900, height: 600 },
      barSize: { width: 300, height: 40 },
    });

    expect(pos).toEqual({
      left: 240,
      top: 148,
      placement: 'above',
    });
  });

  it('flips below the node when the node is too close to the top HUD', () => {
    const pos = computeFloatingBarPosition({
      node: { id: 'n1', x: 10, y: 20, width: 160, height: 60 },
      transform: { x: 0, y: 0, k: 1 },
      container: { width: 900, height: 600 },
      barSize: { width: 300, height: 40 },
    });

    expect(pos).toEqual({
      left: 12,
      top: 92,
      placement: 'below',
    });
  });
});
