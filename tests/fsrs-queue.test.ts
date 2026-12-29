import { describe, expect, it } from 'vitest';
import { burySiblings, buildReviewQueue, skillsForNewWord, DEFAULT_DAILY_NEW_WORDS } from '../src/engine/fsrs-queue';
import type { FsrsCard } from '../src/data/types';

const card = (dictId: string, skill: FsrsCard['skill'], due = '2026-12-29T00:00:00Z', state = 2): FsrsCard => ({
  cardId: `${dictId}:${skill}`, dictId, skill, source: 'lesson', due,
  stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1,
  reps: 1, lapses: 0, state, lastReview: null, suspended: false,
});

describe('skillsForNewWord', () => {
  it('defaults to 3 skills, no writing card', () => {
    expect(skillsForNewWord(['好'], { writingReinforcement: false }))
      .toEqual(['meaning', 'listening', 'pinyin-tone']);
  });
  it('adds writing when reinforcement enabled', () => {
    expect(skillsForNewWord(['好'], { writingReinforcement: true })).toContain('writing');
  });
  it('adds writing after tracing a character of the word', () => {
    expect(skillsForNewWord(['你', '好'], {
      writingReinforcement: false, tracedChars: new Set(['好']),
    })).toContain('writing');
  });
  it('default daily new words is 6', () => {
    expect(DEFAULT_DAILY_NEW_WORDS).toBe(6);
  });
});

describe('burySiblings', () => {
  it('never puts same-word cards back to back when avoidable', () => {
    const input = [
      card('w-a', 'meaning'), card('w-a', 'listening'), card('w-a', 'pinyin-tone'),
      card('w-b', 'meaning'), card('w-b', 'listening'),
      card('w-c', 'meaning'),
    ];
    const out = burySiblings(input);
    expect(out).toHaveLength(input.length);
    for (let i = 1; i < out.length; i++) {
      expect(out[i].dictId).not.toBe(out[i - 1].dictId);
    }
  });
  it('keeps order when no siblings adjacent', () => {
    const input = [card('w-a', 'meaning'), card('w-b', 'meaning'), card('w-c', 'meaning')];
    expect(burySiblings(input).map((c) => c.dictId)).toEqual(['w-a', 'w-b', 'w-c']);
  });
  it('appends unavoidable siblings at the end', () => {
    const input = [card('w-a', 'meaning'), card('w-a', 'listening'), card('w-b', 'meaning')];
    const out = burySiblings(input);
    expect(out.map((c) => c.cardId)).toEqual(['w-a:meaning', 'w-b:meaning', 'w-a:listening']);
  });
});

describe('buildReviewQueue', () => {
  it('limits new cards to dailyNewWords distinct words', () => {
    const fresh: FsrsCard[] = [];
    for (let i = 0; i < 10; i++) {
      for (const s of ['meaning', 'listening', 'pinyin-tone'] as const) {
        fresh.push(card(`w-${i}`, s, '2026-12-29T00:00:00Z', 0));
      }
    }
    const q = buildReviewQueue([], fresh, 6);
    expect(new Set(q.map((c) => c.dictId)).size).toBe(6);
    expect(q).toHaveLength(18);
    for (let i = 1; i < q.length; i++) expect(q[i].dictId).not.toBe(q[i - 1].dictId);
  });
  it('due cards come before new, suspended excluded', () => {
    const due = [card('w-old', 'meaning', '2026-12-28T00:00:00Z')];
    const suspended = { ...card('w-x', 'meaning'), suspended: true };
    const q = buildReviewQueue([...due, suspended], [card('w-new', 'meaning', '2026-12-29T00:00:00Z', 0)], 6);
    expect(q.map((c) => c.dictId)).toEqual(['w-old', 'w-new']);
  });
});
