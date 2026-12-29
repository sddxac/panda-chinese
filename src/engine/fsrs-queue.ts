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
 * Greedy by remaining count (review M2): at each step pick, among
 * words different from the previous card, the word with the MOST
 * cards still remaining (ties: earliest due, then original order).
 * This spreads evenly -- A/B/C with 3 cards each come out
 * A B C A B C A B C instead of clumping at the tail. If only
 * same-word cards remain they append in order (unavoidable).
 */
export function burySiblings<T extends { dictId: string; due?: string }>(cards: T[]): T[] {
  const remaining = cards.map((card, index) => ({ card, index }));
  const counts = new Map<string, number>();
  for (const c of cards) counts.set(c.dictId, (counts.get(c.dictId) ?? 0) + 1);
  const out: T[] = [];
  while (remaining.length) {
    const prev = out[out.length - 1]?.dictId;
    let best = -1;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      if (cand.card.dictId === prev) continue;
      if (best === -1) { best = i; continue; }
      const cur = remaining[best];
      const byCount = (counts.get(cand.card.dictId) ?? 0) - (counts.get(cur.card.dictId) ?? 0);
      if (byCount > 0) { best = i; continue; }
      if (byCount < 0) continue;
      const byDue = (cand.card.due ?? '').localeCompare(cur.card.due ?? '');
      if (byDue < 0 || (byDue === 0 && cand.index < cur.index)) best = i;
    }
    if (best === -1) best = 0; // only siblings left; unavoidable
    const [picked] = remaining.splice(best, 1);
    counts.set(picked.card.dictId, (counts.get(picked.card.dictId) ?? 1) - 1);
    out.push(picked.card);
  }
  return out;
}

/**
 * Build today's queue: due cards first (earliest due first), then new
 * cards limited to `dailyNewWords` distinct words, then sibling burying
 * across the whole queue. Words in `alreadyCountedWords` (first studied
 * earlier today, review M1) already consumed today's allowance: their
 * remaining skill cards are included without charging the quota again.
 */
export function buildReviewQueue(
  dueCards: FsrsCard[],
  newCards: FsrsCard[],
  dailyNewWords: number = DEFAULT_DAILY_NEW_WORDS,
  alreadyCountedWords: ReadonlySet<string> = new Set(),
): FsrsCard[] {
  const due = [...dueCards]
    .filter((c) => !c.suspended)
    .sort((a, b) => a.due.localeCompare(b.due));
  const newWords = new Set<string>();
  const fresh: FsrsCard[] = [];
  for (const c of newCards) {
    if (c.suspended) continue;
    if (!alreadyCountedWords.has(c.dictId) && !newWords.has(c.dictId)) {
      if (newWords.size >= dailyNewWords) continue;
      newWords.add(c.dictId);
    }
    fresh.push(c);
  }
  return burySiblings([...due, ...fresh]);
}
