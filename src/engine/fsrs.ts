import { createEmptyCard, fsrs, type Card, type Grade } from 'ts-fsrs';
import { dictById } from '../data/content';
import { getDb } from '../data/db';
import {
  getAllCards, getAllReviewLog, getCard, getSettings, putCard,
} from '../data/repositories';
import type { FsrsCard, ReviewLogEntry, Skill } from '../data/types';
import { buildReviewQueue, cardIdFor, skillsForNewWord } from './fsrs-queue';

export type RatingValue = 1 | 2 | 3 | 4; // Again Hard Good Easy
export const RATING_LABELS: Record<RatingValue, string> = {
  1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy',
};

const scheduler = fsrs(); // ts-fsrs default parameters (V1, no optimizer)

function toTsCard(c: FsrsCard): Card {
  return {
    due: new Date(c.due),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsedDays,
    scheduled_days: c.scheduledDays,
    learning_steps: c.learningSteps ?? 0,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state as Card['state'],
    last_review: c.lastReview ? new Date(c.lastReview) : undefined,
  };
}

function fromTsCard(base: FsrsCard, next: Card): FsrsCard {
  return {
    ...base,
    due: next.due.toISOString(),
    stability: next.stability,
    difficulty: next.difficulty,
    elapsedDays: next.elapsed_days,
    scheduledDays: next.scheduled_days,
    learningSteps: next.learning_steps,
    reps: next.reps,
    lapses: next.lapses,
    state: next.state,
    lastReview: next.last_review ? next.last_review.toISOString() : base.lastReview ?? null,
  };
}

export function newCard(
  dictId: string, skill: Skill, source: FsrsCard['source'],
  introducedIn: string | null, now: Date,
): FsrsCard {
  const empty = createEmptyCard(now);
  return {
    cardId: cardIdFor(dictId, skill), dictId, skill, source, introducedIn,
    due: empty.due.toISOString(),
    stability: empty.stability, difficulty: empty.difficulty,
    elapsedDays: empty.elapsed_days, scheduledDays: empty.scheduled_days,
    learningSteps: empty.learning_steps,
    reps: empty.reps, lapses: empty.lapses, state: empty.state,
    lastReview: null, suspended: false, createdAt: now.toISOString(),
    firstReviewedAt: null,
  };
}

/**
 * Earliest KNOWN study time of a legacy card (second-review M1,
 * third-review fix): ONLY real study evidence -- the earliest
 * reviewLog entry for the card/word, or the card's own lastReview.
 * createdAt is deliberately excluded: a card created yesterday but
 * first studied today must count against TODAY's new-word quota,
 * not be backdated to its creation day. Returns null when nothing
 * is known; callers then treat a never-reviewed card as genuinely
 * new (stamped "now") and never fabricate a past study time.
 */
export function earliestKnownStudy(
  card: FsrsCard, log: ReviewLogEntry[] = [],
): string | null {
  const stamps = [
    card.firstReviewedAt,
    ...log.filter((r) => r.cardId === card.cardId || r.dictId === card.dictId)
      .map((r) => r.reviewedAt),
    card.lastReview,
  ].filter((s): s is string => !!s);
  return stamps.length ? stamps.sort()[0] : null;
}

/** Pure rating step: returns the rescheduled card (does not persist).
 *  `earliestKnown` = earliestKnownStudy() from the caller's log read,
 *  used only to backfill legacy cards (see below). */
export function applyRating(
  card: FsrsCard, rating: RatingValue, now: Date, earliestKnown?: string | null,
): FsrsCard {
  const { card: next } = scheduler.next(toTsCard(card), now, rating as Grade);
  const updated = fromTsCard(card, next);
  // M1: stamp the word's true first-study time once; the daily
  // new-word quota counts from this, never from card creation.
  // Second-review fix: only a genuinely new card (never reviewed)
  // is stamped "now". A legacy card reviewed before the stamp
  // existed is backfilled with its earliest known study time, so
  // re-reviewing it after the upgrade does not consume today's
  // new-word allowance.
  if (!updated.firstReviewedAt) {
    const neverReviewed = card.state === 0 && card.reps === 0 && !card.lastReview;
    updated.firstReviewedAt = neverReviewed
      ? now.toISOString()
      : earliestKnown ?? earliestKnownStudy(card);
  }
  return updated;
}

