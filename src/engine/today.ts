import type { FsrsCard, LessonProgress, ReviewLogEntry } from '../data/types';
import { forecastDue, newWordsStartedOn, queueFromCards } from './fsrs';

/**
 * Today-page statistics (M1.3). All numbers come from real records —
 * progress blocks, reviewLog, recordings, traced characters. No data
 * means 0, never an invented estimate.
 *
 * Four-dimension 口径 (activity counts, shown as-is):
 * - Listening 听: completed listening blocks + listening-skill reviews
 * - Speaking 说: saved recordings + completed roleplay blocks
 * - Reading 读: completed dialogue/vocab/grammar/reading blocks
 *               + meaning & pinyin-tone reviews
 * - Writing 写: characters traced/recalled + writing-skill reviews
 * Block completion is derived from progress.completedBlockIds matched
 * against each lesson's block types (passed in as lessonBlockTypes).
 */

export interface TodayStats {
  streakDays: number;
  dueCount: number;
  newAllowance: number;
  newAvailable: number;
  reviewsToday: number;
  newWordsToday: number;
  dailyGoal: { done: number; total: number; ratio: number };
  skills: { listening: number; speaking: number; reading: number; writing: number };
  forecast: { date: string; count: number }[];
  openMistakes: number;
}

const dayKey = (iso: string) => iso.slice(0, 10);

export function computeStreak(activityDays: Set<string>, now: Date): number {
  const cursor = new Date(now);
  // Streak survives until end of today: start from today, or yesterday
  // if nothing done yet today.
  if (!activityDays.has(dayKey(cursor.toISOString()))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!activityDays.has(dayKey(cursor.toISOString()))) return 0;
  }
  let streak = 0;
  while (activityDays.has(dayKey(cursor.toISOString()))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function computeTodayStats(input: {
  now: Date;
  dailyNewWords: number;
  cards: FsrsCard[];
  reviewLog: ReviewLogEntry[];
  progress: LessonProgress[];
  recordings: { createdAt?: string }[];
  openMistakes: number;
  /** lessonId -> blockId -> block type, for skill activity counts. */
  lessonBlockTypes: Record<string, Record<string, string>>;
}): TodayStats {
  const { now } = input;
  const today = dayKey(now.toISOString());
  const queue = queueFromCards(input.cards, now, input.dailyNewWords, input.reviewLog);

  const activityDays = new Set<string>();
  for (const r of input.reviewLog) activityDays.add(dayKey(r.reviewedAt));
  for (const p of input.progress) {
    if (p.updatedAt) activityDays.add(dayKey(p.updatedAt));
    for (const w of Object.values(p.writing ?? {})) activityDays.add(dayKey(w.completedAt));
  }
  for (const r of input.recordings) if (r.createdAt) activityDays.add(dayKey(r.createdAt));

  const reviewsToday = input.reviewLog.filter((r) => dayKey(r.reviewedAt) === today).length;
  const newWordsToday = newWordsStartedOn(input.cards, now, input.reviewLog);

  // Daily goal: clear today's due queue + start dailyNewWords new words.
  // done counts today's reviews/new words; total adds what remains.
  const goalDone = reviewsToday + newWordsToday;
  const goalTotal = goalDone + queue.queue.length;

  const skills = { listening: 0, speaking: 0, reading: 0, writing: 0 };
  for (const p of input.progress) {
    const types = input.lessonBlockTypes[p.lessonId] ?? {};
    for (const blockId of p.completedBlockIds) {
      const t = types[blockId];
      if (t === 'listening') skills.listening++;
      else if (t === 'roleplay') skills.speaking++;
      else if (t === 'dialogue' || t === 'vocab' || t === 'grammar' || t === 'reading') skills.reading++;
    }
    skills.writing += Object.keys(p.writing ?? {}).length;
  }
  skills.speaking += input.recordings.length;
  for (const r of input.reviewLog) {
    if (r.skill === 'listening') skills.listening++;
    else if (r.skill === 'writing') skills.writing++;
    else skills.reading++; // meaning + pinyin-tone
  }

  return {
    streakDays: computeStreak(activityDays, now),
    dueCount: queue.dueCount,
    newAllowance: queue.newAllowance,
    newAvailable: queue.newAvailable,
    reviewsToday,
    newWordsToday,
    dailyGoal: {
      done: goalDone,
      total: goalTotal,
      ratio: goalTotal === 0 ? 1 : Math.min(1, goalDone / goalTotal),
    },
    skills,
    forecast: forecastDue(input.cards, now, 7),
    openMistakes: input.openMistakes,
  };
}
