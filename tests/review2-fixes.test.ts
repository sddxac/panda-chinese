import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { applyBackup, validateBackup, type Backup } from '../src/data/backup';
import { getAllCards, getSettings, putCard } from '../src/data/repositories';
import { DEFAULT_SETTINGS, type FsrsCard } from '../src/data/types';
import { buildReviewQueue } from '../src/engine/fsrs-queue';
import { applyRating, newCard, queueFromCards, rateAndLog } from '../src/engine/fsrs';
import { Recorder } from '../src/engine/recorder';
// @ts-ignore -- plain .mjs build helper
import { renderServiceWorker } from '../tools/precache.mjs';

const DAY1 = new Date('2026-12-29T09:00:00Z');
const DAY2 = new Date('2026-12-30T09:00:00Z');

function sampleBackup(): Backup {
  return {
    backupVersion: 1,
    exportedAt: '2026-12-29T20:00:00.000Z',
    cards: [{
      cardId: 'w-nihao:meaning', dictId: 'w-nihao', skill: 'meaning', source: 'lesson',
      due: '2026-12-30T09:00:00.000Z', stability: 1.5, difficulty: 5,
      elapsedDays: 0, scheduledDays: 1, reps: 1, lapses: 0, state: 2,
      lastReview: '2026-12-29T09:00:00.000Z',
    }],
    reviewLog: [],
    progress: [{
      lessonId: 'hsk1-01', status: 'completed', currentBlockIndex: 6,
      completedBlockIds: ['b1'], updatedAt: '2026-12-29T09:00:00.000Z',
      roleplay: {
        'rp-1': {
          blockId: 'rp-1', nodeId: 'n2', phase: 'choose', chosen: { n1: 'c1' },
          attempts: 2, wrongAttempts: 1, recorded: ['n1'], skipped: [],
          feedbackEn: null, lastWrongChoiceId: null, completedAt: null,
        },
      },
    }],
    mistakes: [],
    settings: [{ key: 'app', value: { ...DEFAULT_SETTINGS, dailyNewWords: 5 } }],
    meta: [],
  };
}
const clone = (b: Backup) => JSON.parse(JSON.stringify(b));

describe('review2 backup: missing tables are rejected, never filled', () => {
  it('non-backup JSON (exportedAt only) fails and leaves DB intact', async () => {
    await applyBackup(sampleBackup());
    expect(await getAllCards()).toHaveLength(1);
    const notBackup = { exportedAt: '2026-12-29T21:00:00.000Z' };
    expect(() => validateBackup(notBackup)).toThrow(/missing the "cards" table/);
    await expect(applyBackup(notBackup as any)).rejects.toThrow(/not a PandaChinese backup/);
    const cards = await getAllCards();
    expect(cards).toHaveLength(1);
    expect(cards[0].cardId).toBe('w-nihao:meaning');
    expect((await getSettings()).dailyNewWords).toBe(5);
  });

  it('legacy file missing any required table is refused', () => {
    for (const table of ['cards', 'reviewLog', 'progress', 'mistakes', 'settings', 'meta']) {
      const legacy: any = clone(sampleBackup());
      delete legacy.backupVersion;
      delete legacy[table];
      expect(() => validateBackup(legacy), table).toThrow(new RegExp(`missing the "${table}" table`));
    }
  });

  it('nested roleplay state and dictionary references are validated', () => {
    const bad = (mutate: (b: any) => void, pattern: RegExp) => {
      const b = clone(sampleBackup()); mutate(b);
      expect(() => validateBackup(b)).toThrow(pattern);
    };
    bad((b) => { b.progress[0].roleplay['rp-1'].phase = 'sideways'; }, /invalid phase/);
    bad((b) => { b.progress[0].roleplay['rp-1'].attempts = -1; }, /attempt counts/);
    bad((b) => { b.progress[0].roleplay['rp-1'].chosen = { n1: 42 }; }, /chosen/);
    bad((b) => { b.progress[0].roleplay = 'done'; }, /invalid roleplay/);
    bad((b) => { b.cards[0].dictId = 'w-not-a-word'; b.cards[0].cardId = 'w-not-a-word:meaning'; },
      /unknown dictionary word/);
    bad((b) => { b.cards[0].cardId = 'w-nihao:listening'; }, /does not match/);
    bad((b) => {
      b.mistakes.push({
        mistakeId: 'm-x', dictId: 'w-nope', kind: 'meaning', count: 1,
        correctStreak: 0, resolved: false, lastAt: '2026-12-29T09:00:00.000Z',
      });
    }, /unknown dictionary word/);
    // The well-formed sample (with roleplay state) still passes.
    expect(validateBackup(clone(sampleBackup())).cards).toHaveLength(1);
  });
});

