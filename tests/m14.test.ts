import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  applyBackup, exportBackup, parseBackup, summarizeBackup, validateBackup,
  type Backup,
} from '../src/data/backup';
import { getDb } from '../src/data/db';
import { getAllCards, getMeta, getSettings, saveSettings, setMeta } from '../src/data/repositories';
import { DEFAULT_SETTINGS } from '../src/data/types';

const card = (id: string) => ({
  cardId: id, dictId: 'w-nihao', skill: 'meaning', source: 'lesson',
  introducedIn: 'hsk1-01', due: '2026-12-30T09:00:00.000Z',
  stability: 1.5, difficulty: 5, elapsedDays: 0, scheduledDays: 1,
  reps: 1, lapses: 0, state: 2, lastReview: '2026-12-29T09:00:00.000Z',
});

function sampleBackup(): Backup {
  return {
    backupVersion: 1,
    exportedAt: '2026-12-29T20:00:00.000Z',
    cards: [card('w-nihao:meaning'), { ...card('w-nihao:listening'), skill: 'listening' }],
    reviewLog: [{
      cardId: 'w-nihao:meaning', dictId: 'w-nihao', skill: 'meaning',
      rating: 3, stateBefore: 0, reviewedAt: '2026-12-29T09:00:00.000Z',
      dueAfter: '2026-12-30T09:00:00.000Z', source: 'review',
    }],
    progress: [{
      lessonId: 'hsk1-01', status: 'completed', currentBlockIndex: 6,
      completedBlockIds: ['b1'], updatedAt: '2026-12-29T09:00:00.000Z',
    }],
    mistakes: [{
      mistakeId: 'w-nihao:meaning', dictId: 'w-nihao', lessonId: 'hsk1-01',
      kind: 'quiz', count: 1, correctStreak: 1, resolved: false,
      lastAt: '2026-12-29T09:00:00.000Z',
    }],
    settings: [{ key: 'app', value: { ...DEFAULT_SETTINGS, dailyNewWords: 5 } }],
    meta: [
      { key: 'contentVersion', value: 'OLD-CONTENT-DO-NOT-RESTORE' },
      { key: 'streakFreeze', value: 2 },
    ],
  };
}

describe('backup validation (bad files rejected, DB untouched)', () => {
  it('rejects non-JSON, non-object, wrong version, missing lists', () => {
    expect(() => parseBackup('not json {')).toThrow(/not valid JSON/);
    expect(() => parseBackup('[1,2]')).toThrow(/not a PandaChinese backup/);
    expect(() => parseBackup('{"backupVersion":2}')).toThrow(/Unsupported backup version/);
    const b: any = sampleBackup(); delete b.cards;
    expect(() => validateBackup(b)).toThrow(/missing the "cards" list/);
  });

  it('rejects malformed cards / progress / mistakes / kv rows', () => {
    const bad = (mutate: (b: any) => void, pattern: RegExp) => {
      const b: any = JSON.parse(JSON.stringify(sampleBackup()));
      mutate(b);
      expect(() => validateBackup(b)).toThrow(pattern);
    };
    bad((b) => { b.cards[0].skill = 'telepathy'; }, /unknown skill/);
    bad((b) => { b.cards[0].state = 9; }, /invalid FSRS state/);
    bad((b) => { delete b.cards[0].due; }, /missing "due"/);
    bad((b) => { b.progress[0] = {}; }, /no lessonId/);
    bad((b) => { b.mistakes[0] = { mistakeId: 'x' }; }, /malformed/);
    bad((b) => { b.settings = [{ key: 'app' }]; }, /not a key\/value row/);
    bad((b) => { b.exportedAt = 'yesterday-ish'; }, /exportedAt/);
  });

  it('summarises counts for the confirm dialog', () => {
    expect(summarizeBackup(sampleBackup())).toMatchObject({
      cards: 2, reviewLog: 1, progress: 1, mistakes: 1, settings: 1, meta: 2,
    });
  });
});

describe('backup round-trip through IndexedDB', () => {
  it('export -> wipe via empty import -> import restores everything', async () => {
    await setMeta('contentVersion', 'CURRENT-CONTENT');
    await applyBackup(sampleBackup());

    const exported = await exportBackup(new Date('2026-12-29T21:00:00Z'));
    expect(exported.backupVersion).toBe(1);
    expect(exported.cards).toHaveLength(2);
    expect(exported.reviewLog).toHaveLength(1);
    // auto-increment id stripped from exported review log
    expect((exported.reviewLog[0] as any).id).toBeUndefined();
    expect((await getSettings()).dailyNewWords).toBe(5);
    // protected meta key not clobbered by the old backup
    expect(await getMeta('contentVersion')).toBe('CURRENT-CONTENT');
    expect(await getMeta('streakFreeze')).toBe(2);

    // Wipe user data by importing an empty (but valid) backup.
    await applyBackup({
      backupVersion: 1, exportedAt: '2026-12-29T22:00:00.000Z',
      cards: [], reviewLog: [], progress: [], mistakes: [], settings: [], meta: [],
    });
    expect(await getAllCards()).toHaveLength(0);
    expect((await getSettings()).dailyNewWords).toBe(DEFAULT_SETTINGS.dailyNewWords);

    // Restore from the exported document (through text parse, as the UI does).
    const restored = parseBackup(JSON.stringify(exported));
    await applyBackup(restored);
    const cards = await getAllCards();
    expect(cards.map((c) => c.cardId).sort()).toEqual(['w-nihao:listening', 'w-nihao:meaning']);
    expect(cards[0].stability).toBe(1.5);
    const db = await getDb();
    expect(await db.count('reviewLog')).toBe(1);
    expect(await db.count('progress')).toBe(1);
    expect(await db.count('mistakes')).toBe(1);
    expect((await getSettings()).dailyNewWords).toBe(5);
    expect(await getMeta('contentVersion')).toBe('CURRENT-CONTENT');
  });

  it('re-importing the same backup twice does not duplicate review log', async () => {
    const b = sampleBackup();
    await applyBackup(b);
    await applyBackup(b);
    const db = await getDb();
    expect(await db.count('reviewLog')).toBe(1);
    expect(await db.count('cards')).toBe(2);
  });
});
