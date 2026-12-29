import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyRating, ensureLessonCards, ensureWritingCardsForChar, forecastDue,
  newCard, queueFromCards,
} from '../src/engine/fsrs';
import { recordQuizAnswer, rateCardWithMistakes } from '../src/engine/mistakes';
import {
  applyStrokeResult, freshWritingSession, judgeStroke, judgeStrokeInContext, type Pt,
} from '../src/engine/writing';
import { computeStreak, computeTodayStats } from '../src/engine/today';
import { getAllMistakes, getAllReviewLog, getCardsForWord } from '../src/data/repositories';
import type { FsrsCard } from '../src/data/types';

const DAY1 = new Date('2026-12-29T09:00:00Z');
const DAY2 = new Date('2026-12-30T09:00:00Z');

describe('stroke judging (lenient)', () => {
  const horizontal: Pt[] = [[150, 500], [500, 500], [850, 500]];
  it('passes a wobbly stroke with right order/direction/start/end', () => {
    const user: Pt[] = [[210, 430], [420, 560], [640, 450], [790, 540]];
    expect(judgeStroke(user, horizontal).ok).toBe(true);
  });
  it('fails a reversed stroke on direction', () => {
    const user: Pt[] = [[850, 500], [500, 500], [150, 500]];
    const v = judgeStroke(user, horizontal);
    expect(v.ok).toBe(false);
    expect(['wrong-start', 'wrong-direction']).toContain(v.reason);
  });
  it('fails drawing a later stroke first (wrong start = wrong order)', () => {
    // 人: stroke 1 falls left from top-centre, stroke 2 falls right.
    const stroke1: Pt[] = [[512, 800], [350, 500], [180, 150]];
    const stroke2: Pt[] = [[512, 620], [680, 380], [860, 150]];
    expect(judgeStroke(stroke2, stroke1).ok).toBe(false);
    expect(judgeStroke(stroke1, stroke1).ok).toBe(true);
  });
  it('short dot strokes are judged on position only', () => {
    const dot: Pt[] = [[700, 760], [740, 720]];
    expect(judgeStroke([[730, 710], [705, 755]], dot).ok).toBe(true); // reversed dot ok
    expect(judgeStroke([[200, 200], [240, 160]], dot).ok).toBe(false);
  });
  it('hint flashes after 2 consecutive errors, clears on success', () => {
    let s = freshWritingSession();
    s = applyStrokeResult(s, false, 6);
    expect(s.hintVisible).toBe(false);
    s = applyStrokeResult(s, false, 6);
    expect(s.hintVisible).toBe(true);
    s = applyStrokeResult(s, true, 6);
    expect(s.hintVisible).toBe(false);
    expect(s.strokeIndex).toBe(1);
    expect(s.totalErrors).toBe(2);
  });
  it('real 好 medians trace cleanly; stroke 2 first is rejected', () => {
    const data = JSON.parse(readFileSync('content/strokes/hsk1-strokes.json', 'utf8'));
    const hao = data.entries.u597d;
    expect(hao.strokes).toHaveLength(6);
    for (const median of hao.medians) {
      expect(judgeStroke(median as Pt[], median as Pt[]).ok).toBe(true);
    }
    expect(judgeStrokeInContext(hao.medians[1] as Pt[], hao.medians as Pt[][], 0).ok).toBe(false);
  });
  it('strokes file covers 246 chars, ASCII keys only', () => {
    const data = JSON.parse(readFileSync('content/strokes/hsk1-strokes.json', 'utf8'));
    expect(data.count).toBe(246);
    expect(data.missing).toEqual([]);
    expect(Object.keys(data.entries).every((k) => /^u[0-9a-f]{4,6}$/.test(k))).toBe(true);
  });
});