describe('review2 FSRS: legacy backfill + due-before-new priority', () => {
  it('pre-upgrade card re-reviewed today does not eat today\'s quota', () => {
    // Studied on DAY1, then the stamp is stripped (legacy card).
    const studied = applyRating(newCard('w-nihao', 'meaning', 'lesson', 'hsk1-01', DAY1), 3, DAY1);
    const legacy: FsrsCard = { ...studied, firstReviewedAt: null };
    expect(legacy.reps).toBeGreaterThan(0);
    const rerated = applyRating(legacy, 3, DAY2);
    // Backfilled with the true earliest study time, NOT stamped today.
    expect(rerated.firstReviewedAt).toBe(DAY1.toISOString());
    const q = queueFromCards([rerated], DAY2, 6);
    expect(q.newAllowance).toBe(6); // full allowance untouched
  });

  it('rateAndLog backfills from the review log inside the transaction', async () => {
    const studied = applyRating(newCard('w-wo', 'meaning', 'lesson', 'hsk1-01', DAY1), 3, DAY1);
    await putCard({ ...studied, firstReviewedAt: null, due: DAY2.toISOString() });
    const updated = await rateAndLog('w-wo:meaning', 3, { now: DAY2 });
    expect(updated.firstReviewedAt).toBe(DAY1.toISOString());
  });

  it('due backlog strictly precedes new cards; burying stays within due', () => {
    const dueCard = (w: string, s: any, mins: number): FsrsCard => ({
      ...newCard(w, s, 'lesson', 'hsk1-01', DAY1),
      state: 2, reps: 2, lastReview: DAY1.toISOString(),
      firstReviewedAt: DAY1.toISOString(),
      due: new Date(DAY2.getTime() - mins * 60000).toISOString(),
    });
    const due = ['w-b', 'w-c'].flatMap((w) =>
      (['meaning', 'listening', 'pinyin-tone'] as const).map((s, i) => dueCard(w, s, 60 - i)));
    const fresh = (['meaning', 'listening', 'pinyin-tone'] as const)
      .map((s) => newCard('w-a', s, 'lesson', 'hsk1-01', DAY2));
    const queue = buildReviewQueue(due, fresh, 6);
    // All 6 due first (alternating B/C), new A cards only after --
    // never the old B C B C A B C interleave.
    expect(queue.slice(0, 6).map((c) => c.dictId)).toEqual(
      ['w-b', 'w-c', 'w-b', 'w-c', 'w-b', 'w-c']);
    expect(queue.slice(6).map((c) => c.dictId)).toEqual(['w-a', 'w-a', 'w-a']);
  });

  it('new card interleaves only to separate same-word due adjacency', () => {
    const dueCard = (s: any): FsrsCard => ({
      ...newCard('w-a', s, 'lesson', 'hsk1-01', DAY1),
      state: 2, reps: 2, lastReview: DAY1.toISOString(),
      firstReviewedAt: DAY1.toISOString(), due: DAY1.toISOString(),
    });
    const due = [dueCard('meaning'), dueCard('listening')];
    const fresh = [newCard('w-b', 'meaning', 'lesson', 'hsk1-01', DAY2)];
    expect(buildReviewQueue(due, fresh, 6).map((c) => c.dictId))
      .toEqual(['w-a', 'w-b', 'w-a']);
  });

  it('fresh-only queue keeps ABCABCABC burying', () => {
    const fresh = ['w-a', 'w-b', 'w-c'].flatMap((w) =>
      (['meaning', 'listening', 'pinyin-tone'] as const)
        .map((s) => newCard(w, s, 'lesson', 'hsk1-01', DAY2)));
    expect(buildReviewQueue([], fresh, 6).map((c) => c.dictId)).toEqual(
      ['w-a', 'w-b', 'w-c', 'w-a', 'w-b', 'w-c', 'w-a', 'w-b', 'w-c']);
  });
});

