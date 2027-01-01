import { getDb } from '../data/db';
import { getMistakesByDict, putMistake } from '../data/repositories';
import type { FsrsCard, Mistake, ReviewLogEntry, Skill } from '../data/types';
import {
  applyRating, dictIdOfCard, earliestKnownStudy, newCard, withRatingLock,
  type RatingValue,
} from './fsrs';
import { cardIdFor, skillsForNewWord } from './fsrs-queue';
import { dictById } from '../data/content';
import { DEFAULT_SETTINGS } from '../data/types';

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

export function recordWrong(
  dictId: string,
  opts: { kind: string; lessonId?: string | null; now?: Date },
): Promise<Mistake> {
  // Per-word queue (review7 #1 audit): the mistake row is shared
  // with quiz/review writes of the same word.
  return withRatingLock(dictId, async () => {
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
  });
}

/** Returns the updated mistake, or undefined if the word was never missed. */
export function recordCorrect(
  dictId: string, now: Date = new Date(),
): Promise<Mistake | undefined> {
  return withRatingLock(dictId, async () => {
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
  });
}

/**
 * Quiz/listening answer hook used by LessonPlayer.
 * Wrong: mistake book + matching card rated Again.
 * Correct: advances the mistake-book streak (2 in a row = resolved).
 *
 * Review6 #2: ONE IndexedDB transaction (mistakes + cards +
 * reviewLog + settings read), so a storage failure can no longer
 * leave the mistake counted but the card unrated (or vice versa),
 * and an `attemptId` idempotency marker on the mistake row makes
 * UI retries safe: re-recording the same attempt is a no-op
 * instead of double-counting the mistake / streak / Again rating.
 * Callers that retry MUST pass the same attemptId; without one a
 * fresh id is generated (single-shot callers keep old behaviour).
 */
export async function recordQuizAnswer(
  dictId: string, correct: boolean,
  opts: { kind: string; lessonId?: string | null; now?: Date; attemptId?: string },
): Promise<void> {
  const now = opts.now ?? new Date();
  const attemptId = opts.attemptId
    ?? `quiz-${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`;
  const skill = skillForKind(opts.kind);
  // Serialise with review ratings of the same card (rating lock),
  // so a quiz Again cannot race a review rating of that card.
  await withRatingLock(dictId, async () => {
    const db = await getDb();
    const tx = db.transaction(
      ['mistakes', 'cards', 'reviewLog', 'settings'], 'readwrite');
    try {
      const rows = await tx.objectStore('mistakes')
        .index('dictId').getAll(dictId) as Mistake[];
      const existing = rows.find((m) => m.mistakeId === `m-${dictId}`)
        ?? rows.sort((a, b) => b.lastAt.localeCompare(a.lastAt))[0];
      if (existing?.lastQuizAttemptId === attemptId) {
        await tx.done; // already recorded: retry is a no-op
        return;
      }
      if (correct) {
        if (existing && !existing.resolved) {
          const correctStreak = existing.correctStreak + 1;
          const resolved = correctStreak >= 2;
          await tx.objectStore('mistakes').put({
            ...existing, mistakeId: `m-${dictId}`, correctStreak,
            resolved, lastAt: now.toISOString(),
            resolvedAt: resolved ? now.toISOString() : null,
            lastQuizAttemptId: attemptId,
          } satisfies Mistake);
        }
        // Never missed / already resolved: nothing to record, and a
        // retry recomputes the same nothing -- idempotent by shape.
        await tx.done;
        return;
      }
      // Wrong: mistake book first (same transaction).
      await tx.objectStore('mistakes').put({
        mistakeId: `m-${dictId}`, dictId,
        lessonId: opts.lessonId ?? existing?.lessonId ?? null,
        kind: opts.kind,
        count: (existing?.count ?? 0) + 1,
        correctStreak: 0, resolved: false,
        lastAt: now.toISOString(), resolvedAt: null,
        lastQuizAttemptId: attemptId,
      } satisfies Mistake);
      // Create the word's cards if missing (source=mistake), reading
      // settings inside the transaction. Writing cards are never
      // auto-created unless reinforcement is on.
      const entry = dictById.get(dictId);
      if (entry) {
        const row = await tx.objectStore('settings').get('app') as
          { value?: Partial<typeof DEFAULT_SETTINGS> } | undefined;
        const settings = { ...DEFAULT_SETTINGS, ...(row?.value ?? {}) };
        const skills = skillsForNewWord(entry.characters, {
          writingReinforcement: settings.writingReinforcement,
        });
        for (const sk of skills) {
          const cid = cardIdFor(dictId, sk);
          if (!(await tx.objectStore('cards').get(cid))) {
            await tx.objectStore('cards').put(
              newCard(dictId, sk, 'mistake', entry.introducedIn ?? null, now));
          }
        }
      }
      // Rate the matching skill card Again. A writing mistake with
      // no writing card still lands in the mistake book, just with
      // no Again rating (previous behaviour, now explicit).
      const cardId = cardIdFor(dictId, skill);
      const card = await tx.objectStore('cards').get(cardId) as FsrsCard | undefined;
      if (card) {
        const priorLog = card.firstReviewedAt ? []
          : await tx.objectStore('reviewLog').index('cardId').getAll(cardId) as ReviewLogEntry[];
        const updated = applyRating(card, 1, now, earliestKnownStudy(card, priorLog));
        await tx.objectStore('cards').put(updated);
        await tx.objectStore('reviewLog').add({
          cardId, dictId, skill, rating: 1,
          stateBefore: card.state, reviewedAt: now.toISOString(),
          dueAfter: updated.due, source: 'quiz',
        } satisfies ReviewLogEntry);
      }
      await tx.done;
    } catch (e) {
      // Roll the whole attempt back so a retry starts clean.
      try { tx.abort(); } catch { /* already finished */ }
      await tx.done.catch(() => {});
      throw e;
    }
  }, `quiz:${attemptId}`);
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
  return withRatingLock(dictIdOfCard(cardId), async () => {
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
  }, `rate:${cardId}:${rating}:${now.getTime()}`);
}

/** Manual move back to 未攻克 from the mistake-book page. */
export function reopenMistake(mistake: Mistake, now: Date = new Date()): Promise<Mistake> {
  return withRatingLock(mistake.dictId, async () => {
  const next: Mistake = {
    ...mistake, resolved: false, correctStreak: 0,
    resolvedAt: null, lastAt: now.toISOString(),
  };
  await putMistake(next as unknown as Record<string, unknown>);
  return next;
  });
}