describe('FSRS scheduling (ts-fsrs)', () => {
  it('new card: Good enters learning (+10m), Easy graduates to days', () => {
    const card = newCard('w-nihao', 'meaning', 'lesson', 'hsk1-01', DAY1);
    const good = applyRating(card, 3, DAY1);
    expect(good.state).toBe(1);
    expect(new Date(good.due).getTime() - DAY1.getTime()).toBe(10 * 60000);
    const easy = applyRating(card, 4, DAY1);
    expect(easy.state).toBe(2);
    expect(easy.scheduledDays).toBeGreaterThanOrEqual(2);
  });
  it('Again on a review card lapses into relearning', () => {
    const card = applyRating(newCard('w-nihao', 'meaning', 'lesson', 'hsk1-01', DAY1), 4, DAY1);
    const again = applyRating(card, 1, new Date(card.due));
    expect(again.state).toBe(3);
    expect(again.lapses).toBe(1);
    expect(new Date(again.due).getTime() - new Date(card.due).getTime()).toBeLessThan(3600000);
  });

  it('next-day verification: learn day 1, due day 2, Good pushes due out', () => {
    // Day 1: lesson 1 introduces 11 words x 3 skills; cap allows 6 words.
    const words = ['w-nihao', 'w-wo', 'w-ni', 'w-jiao', 'w-mingzi', 'w-shenme',
      'w-renshi', 'w-gaoxing', 'w-hen', 'w-ye', 'w-xiexie'];
    let cards: FsrsCard[] = words.flatMap((w) =>
      (['meaning', 'listening', 'pinyin-tone'] as const)
        .map((s) => newCard(w, s, 'lesson', 'hsk1-01', DAY1)));
    const day1 = queueFromCards(cards, DAY1, 6);
    expect(new Set(day1.queue.map((c) => c.dictId)).size).toBe(6); // daily cap
    expect(day1.queue).toHaveLength(18);
    for (let i = 1; i < day1.queue.length; i++) {
      expect(day1.queue[i].dictId).not.toBe(day1.queue[i - 1].dictId); // sibling burying
    }
    // Rate everything in day-1 queue Good.
    const rated = new Map(day1.queue.map((c) => [c.cardId, applyRating(c, 3, DAY1)]));
    cards = cards.map((c) => rated.get(c.cardId) ?? c);
    // Same day: no more new words allowed (cap used up).
    const laterDay1 = queueFromCards(cards, new Date('2026-12-29T20:00:00Z'), 6);
    expect(laterDay1.newAllowance).toBe(0);
    expect(laterDay1.queue.every((c) => c.state !== 0)).toBe(true);
    // Day 2: yesterday's learning cards are due, plus next 6 new words.
    const day2 = queueFromCards(cards, DAY2, 6);
    expect(day2.dueCount).toBe(18);
    expect(day2.newAllowance).toBe(6);
    const dueIds = day2.queue.filter((c) => c.state !== 0).map((c) => c.cardId);
    expect(new Set(dueIds)).toEqual(new Set(day1.queue.map((c) => c.cardId)));
    // Rating a due card Good on day 2 graduates it to a multi-day interval.
    const graduated = applyRating(day2.queue.find((c) => c.state !== 0)!, 3, DAY2);
    expect(graduated.state).toBe(2);
    expect(new Date(graduated.due).getTime() - DAY2.getTime()).toBeGreaterThanOrEqual(86400000);
    // Forecast sees the remaining learning cards today.
    expect(forecastDue(cards, DAY2, 7)[0].count).toBe(18);
  });
});

describe('card creation rules (IndexedDB)', () => {
  it('lesson vocab creates 3 skills/word, writing NOT auto-created', async () => {
    await ensureLessonCards(['w-renshi', 'w-gaoxing'], DAY1);
    for (const w of ['w-renshi', 'w-gaoxing']) {
      const cards = await getCardsForWord(w);
      expect(cards.map((c) => c.skill).sort()).toEqual(['listening', 'meaning', 'pinyin-tone']);
      expect(cards.every((c) => c.source === 'lesson')).toBe(true);
    }
  });
  it('writing card appears only after tracing that character', async () => {
    const created = await ensureWritingCardsForChar('高', ['w-renshi', 'w-gaoxing'], DAY1);
    expect(created).toEqual(['w-gaoxing:writing']); // 认识 has no 高
    expect((await getCardsForWord('w-gaoxing')).map((c) => c.skill)).toContain('writing');
    expect((await getCardsForWord('w-renshi')).map((c) => c.skill)).not.toContain('writing');
    // Idempotent.
    expect(await ensureWritingCardsForChar('高', ['w-gaoxing'], DAY1)).toEqual([]);
  });
});