describe('review2 recorder: requestId dispatch + unique owner takeover', () => {
  function fakeBridge() {
    const calls: any[] = [];
    (globalThis as any).AndroidBridge = {
      startRecord: (requestId: string, recordingId?: string) =>
        calls.push(['start', requestId, recordingId]),
      stopRecord: (requestId: string) => {
        calls.push(['stop', requestId]);
        (globalThis as any).__recDone?.(true, requestId, 900);
      },
      cancelRecord: () => calls.push(['cancel']),
      playRecording: () => {},
    };
    return calls;
  }

  it('starting B explicitly resets A instead of leaving it starting', async () => {
    const calls = fakeBridge();
    const a = new Recorder('hsk1-01:s1');
    const b = new Recorder('hsk1-01:s2');
    await a.start();
    expect(a.state).toBe('starting');
    const reqA = calls[0][1];
    await b.start(); // takeover
    expect(a.state).toBe('idle'); // not stuck in 'starting'
    expect(b.state).toBe('starting');
    const reqB = calls.filter((c) => c[0] === 'start').at(-1)[1];
    // Stale callback for A is routed nowhere; B's starts B only.
    (globalThis as any).__recStarted(reqA);
    expect(a.state).toBe('idle');
    expect(b.state).toBe('starting');
    (globalThis as any).__recStarted(reqB);
    expect(b.state).toBe('recording');
    const done = await b.stop();
    expect(done?.durationMs).toBe(900);
    expect(b.state).toBe('ready');
    // Routed lifecycle stop resets only its owner.
    await a.start();
    const reqA2 = calls.filter((c) => c[0] === 'start').at(-1)[1];
    (globalThis as any).__recStarted(reqA2);
    expect(a.state).toBe('recording');
    (globalThis as any).__recStopped('paused', reqA2);
    expect(a.state).toBe('idle');
    // Third-review fix: B's completed take survives A's takeover --
    // only starting/recording operations are reset, never 'ready'.
    expect(b.state).toBe('ready');
    expect(b.playMine()).toBe(true);
    delete (globalThis as any).AndroidBridge;
  });
});

describe('review2 SW: safe update + first-play Range caching', () => {
  const sw: string = renderServiceWorker(['./', './index.html'], 'v2test');

  it('no unconditional skipWaiting / clients.claim on install/activate', () => {
    const install = sw.slice(sw.indexOf("addEventListener('install'"),
      sw.indexOf("addEventListener('message'"));
    expect(install).not.toContain('skipWaiting');
    expect(sw).not.toContain('self.clients.claim');
    // Explicit, page-requested skip remains available.
    expect(sw).toContain("e.data.type === 'SKIP_WAITING'");
  });

  it('first Range request fetches full 200, caches it, then slices', () => {
    expect(sw).toContain('fetch(e.request.url)'); // no Range header
    expect(sw).toContain('cache.put(e.request, full.clone())');
    expect(sw).toContain('return sliceRange(full, e.request)');
    expect(sw).not.toMatch(/status === 206[\s\S]{0,200}\.put\(/);
  });
});
