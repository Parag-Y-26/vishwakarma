import { describe, expect, it } from 'vitest';
import { createEmptySceneSnapshot } from '@/types/scene';
import { saveBranchTranscript, seedForkedTranscript, type BranchTranscriptMap } from './branchTranscripts';

interface TestMessage {
  id: string;
  text: string;
  turnIndex?: number;
}

const welcome: TestMessage = { id: 'welcome', text: 'Welcome' };
const user1: TestMessage = { id: 'u1', text: 'Draw an API' };
const ai1: TestMessage = { id: 'a1', text: 'API drawn', turnIndex: 1 };
const user2: TestMessage = { id: 'u2', text: 'Add a database' };
const ai2: TestMessage = { id: 'a2', text: 'Database added', turnIndex: 2 };
const confirmation: TestMessage = { id: 'fork', text: 'Forked from Turn 1', turnIndex: 1 };

describe('branch transcripts', () => {
  it('seeds a fork through the selected turn without mutating the parent messages', () => {
    const parentMessages = [welcome, user1, ai1, user2, ai2];

    const seeded = seedForkedTranscript(parentMessages, 1, confirmation);

    expect(seeded).toEqual([welcome, user1, ai1, confirmation]);
    expect(parentMessages).toEqual([welcome, user1, ai1, user2, ai2]);
  });

  it('restores each branch with its own messages and last active turn after a round trip', () => {
    const parentMessages = [welcome, user1, ai1, user2, ai2];
    const childMessages = seedForkedTranscript(parentMessages, 1, confirmation);
    let branchStateById: Record<string, { messages: TestMessage[]; turnIndex: number }> = {};

    branchStateById = saveBranchTranscript(branchStateById, 'parent', {
      messages: parentMessages,
      turnIndex: 2,
    });
    branchStateById = saveBranchTranscript(branchStateById, 'child', {
      messages: childMessages,
      turnIndex: 1,
    });

    const childContinued = [...childMessages, user2, ai2];
    branchStateById = saveBranchTranscript(branchStateById, 'child', {
      messages: childContinued,
      turnIndex: 2,
    });

    expect(branchStateById.parent).toEqual({ messages: parentMessages, turnIndex: 2 });
    expect(branchStateById.child).toEqual({ messages: childContinued, turnIndex: 2 });
    expect(branchStateById.parent?.messages).not.toContain(confirmation);

    branchStateById = saveBranchTranscript(branchStateById, 'parent', {
      messages: [...parentMessages, { id: 'parent-note', text: 'Parent only' }],
      turnIndex: 2,
    });
    expect(branchStateById.child?.messages).toEqual(childContinued);
  });

  it('clones optional scene histories so mutations on one branch do not affect another', () => {
    const parentHistory = [createEmptySceneSnapshot('graph')];
    let branchStateById: BranchTranscriptMap<TestMessage> = {};

    branchStateById = saveBranchTranscript(branchStateById, 'parent', {
      messages: [welcome, user1, ai1],
      turnIndex: 0,
      history: parentHistory,
    });
    parentHistory.push(createEmptySceneSnapshot('simulation'));

    expect(branchStateById.parent?.history).toHaveLength(1);
    expect(branchStateById.parent?.history?.[0]?.activeSurface).toBe('graph');
  });
});
