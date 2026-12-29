/**
 * Roleplay branch-graph state machine (M1.2, pure + unit-tested).
 *
 * Flow per node: npc line (listen, replay, 0.75x) -> learner choices
 * (wrong = English feedback + retry, stays on node) -> correct choice
 * -> shadow-record the chosen line (or skip) -> next node -> system
 * summary. State is plain JSON so it persists in IndexedDB progress
 * and a half-finished roleplay resumes where it stopped.
 */
import type { Block, RoleplayNode, Sentence } from '../data/types';

export type RoleplayPhase = 'npc' | 'choose' | 'shadow' | 'done';
export interface RoleplayState {
  blockId: string;
  nodeId: string;
  phase: RoleplayPhase;
  /** nodeId -> chosen choiceId (correct ones only) */
  chosen: Record<string, string>;
  attempts: number;
  wrongAttempts: number;
  recorded: string[];   // nodeIds shadow-recorded
  skipped: string[];    // nodeIds shadow-skipped
  feedbackEn: string | null;
  lastWrongChoiceId: string | null;
  completedAt?: string | null;
}

export function roleplayNodes(block: Block): Map<string, RoleplayNode> {
  return new Map((block.nodes ?? []).map((n) => [n.id, n]));
}

export function initRoleplay(block: Block): RoleplayState {
  const start = block.startNodeId ?? block.nodes?.[0]?.id ?? '';
  const node = roleplayNodes(block).get(start);
  return {
    blockId: block.id, nodeId: start,
    phase: node?.speaker === 'learner' ? 'choose' : 'npc',
    chosen: {}, attempts: 0, wrongAttempts: 0,
    recorded: [], skipped: [], feedbackEn: null, lastWrongChoiceId: null,
    completedAt: null,
  };
}

export function currentNode(block: Block, s: RoleplayState): RoleplayNode | undefined {
  return roleplayNodes(block).get(s.nodeId);
}

/** NPC line heard -> move to its next node (learner choice or end). */
export function advanceFromNpc(block: Block, s: RoleplayState): RoleplayState {
  const node = currentNode(block, s);
  if (!node || s.phase !== 'npc') return s;
  return gotoNode(block, { ...s, feedbackEn: null, lastWrongChoiceId: null }, node.next);
}

export interface ChoiceOutcome { state: RoleplayState; correct: boolean; sentence?: Sentence }

/** Pick a learner response. Wrong: feedback + retry on same node.
 *  Correct: enter shadow phase for the chosen sentence. */
export function chooseResponse(
  block: Block, s: RoleplayState, choiceId: string,
): ChoiceOutcome {
  const node = currentNode(block, s);
  const choice = node?.choices?.find((c) => c.id === choiceId);
  if (!node || !choice || s.phase !== 'choose') return { state: s, correct: false };
  const attempts = s.attempts + 1;
  if (!choice.correct) {
    return {
      correct: false, sentence: choice.sentence,
      state: {
        ...s, attempts, wrongAttempts: s.wrongAttempts + 1,
        feedbackEn: choice.feedbackEn ?? 'Not quite — try another one.',
        lastWrongChoiceId: choiceId,
      },
    };
  }
  return {
    correct: true, sentence: choice.sentence,
    state: {
      ...s, attempts, phase: 'shadow',
      chosen: { ...s.chosen, [node.id]: choiceId },
      feedbackEn: choice.feedbackEn ?? 'Good.',
      lastWrongChoiceId: null,
    },
  };
}

/** The sentence to shadow in the current shadow phase. */
export function shadowSentence(block: Block, s: RoleplayState): Sentence | undefined {
  const node = currentNode(block, s);
  const choiceId = s.chosen[s.nodeId];
  return node?.choices?.find((c) => c.id === choiceId)?.sentence;
}

/** Shadow recorded or skipped -> follow the correct choice's next. */
export function finishShadow(
  block: Block, s: RoleplayState, recorded: boolean,
): RoleplayState {
  const node = currentNode(block, s);
  const choice = node?.choices?.find((c) => c.id === s.chosen[s.nodeId]);
  if (!node || s.phase !== 'shadow') return s;
  const next: RoleplayState = {
    ...s, feedbackEn: null,
    recorded: recorded ? [...s.recorded, node.id] : s.recorded,
    skipped: recorded ? s.skipped : [...s.skipped, node.id],
  };
  return gotoNode(block, next, choice?.next ?? node.next);
}

function gotoNode(block: Block, s: RoleplayState, nodeId?: string): RoleplayState {
  const node = nodeId ? roleplayNodes(block).get(nodeId) : undefined;
  if (!node || node.speaker === 'system') {
    return {
      ...s, nodeId: node?.id ?? s.nodeId, phase: 'done',
      completedAt: new Date().toISOString(),
    };
  }
  return {
    ...s, nodeId: node.id,
    phase: node.speaker === 'learner' ? 'choose' : 'npc',
  };
}

export function roleplaySummary(block: Block, s: RoleplayState): string {
  const learnerNodes = (block.nodes ?? []).filter((n) => n.speaker === 'learner').length;
  const firstTry = Math.max(0, learnerNodes - s.wrongAttempts);
  return `You answered ${learnerNodes} turn${learnerNodes === 1 ? '' : 's'}`
    + ` (${firstTry} first-try), recorded ${s.recorded.length}, skipped ${s.skipped.length}.`;
}
