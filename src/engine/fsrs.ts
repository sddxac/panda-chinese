import { createEmptyCard, fsrs, type Card, type Grade } from 'ts-fsrs';
import { dictById } from '../data/content';
import {
  getAllCards, getCard, getSettings, logReview, putCard,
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
  };
}

/** Pure rating step: returns the rescheduled card (does not persist). */
export function applyRating(card: FsrsCard, rating: RatingValue, now: Date): FsrsCard {
  const { card: next } = scheduler.next(toTsCard(card), now, rating as Grade);
  return fromTsCard(card, next);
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
    if (await getCard(cardId)) continue;
    await putCard(newCard(dictId, 'writing', 'lesson', entry.introducedIn ?? null, now));
    created.push(cardId);
  }
  return created;
}

/** Persist a rating + reviewLog entry. Mistake-book linkage lives in
 *  mistakes.ts (rateCardWithMistakes) to avoid a circular import. */
export async function rateAndLog(
  cardId: string, rating: RatingValue,
  opts: { now?: Date; source?: ReviewLogEntry['source'] } = {},
): Promise<FsrsCard> {
  const card = await getCard(cardId);
  if (!card) throw new Error(`unknown card: ${cardId}`);
  const now = opts.now ?? new Date();
  const updated = applyRating(card, rating, now);
  await putCard(updated);
  await logReview({
    cardId, dictId: card.dictId, skill: card.skill, rating,
    stateBefore: card.state, reviewedAt: now.toISOString(),
    dueAfter: updated.due, source: opts.source ?? 'review',
  } satisfies ReviewLogEntry);
  return updated;
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** Distinct words whose first review happened today (counts against the
 *  daily new-word cap so a big lesson does not create review debt). */
export function newWordsStartedOn(cards: FsrsCard[], day: Date): number {
  const key = dayKey(day);
  const words = new Set<string>();
  for (const c of cards) {
    if (c.state !== 0 && c.lastReview && dayKey(new Date(c.lastReview)) === key
      && c.createdAt && dayKey(new Date(c.createdAt)) === key) {
      words.add(c.dictId);
    }
  }
  return words.size;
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
): TodayQueue {
  const active = cards.filter((c) => !c.suspended);
  const due = active.filter((c) => c.state !== 0 && new Date(c.due) <= now);
  const fresh = active.filter((c) => c.state === 0)
    .sort((a, b) => (a.createdAt ?? a.due).localeCompare(b.createdAt ?? b.due)
      || a.cardId.localeCompare(b.cardId));
  const started = newWordsStartedOn(active, now);
  const newAllowance = Math.max(0, dailyNewWords - started);
  return {
    queue: buildReviewQueue(due, fresh, newAllowance),
    dueCount: due.length,
    newAllowance,
    newAvailable: new Set(fresh.map((c) => c.dictId)).size,
  };
}

export async function queueForToday(now: Date = new Date()): Promise<TodayQueue> {
  const [cards, settings] = await Promise.all([getAllCards(), getSettings()]);
  return queueFromCards(cards, now, settings.dailyNewWords);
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