describe('mistake book linkage', () => {
  it('wrong quiz answer: mistake + Again; 2 correct in a row resolves', async () => {
    await recordQuizAnswer('w-xiexie', false, { kind: 'choose-pinyin', lessonId: 'hsk1-01', now: DAY1 });
    let rows = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-xiexie');
    expect(rows).toHaveLength(1);
    expect(rows[0].resolved).toBe(false);
    expect(rows[0].count).toBe(1);
    const card = (await getCardsForWord('w-xiexie')).find((c) => c.skill === 'pinyin-tone')!;
    expect(card.state).toBe(1); // rated Again -> learning
    expect(card.reps).toBe(1);
    const log = (await getAllReviewLog()).filter((r: any) => r.cardId === 'w-xiexie:pinyin-tone');
    expect(log.at(-1).rating).toBe(1);
    expect(log.at(-1).source).toBe('quiz');

    await recordQuizAnswer('w-xiexie', true, { kind: 'choose-pinyin', now: DAY1 });
    rows = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-xiexie');
    expect(rows[0].correctStreak).toBe(1);
    expect(rows[0].resolved).toBe(false);

    await recordQuizAnswer('w-xiexie', true, { kind: 'choose-pinyin', now: DAY2 });
    rows = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-xiexie');
    expect(rows[0].resolved).toBe(true); // 已攻克

    // Wrong again reopens it.
    await recordQuizAnswer('w-xiexie', false, { kind: 'choose-pinyin', now: DAY2 });
    rows = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-xiexie');
    expect(rows[0].resolved).toBe(false);
    expect(rows[0].count).toBe(2);
    expect(rows[0].correctStreak).toBe(0);
  });

  it('review Again feeds mistake book; Good x2 resolves', async () => {
    await ensureLessonCards(['w-mingzi'], DAY1);
    await rateCardWithMistakes('w-mingzi:meaning', 1, DAY1);
    let rows = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-mingzi');
    expect(rows[0].resolved).toBe(false);
    await rateCardWithMistakes('w-mingzi:listening', 3, DAY1);
    await rateCardWithMistakes('w-mingzi:pinyin-tone', 3, DAY1);
    rows = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-mingzi');
    expect(rows[0].resolved).toBe(true);
  });
});

describe('today stats', () => {
  it('streak counts consecutive days, survives an empty today', () => {
    const days = new Set(['2026-12-27', '2026-12-28', '2026-12-29']);
    expect(computeStreak(days, new Date('2026-12-29T20:00:00Z'))).toBe(3);
    expect(computeStreak(days, new Date('2026-12-30T08:00:00Z'))).toBe(3);
    expect(computeStreak(days, new Date('2026-12-31T08:00:00Z'))).toBe(0);
    expect(computeStreak(new Set(), DAY1)).toBe(0);
  });
  it('four-skill counts come from real records, zeros when empty', () => {
    const empty = computeTodayStats({
      now: DAY1, dailyNewWords: 6, cards: [], reviewLog: [], progress: [],
      recordings: [], openMistakes: 0, lessonBlockTypes: {},
    });
    expect(empty.skills).toEqual({ listening: 0, speaking: 0, reading: 0, writing: 0 });
    expect(empty.streakDays).toBe(0);
    expect(empty.dueCount).toBe(0);

    const stats = computeTodayStats({
      now: DAY1, dailyNewWords: 6, cards: [],
      reviewLog: [
        { cardId: 'a', dictId: 'w-a', skill: 'listening', rating: 3, stateBefore: 1, reviewedAt: DAY1.toISOString(), dueAfter: DAY2.toISOString() },
        { cardId: 'b', dictId: 'w-b', skill: 'meaning', rating: 3, stateBefore: 1, reviewedAt: DAY1.toISOString(), dueAfter: DAY2.toISOString() },
      ],
      progress: [{
        lessonId: 'hsk1-01', status: 'in-progress', currentBlockIndex: 3,
        completedBlockIds: ['hsk1-01-blk-dialogue', 'hsk1-01-blk-listening', 'hsk1-01-blk-roleplay'],
        updatedAt: DAY1.toISOString(),
        writing: { '好': { mode: 'trace', errors: 1, completedAt: DAY1.toISOString() } },
      }],
      recordings: [{ createdAt: DAY1.toISOString() }],
      openMistakes: 2,
      lessonBlockTypes: {
        'hsk1-01': {
          'hsk1-01-blk-dialogue': 'dialogue',
          'hsk1-01-blk-listening': 'listening',
          'hsk1-01-blk-roleplay': 'roleplay',
        },
      },
    });
    expect(stats.skills).toEqual({ listening: 2, speaking: 2, reading: 2, writing: 1 });
    expect(stats.streakDays).toBe(1);
    expect(stats.reviewsToday).toBe(2);
    expect(stats.openMistakes).toBe(2);
    expect(stats.forecast).toHaveLength(7);
  });
});
