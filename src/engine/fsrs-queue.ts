import type { FsrsCard, Skill } from '../data/types';

/** Default new words per day. Kept low (5-6) so review debt stays manageable:
 *  each word makes up to 3 cards, so 6 words/day ≈ 18 new cards/day. */
export const DEFAULT_DAILY_NEW_WORDS = 6;

export interface CardCreationOptions {
  writingReinforcement: boolean;
  /** Characters the learner has actually traced in a writing block. */
  tracedChars?: ReadonlySet<string>;
}

/**
 * Which skill cards to create for a newly introduced word.
 * Writing cards are NOT auto-queued: only when the learner enabled
 * writing reinforcement, or has actually traced one of the word's
 * characters. This keeps the default review load down.
 */
export function skillsForNewWord(
  wordChars: string[],
  opts: CardCreationOptions,
): Skill[] {
  const skills: Skill[] = ['meaning', 'listening', 'pinyin-tone'];
  const traced = opts.tracedChars ?? new Set<string>();
  if (opts.writingReinforcement || wordChars.some((c) => traced.has(c))) {
    skills.push('writing');
  }
  return skills;
}

export function cardIdFor(dictId: string, skill: Skill): string {
  return `${dictId}:${skill}`;
}

/**
 * Sibling burying: reorder a review queue so cards of the same word
 * (different skills) do not appear consecutively, when avoidable.
 * Greedy: repeatedly take the earliest remaining card whose dictId
 * differs from the previous card; if only same-word cards remain,
 * append them in order. Relative priority order is otherwise kept.
 */
export function burySiblings<T extends { dictId: string }>(cards: T[]): T[] {
  const remaining = [...cards];
  const out: T[] = [];
  while (remaining.length) {
    const prev = out[out.length - 1]?.dictId;
    let idx = remaining.findIndex((c) => c.dictId !== prev);
    if (idx === -1) idx = 0; // only siblings left; unavoidable
    out.push(remaining.splice(idx, 1)[0]);
  }
  return out;
}

/**
 * Build today's queue: due cards first (earliest due first), then new
 * cards limited to `dailyNewWords` distinct words, then sibling burying
 * across the whole queue.
 */
export function buildReviewQueue(
  dueCards: FsrsCard[],
  newCards: FsrsCard[],
  dailyNewWords: number = DEFAULT_DAILY_NEW_WORDS,
): FsrsCard[] {
  const due = [...dueCards]
    .filter((c) => !c.suspended)
    .sort((a, b) => a.due.localeCompare(b.due));
  const newWords = new Set<string>();
  const fresh: FsrsCard[] = [];
  for (const c of newCards) {
    if (c.suspended) continue;
    if (!newWords.has(c.dictId)) {
      if (newWords.size >= dailyNewWords) continue;
      newWords.add(c.dictId);
    }
    fresh.push(c);
  }
  return burySiblings([...due, ...fresh]);
}