/** Human interval preview for rating buttons, e.g. "<10m", "1d", "8d". */
export function intervalPreview(card: FsrsCard, rating: RatingValue, now: Date): string {
  const due = new Date(applyRating(card, rating, now).due).getTime();
  const mins = Math.round((due - now.getTime()) / 60000);
  if (mins < 60) return `<${Math.max(1, mins)}m`;
  const hours = Math.round(mins / 60);
  if (hours < 36) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

/**
 * Per-word serial queue for every operation that reads-then-writes a
 * word's cards / mistake row (review7 #1).
 *
 * The old in-flight lock COALESCED concurrent calls for the same
 * card: a second, different operation (another quiz attempt, or a
 * review rating racing a quiz) received the first operation's
 * promise and its own callback never ran -- a review could even
 * resolve to a quiz's `undefined` instead of the updated card.
 *
 * Now different operations QUEUE and each runs to completion with
 * its own result. Only a genuinely identical attempt joins an
 * in-flight one, via an explicit `dedupeKey` (quiz attemptId, or
 * card+rating+timestamp for a rating double-submit; the review UI
 * additionally has a synchronous double-tap lock). The queue key is
 * the dictId, not the cardId, because the mistake row is per-word:
 * a listening quiz and a meaning rating of the same word must not
 * race each other's mistake update either. Card creation
 * (ensureCardsForWord / ensureWritingCardsForChar) runs on the same
 * queue so its check-then-put cannot overwrite a just-rated card.
 */
const wordQueues = new Map<string, Promise<unknown>>();
const dedupeInFlight = new Map<string, Promise<unknown>>();
export function withRatingLock<T>(
  dictId: string, run: () => Promise<T>, dedupeKey?: string,
): Promise<T> {
  const dkey = dedupeKey ? `${dictId}\0${dedupeKey}` : null;
  if (dkey) {
    const existing = dedupeInFlight.get(dkey);
    if (existing) return existing as Promise<T>;
  }
  const tail = wordQueues.get(dictId) ?? Promise.resolve();
  const p: Promise<T> = tail.then(run, run);
  const settled = p.then(() => {}, () => {});
  wordQueues.set(dictId, settled);
  void settled.then(() => {
    if (wordQueues.get(dictId) === settled) wordQueues.delete(dictId);
  });
  if (dkey) {
    dedupeInFlight.set(dkey, p);
    void settled.then(() => {
      if (dedupeInFlight.get(dkey) === p) dedupeInFlight.delete(dkey);
    });
  }
  return p;
}

/** dictId part of a `dictId:skill` cardId (dictIds contain no ':'). */
export const dictIdOfCard = (cardId: string) => cardId.split(':')[0];

/**
 * Create the skill cards for a word if missing (never resets existing).
 * Writing card only when writing reinforcement is on or a character of
 * the word was actually traced. Returns created card ids.
 */
export async function ensureCardsForWord(
  dictId: string,
  opts: {
    source?: FsrsCard['source'];
    tracedChars?: ReadonlySet<string>;
    now?: Date;
  } = {},
): Promise<string[]> {
  const entry = dictById.get(dictId);
  if (!entry) throw new Error(`unknown dictId: ${dictId}`);
  // On the per-word queue (review7 #1 audit): check-then-put must
  // not race a rating/quiz of the same word and overwrite its card.
  return withRatingLock(dictId, async () => {
    const settings = await getSettings();
    const skills = skillsForNewWord(entry.characters, {
      writingReinforcement: settings.writingReinforcement,
      tracedChars: opts.tracedChars,
    });
    const now = opts.now ?? new Date();
    const created: string[] = [];
    for (const skill of skills) {
      const cardId = cardIdFor(dictId, skill);
      if (await getCard(cardId)) continue;
      await putCard(newCard(dictId, skill, opts.source ?? 'lesson', entry.introducedIn ?? null, now));
      created.push(cardId);
    }
    return created;
  });
}

/** 学完 vocab block 后为本课新词建卡 (source=lesson). Idempotent. */
export async function ensureLessonCards(
  wordIds: string[], now: Date = new Date(),
): Promise<string[]> {
  const created: string[] = [];
  for (const id of wordIds) {
    created.push(...await ensureCardsForWord(id, { source: 'lesson', now }));
  }
  return created;
}

/**
 * After actually tracing/recalling a character, create writing cards for
 * the given candidate words containing it (typically the lesson's new
 * words). This is the ONLY default path to a writing card besides the
 * writing-reinforcement setting.
 */
export async function ensureWritingCardsForChar(
  char: string, candidateWordIds: string[], now: Date = new Date(),
): Promise<string[]> {
  const created: string[] = [];
  for (const dictId of candidateWordIds) {
    const entry = dictById.get(dictId);
    if (!entry || !entry.characters.includes(char)) continue;
    const cardId = cardIdFor(dictId, 'writing');
    // Per-word queue (review7 #1 audit), same as ensureCardsForWord.
    const made = await withRatingLock(dictId, async () => {
      if (await getCard(cardId)) return false;
      await putCard(newCard(dictId, 'writing', 'lesson', entry.introducedIn ?? null, now));
      return true;
    });
    if (made) created.push(cardId);
  }
  return created;
}

/**
 * Persist a rating + reviewLog entry atomically (review M3): read,
 * reschedule, write card and write log inside ONE IndexedDB
 * readwrite transaction, so a crash/close mid-rating cannot leave a
 * rescheduled card without its log (or vice versa). Mistake-book
 * linkage lives in mistakes.ts (rateCardWithMistakes), which uses
 * the same lock and a single transaction including the mistake row.
 */
export function rateAndLog(
  cardId: string, rating: RatingValue,
  opts: { now?: Date; source?: ReviewLogEntry['source'] } = {},
): Promise<FsrsCard> {
  const now = opts.now ?? new Date();
  // Queue per word; dedupe only an identical re-submit (same card,
  // rating and timestamp -- a double-tap), never a different op.
  return withRatingLock(dictIdOfCard(cardId), async () => {
    const db = await getDb();
    const tx = db.transaction(['cards', 'reviewLog'], 'readwrite');
    const card = await tx.objectStore('cards').get(cardId) as FsrsCard | undefined;
    if (!card) {
      await tx.done.catch(() => {});
      throw new Error(`unknown card: ${cardId}`);
    }
    // Legacy backfill: earliest log entry for this card, read inside
    // the same transaction, so applyRating never stamps "now" on a
    // card first studied before firstReviewedAt existed.
    const priorLog = card.firstReviewedAt ? []
      : await tx.objectStore('reviewLog').index('cardId').getAll(cardId) as ReviewLogEntry[];
    const updated = applyRating(card, rating, now, earliestKnownStudy(card, priorLog));
    await tx.objectStore('cards').put(updated);
    await tx.objectStore('reviewLog').add({
      cardId, dictId: card.dictId, skill: card.skill, rating,
      stateBefore: card.state, reviewedAt: now.toISOString(),
      dueAfter: updated.due, source: opts.source ?? 'review',
    } satisfies ReviewLogEntry);
    await tx.done;
    return updated;
  }, `rateAndLog:${cardId}:${rating}:${now.getTime()}`);
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Words whose FIRST study happened on `day` (review M1). Derived
 * from each word's earliest firstReviewedAt stamp; legacy cards
 * without the stamp fall back to the earliest reviewLog entry for
 * the word, then to lastReview of a once-reviewed card. Card
 * creation date (createdAt) is deliberately NOT used: a backlog of
 * cards created yesterday but first studied today counts today,
 * and cards created today but not yet studied count for nothing.
 */
export function wordsStartedOn(
  cards: FsrsCard[], day: Date, reviewLog: ReviewLogEntry[] = [],
): Set<string> {
  const key = dayKey(day);
  const firstByWord = new Map<string, string>();
  const note = (dictId: string, iso: string | null | undefined) => {
    if (!iso) return;
    const prev = firstByWord.get(dictId);
    if (!prev || iso < prev) firstByWord.set(dictId, iso);
  };
  for (const c of cards) note(c.dictId, c.firstReviewedAt);
  // Log entries compete on equal footing (note keeps the minimum):
  // a legacy word whose stamp was backfilled late must not outrank
  // its true earliest log entry.
  for (const r of reviewLog) note(r.dictId, r.reviewedAt);
  for (const c of cards) {
    if (!firstByWord.has(c.dictId) && c.state !== 0 && c.reps <= 1) {
      note(c.dictId, c.lastReview);
    }
  }
  const words = new Set<string>();
  for (const [dictId, iso] of firstByWord) {
    if (dayKey(new Date(iso)) === key) words.add(dictId);
  }
  return words;
}

/** Distinct words whose first study happened today (counts against
 *  the daily new-word cap so a big lesson does not create debt). */
export function newWordsStartedOn(
  cards: FsrsCard[], day: Date, reviewLog: ReviewLogEntry[] = [],
): number {
  return wordsStartedOn(cards, day, reviewLog).size;
}

export interface TodayQueue {
  queue: FsrsCard[];
  dueCount: number;
  newAllowance: number;
  newAvailable: number;
}

/** Pure queue construction from a card snapshot (injectable clock). */
export function queueFromCards(
  cards: FsrsCard[], now: Date, dailyNewWords: number,
  reviewLog: ReviewLogEntry[] = [],
): TodayQueue {
  const active = cards.filter((c) => !c.suspended);
  const due = active.filter((c) => c.state !== 0 && new Date(c.due) <= now);
  const fresh = active.filter((c) => c.state === 0)
    .sort((a, b) => (a.createdAt ?? a.due).localeCompare(b.createdAt ?? b.due)
      || a.cardId.localeCompare(b.cardId));
  const startedWords = wordsStartedOn(active, now, reviewLog);
  const newAllowance = Math.max(0, dailyNewWords - startedWords.size);
  return {
    // Remaining skill cards of words already counted today ride
    // along without charging the quota a second time (M1).
    queue: buildReviewQueue(due, fresh, newAllowance, startedWords),
    dueCount: due.length,
    newAllowance,
    newAvailable: new Set(fresh.map((c) => c.dictId)).size,
  };
}

export async function queueForToday(now: Date = new Date()): Promise<TodayQueue> {
  const [cards, settings, log] = await Promise.all([
    getAllCards(), getSettings(), getAllReviewLog(),
  ]);
  return queueFromCards(cards, now, settings.dailyNewWords, log as ReviewLogEntry[]);
}

/** Expected review load: due counts for today + the next `days-1` days. */
export function forecastDue(
  cards: FsrsCard[], now: Date, days = 7,
): { date: string; count: number }[] {
  const out: { date: string; count: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() + i);
    out.push({ date: dayKey(d), count: 0 });
  }
  const todayEnd = new Date(now);
  todayEnd.setUTCHours(23, 59, 59, 999);
  for (const c of cards) {
    if (c.suspended || c.state === 0) continue;
    const due = new Date(c.due);
    if (due <= todayEnd) { out[0].count++; continue; }
    const idx = out.findIndex((o) => o.date === dayKey(due));
    if (idx > 0) out[idx].count++;
  }
  return out;
}
