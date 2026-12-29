import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { favouriteWord } from '../src/engine/favorites';
import { getCardsForWord, saveSettings, getSettings } from '../src/data/repositories';
import { completeBlock, freshProgress, resumeBlockIndex } from '../src/engine/progress';
import { pinyinVisible, toneClass } from '../src/engine/TokenText';
import { loadBundle } from '../tools/validate-content';

describe('favouriteWord (tap-to-define save)', () => {
  it('creates 3 skill cards, no writing card by default, idempotent', async () => {
    const created = await favouriteWord('w-nihao');
    expect(created.sort()).toEqual([
      'w-nihao:listening', 'w-nihao:meaning', 'w-nihao:pinyin-tone',
    ]);
    expect(await favouriteWord('w-nihao')).toEqual([]);
    const cards = await getCardsForWord('w-nihao');
    expect(cards).toHaveLength(3);
    expect(cards.every((c) => c.source === 'favorite' && c.state === 0)).toBe(true);
  });
  it('adds writing card only when writing reinforcement is on', async () => {
    const s = await getSettings();
    await saveSettings({ ...s, writingReinforcement: true });
    const created = await favouriteWord('w-hao');
    expect(created).toContain('w-hao:writing');
    await saveSettings({ ...s, writingReinforcement: false });
  });
});

describe('lesson progress / resume', () => {
  const lesson: any = {
    lessonId: 'hsk1-01',
    blocks: [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }],
  };
  it('resumes at first incomplete block', () => {
    let p = freshProgress('hsk1-01');
    expect(resumeBlockIndex(lesson, p)).toBe(0);
    p = completeBlock(lesson, p, 0);
    expect(p.status).toBe('in-progress');
    expect(resumeBlockIndex(lesson, p)).toBe(1);
    p = completeBlock(lesson, p, 1);
    p = completeBlock(lesson, p, 2);
    expect(p.status).toBe('completed');
    expect(p.completedAt).toBeTruthy();
  });
});

describe('TokenText helpers', () => {
  it('pinyin modes', () => {
    expect(pinyinVisible('always', false)).toBe(true);
    expect(pinyinVisible('tap', false)).toBe(false);
    expect(pinyinVisible('tap', true)).toBe(true);
    expect(pinyinVisible('hidden', true)).toBe(false);
  });
  it('tone classes', () => {
    expect(toneClass([3, 3])).toBe('tone-3');
    expect(toneClass([0])).toBe('tone-0');
    expect(toneClass(undefined)).toBe('tone-0');
  });
});

describe('M1.1 content', () => {
  it('course plan covers 300 words, lessons 1-3 authored with plan words', () => {
    const bundle = loadBundle();
    const plan = bundle.coursePlan;
    expect(plan.lessons).toHaveLength(30);
    const planned = plan.lessons.flatMap((l: any) => l.wordIds);
    expect(new Set(planned).size).toBe(300);
    for (const id of ['hsk1-01', 'hsk1-02', 'hsk1-03']) {
      const lesson = bundle.lessons.find((l: any) => l.lessonId === id);
      expect(lesson, id).toBeTruthy();
      expect(lesson.blocks.map((b: any) => b.type)).toEqual(
        expect.arrayContaining(['dialogue', 'vocab', 'grammar', 'listening', 'roleplay', 'quiz']));
    }
    const stage0 = bundle.lessons.filter((l: any) => l.stage === 'stage0');
    expect(stage0).toHaveLength(4);
    expect(stage0.every((l: any) => l.newWordIds.length === 0)).toBe(true);
  });
  it('dictionary introducedIn backfilled for all 300 words', () => {
    const bundle = loadBundle();
    expect(bundle.dictEntries.every((e: any) => /^hsk1-\d\d$/.test(e.introducedIn))).toBe(true);
  });
});
