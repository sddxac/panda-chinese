import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getDb, STORES } from '../src/data/db';
import {
  getSettings, saveSettings, replaceDictionary, searchDictionary,
  putCard, getDueCards, getMeta, setMeta,
} from '../src/data/repositories';
import { DEFAULT_SETTINGS } from '../src/data/types';

describe('IndexedDB layer (fake-indexeddb)', () => {
  it('creates all stores', async () => {
    const db = await getDb();
    for (const s of STORES) expect(db.objectStoreNames.contains(s)).toBe(true);
  });

  it('settings round-trip with defaults (daily new words 6, writing off)', async () => {
    const s = await getSettings();
    expect(s.dailyNewWords).toBe(DEFAULT_SETTINGS.dailyNewWords);
    expect(s.writingReinforcement).toBe(false);
    await saveSettings({ ...s, dailyNewWords: 5 });
    expect((await getSettings()).dailyNewWords).toBe(5);
  });

  it('meta round-trip', async () => {
    await setMeta('contentVersion', '2026-12-29');
    expect(await getMeta('contentVersion')).toBe('2026-12-29');
  });

  it('dictionary replace + search by hanzi/pinyin/english', async () => {
    await replaceDictionary([{
      dictId: 'w-nihao', hanzi: '你好', pinyin: 'nǐ hǎo', pinyinPlain: 'nihao',
      senses: ['hello'], hskLevel: 1, hskStandard: 'HSK3.0-2025', characters: ['你', '好'],
    }]);
    expect((await searchDictionary('你好'))[0]?.dictId).toBe('w-nihao');
    expect((await searchDictionary('nihao'))[0]?.dictId).toBe('w-nihao');
    expect((await searchDictionary('hello'))[0]?.dictId).toBe('w-nihao');
  });

  it('due cards query by due index', async () => {
    await putCard({
      cardId: 'w-nihao:meaning', dictId: 'w-nihao', skill: 'meaning', source: 'lesson',
      due: '2026-12-29T00:00:00.000Z', stability: 1, difficulty: 5,
      elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0,
    });
    const due = await getDueCards('2026-12-30T00:00:00.000Z');
    expect(due.map((c) => c.cardId)).toContain('w-nihao:meaning');
    const notYet = await getDueCards('2026-12-28T00:00:00.000Z');
    expect(notYet.map((c) => c.cardId)).not.toContain('w-nihao:meaning');
  });
});
