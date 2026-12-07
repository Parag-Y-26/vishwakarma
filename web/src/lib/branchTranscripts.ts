import type { SceneSnapshot } from '@/types/scene';

export interface BranchTranscriptState<ChatMessage> {
  messages: ChatMessage[];
  turnIndex: number;
  history?: SceneSnapshot[];
}

export type BranchTranscriptMap<ChatMessage> = Record<string, BranchTranscriptState<ChatMessage>>;

/** Save one branch's chat transcript, turn index, and optional isolated canvas history. */
export function saveBranchTranscript<ChatMessage>(
  branchStateById: Readonly<BranchTranscriptMap<ChatMessage>>,
  branchId: string,
  state: BranchTranscriptState<ChatMessage>,
): BranchTranscriptMap<ChatMessage> {
  const saved: BranchTranscriptState<ChatMessage> = {
    messages: state.messages,
    turnIndex: state.turnIndex,
    ...(state.history ? { history: structuredClone(state.history) } : {}),
  };
  return { ...branchStateById, [branchId]: saved };
}

/** Copy the transcript through the selected turn, then append the fork confirmation. */
export function seedForkedTranscript<ChatMessage extends { turnIndex?: number }>(
  messages: readonly ChatMessage[],
  turnIndex: number,
  confirmation: ChatMessage,
): ChatMessage[] {
  const anchorIndex = messages.findLastIndex((message) => message.turnIndex === turnIndex);
  const seed = anchorIndex < 0 ? messages : messages.slice(0, anchorIndex + 1);
  return [...seed, confirmation];
}
