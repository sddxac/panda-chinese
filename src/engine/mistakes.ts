import { getDb } from '../data/db';
import { getMistakesByDict, putMistake } from '../data/repositories';
import type { FsrsCard, Mistake, ReviewLogEntry, Skill } from '../data/types';
import {
  applyRating, earliestKnownStudy, ensureCardsForWord, rateAndLog,
  withRatingLock, type RatingValue,
} from './fsrs';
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

/**
 * Review-session rating with mistake-book linkage, atomic (M3):
 * card reschedule + reviewLog + mistake-book update commit in ONE
 * IndexedDB transaction, under the same per-card in-flight lock as
 * rateAndLog so a double-tap records exactly one rating.
 */
export function rateCardWithMistakes(
  cardId: string, rating: RatingValue, now: Date = new Date(),
): Promise<FsrsCard> {
  return withRatingLock(cardId, async () => {
    const db = await getDb();
    const tx = db.transaction(['cards', 'reviewLog', 'mistakes'], 'readwrite');
    const card = await tx.objectStore('cards').get(cardId) as FsrsCard | undefined;
    if (!card) {
      await tx.done.catch(() => {});
      throw new Error(`unknown card: ${cardId}`);
    }
    const priorLog = card.firstReviewedAt ? []
      : await tx.objectStore('reviewLog').index('cardId').getAll(cardId) as ReviewLogEntry[];
    const updated = applyRating(card, rating, now, earliestKnownStudy(card, priorLog));
    await tx.objectStore('cards').put(updated);
    await tx.objectStore('reviewLog').add({
      cardId, dictId: card.dictId, skill: card.skill, rating,
      stateBefore: card.state, reviewedAt: now.toISOString(),
      dueAfter: updated.due, source: 'review',
    } satisfies ReviewLogEntry);
    const rows = await tx.objectStore('mistakes')
      .index('dictId').getAll(card.dictId) as Mistake[];
    const existing = rows.find((m) => m.mistakeId === `m-${card.dictId}`)
      ?? rows.sort((a, b) => b.lastAt.localeCompare(a.lastAt))[0];
    if (rating === 1) {
      await tx.objectStore('mistakes').put({
        mistakeId: `m-${card.dictId}`, dictId: card.dictId,
        lessonId: existing?.lessonId ?? null, kind: card.skill,
        count: (existing?.count ?? 0) + 1, correctStreak: 0,
        resolved: false, lastAt: now.toISOString(), resolvedAt: null,
      } satisfies Mistake);
    } else if (existing && !existing.resolved) {
      const correctStreak = existing.correctStreak + 1;
      const resolved = correctStreak >= 2;
      await tx.objectStore('mistakes').put({
        ...existing, mistakeId: `m-${card.dictId}`, correctStreak,
        resolved, lastAt: now.toISOString(),
        resolvedAt: resolved ? now.toISOString() : null,
      } satisfies Mistake);
    }
    await tx.done;
    return updated;
  });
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
