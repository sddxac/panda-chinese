import { getMistakesByDict, putMistake } from '../data/repositories';
import type { Mistake, Skill } from '../data/types';
import { ensureCardsForWord, rateAndLog, type RatingValue } from './fsrs';
import { cardIdFor } from './fsrs-queue';

/**
 * Mistake book linkage (M1.3): the mistake book tracks WHAT was wrong,
 * FSRS tracks WHEN to practise it again.
 * - Wrong quiz/listening answer: upsert mistake (count+1, streak reset,
 *   unresolved) and rate the matching skill card Again (creating the
 *   word's cards first if needed, source=mistake).
 * - Correct answer / non-Again review rating: correctStreak+1; at 2
 *   consecutive correct the mistake moves to 已攻克 (resolved).
 * - Again in review also counts as wrong for the mistake book.
 */

export function skillForKind(kind: string): Skill {
  if (kind === 'listening' || kind === 'dictation' || kind === 'choose-meaning') return 'listening';
  if (kind === 'tone-choice' || kind === 'choose-pinyin' || kind === 'pinyin-tone') return 'pinyin-tone';
  if (kind === 'writing') return 'writing';
  return 'meaning';
}

async function loadMistake(dictId: string): Promise<Mistake | undefined> {
  const rows = (await getMistakesByDict(dictId)) as Mistake[];
  // One row per word going forward; merge legacy timestamped rows by
  // preferring the deterministic id, else the most recent.
  return rows.find((m) => m.mistakeId === `m-${dictId}`)
    ?? rows.sort((a, b) => b.lastAt.localeCompare(a.lastAt))[0];
}

export async function recordWrong(
  dictId: string,
  opts: { kind: string; lessonId?: string | null; now?: Date },
): Promise<Mistake> {
  const now = opts.now ?? new Date();
  const existing = await loadMistake(dictId);
  const mistake: Mistake = {
    mistakeId: `m-${dictId}`,
    dictId,
    lessonId: opts.lessonId ?? existing?.lessonId ?? null,
    kind: opts.kind,
    count: (existing?.count ?? 0) + 1,
    correctStreak: 0,
    resolved: false,
    lastAt: now.toISOString(),
    resolvedAt: null,
  };
  await putMistake(mistake as unknown as Record<string, unknown>);
  return mistake;
}

/** Returns the updated mistake, or undefined if the word was never missed. */
export async function recordCorrect(
  dictId: string, now: Date = new Date(),
): Promise<Mistake | undefined> {
  const existing = await loadMistake(dictId);
  if (!existing || existing.resolved) return existing;
  const correctStreak = existing.correctStreak + 1;
  const resolved = correctStreak >= 2;
  const mistake: Mistake = {
    ...existing,
    mistakeId: `m-${dictId}`,
    correctStreak,
    resolved,
    lastAt: now.toISOString(),
    resolvedAt: resolved ? now.toISOString() : null,
  };
  await putMistake(mistake as unknown as Record<string, unknown>);
  return mistake;
}

/**
 * Quiz/listening answer hook used by LessonPlayer.
 * Wrong: mistake book + matching card rated Again.
 * Correct: advances the mistake-book streak (2 in a row = resolved).
 */
export async function recordQuizAnswer(
  dictId: string, correct: boolean,
  opts: { kind: string; lessonId?: string | null; now?: Date },
): Promise<void> {
  const now = opts.now ?? new Date();
  if (correct) {
    await recordCorrect(dictId, now);
    return;
  }
  await recordWrong(dictId, { ...opts, now });
  await ensureCardsForWord(dictId, { source: 'mistake', now });
  const skill = skillForKind(opts.kind);
  // Writing cards are never auto-created; a writing mistake without a
  // writing card still lands in the mistake book, just no Again rating.
  try {
    await rateAndLog(cardIdFor(dictId, skill), 1, { now, source: 'quiz' });
  } catch { /* card does not exist (writing) — mistake book already updated */ }
}

/** Review-session rating with mistake-book linkage. */
export async function rateCardWithMistakes(
  cardId: string, rating: RatingValue, now: Date = new Date(),
) {
  const updated = await rateAndLog(cardId, rating, { now, source: 'review' });
  if (rating === 1) {
    await recordWrong(updated.dictId, { kind: updated.skill, now });
  } else {
    await recordCorrect(updated.dictId, now);
  }
  return updated;
}

/** Manual move back to 未攻克 from the mistake-book page. */
export async function reopenMistake(mistake: Mistake, now: Date = new Date()): Promise<Mistake> {
  const next: Mistake = {
    ...mistake, resolved: false, correctStreak: 0,
    resolvedAt: null, lastAt: now.toISOString(),
  };
  await putMistake(next as unknown as Record<string, unknown>);
  return next;
}
