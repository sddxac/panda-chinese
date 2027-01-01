import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AudioPlayer, type AudioDeps } from '../src/engine/audio';
import { SettingsController } from '../src/app/settings-controller';
import { DEFAULT_SETTINGS, type Settings } from '../src/data/types';
import {
  MAX_BACKUP_ROWS, assertBackupExportable, parseBackup, type Backup,
} from '../src/data/backup';
import { recordQuizAnswer } from '../src/engine/mistakes';
import { getAllMistakes, getAllReviewLog, getCardsForWord } from '../src/data/repositories';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('review6 #1 settings load/save state machine', () => {
  it('failed load refuses edits (defaults never overwrite stored prefs), retry recovers', async () => {
    let stored: Settings = { ...DEFAULT_SETTINGS, wordVoice: 'male' };
    let failLoad = true;
    const saves: Settings[] = [];
    const ctl = new SettingsController(
      async () => { if (failLoad) throw new Error('quota'); return stored; },
      async (s) => { saves.push(s); stored = s; },
    );
    expect(await ctl.load()).toBe(false);
    expect(ctl.state.loaded).toBe(false);
    expect(ctl.state.loadError).not.toBe('');
    expect(ctl.update({ dailyNewWords: 9 })).toBe(false);
    await flush();
    expect(saves).toHaveLength(0); // nothing persisted over male
    expect(stored.wordVoice).toBe('male');

    failLoad = false;
    expect(await ctl.load()).toBe(true);
    expect(ctl.state.settings.wordVoice).toBe('male');
    expect(ctl.update({ dailyNewWords: 9 })).toBe(true);
    await flush();
    expect(stored.dailyNewWords).toBe(9);
    expect(stored.wordVoice).toBe('male'); // loaded prefs preserved
  });

  it('two rapid edits whose saves both fail roll back to last committed', async () => {
    const stored: Settings = { ...DEFAULT_SETTINGS, wordVoice: 'female' };
    const ctl = new SettingsController(
      async () => stored,
      async () => { throw new Error('quota'); },
    );
    await ctl.load();
    ctl.update({ wordVoice: 'male' });
    ctl.update({ dailyNewWords: 12 });
    await flush(); await flush();
    // Review repro: UI must not show male while storage says female.
    expect(ctl.state.settings.wordVoice).toBe('female');
    expect(ctl.state.settings.dailyNewWords).toBe(DEFAULT_SETTINGS.dailyNewWords);
    expect(ctl.state.saveError).not.toBe('');
  });

  it('first save fails but second succeeds: final UI equals persisted snapshot', async () => {
    let stored: Settings = { ...DEFAULT_SETTINGS };
    let calls = 0;
    const ctl = new SettingsController(
      async () => stored,
      async (s) => { calls++; if (calls === 1) throw new Error('quota'); stored = s; },
    );
    await ctl.load();
    ctl.update({ wordVoice: 'male' });
    ctl.update({ dailyNewWords: 12 });
    await flush(); await flush();
    expect(stored.wordVoice).toBe('male'); // included in 2nd snapshot
    expect(ctl.state.settings).toEqual(stored);
    expect(ctl.state.saveError).toBe('');
  });

  it('saves are serialised in edit order', async () => {
    const order: number[] = [];
    let releaseFirst!: () => void;
    const ctl = new SettingsController(
      async () => ({ ...DEFAULT_SETTINGS }),
      async (s) => {
        if (s.dailyNewWords === 7) {
          await new Promise<void>((r) => { releaseFirst = r; });
        }
        order.push(s.dailyNewWords);
      },
    );
    await ctl.load();
    ctl.update({ dailyNewWords: 7 });
    ctl.update({ dailyNewWords: 8 });
    await flush();
    expect(order).toEqual([]); // second save waits for the first
    releaseFirst();
    await flush(); await flush();
    expect(order).toEqual([7, 8]);
  });
});

describe('review6 #2 quiz answer idempotency (atomic record)', () => {
  it('retrying the same attemptId does not double-count mistake, rating or log', async () => {
    const attemptId = 'quiz-test-attempt-1';
    await recordQuizAnswer('w-gaoxing', false,
      { kind: 'choose-meaning', lessonId: 'hsk1-01', attemptId });
    await recordQuizAnswer('w-gaoxing', false,
      { kind: 'choose-meaning', lessonId: 'hsk1-01', attemptId }); // retry
    const rows = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-gaoxing');
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(1);
    const card = (await getCardsForWord('w-gaoxing')).find((c) => c.skill === 'listening')!;
    expect(card.reps).toBe(1);
    const log = (await getAllReviewLog())
      .filter((r: any) => r.cardId === 'w-gaoxing:listening' && r.source === 'quiz');
    expect(log).toHaveLength(1);

    // Correct-answer retry likewise advances the streak only once.
    await recordQuizAnswer('w-gaoxing', true,
      { kind: 'choose-meaning', attemptId: 'quiz-test-attempt-2' });
    await recordQuizAnswer('w-gaoxing', true,
      { kind: 'choose-meaning', attemptId: 'quiz-test-attempt-2' });
    const after = (await getAllMistakes()).filter((m: any) => m.dictId === 'w-gaoxing');
    expect(after[0].correctStreak).toBe(1);
    expect(after[0].resolved).toBe(false);
  });
});

describe('review6 #3 backup row cap symmetry', () => {
  const empty = (): Backup => ({
    backupVersion: 1, exportedAt: new Date().toISOString(),
    cards: [], reviewLog: [], progress: [], mistakes: [], settings: [], meta: [],
  });
  const logRow = () => ({
    cardId: 'w-nihao:meaning', dictId: 'w-nihao', skill: 'meaning',
    rating: 3, stateBefore: 2,
    reviewedAt: '2027-01-01T00:00:00.000Z', dueAfter: '2027-01-02T00:00:00.000Z',
    source: 'review',
  });

  it('export is refused above the row cap import enforces', () => {
    const b = empty();
    b.reviewLog = Array.from({ length: MAX_BACKUP_ROWS + 1 }, logRow);
    expect(() => assertBackupExportable(b)).toThrow(/reviewLog/);
    // Exactly at the cap is exportable.
    b.reviewLog = Array.from({ length: MAX_BACKUP_ROWS }, logRow);
    expect(() => assertBackupExportable(b)).not.toThrow();
  });

  it('a large legal backup exports and re-parses (round trip)', () => {
    const b = empty();
    b.reviewLog = Array.from({ length: 5_000 }, logRow);
    const json = JSON.stringify(b);
    expect(() => assertBackupExportable(b, json)).not.toThrow();
    const parsed = parseBackup(json);
    expect(parsed.reviewLog).toHaveLength(5_000);
  });

  it('import still refuses above the row cap', () => {
    const b = empty();
    b.reviewLog = Array.from({ length: MAX_BACKUP_ROWS + 1 }, logRow);
    expect(() => parseBackup(JSON.stringify(b))).toThrow(/implausibly large/);
  });
});

function nativeDeps(bridge: any, manifest?: () => Promise<any>): AudioDeps {
  return {
    loadManifest: manifest ?? (async () => ({ 'aud-x': { file: 'audio/aud-x.mp3' } })),
    createAudio: () => ({
      src: '', playbackRate: 1, preservesPitch: false,
      play: async () => {}, pause: () => {}, onended: null, onerror: null,
    }),
    synth: { cancel() {}, speak() {}, getVoices: () => [] },
    utterance: (t: string) => ({ text: t }),
    bridge,
    baseUrl: '/',
  };
}

describe('review6 #4 rate change during prepare', () => {
  it('toggling 0.75x during the manifest wait dispatches native at 0.75', async () => {
    const calls: any[] = [];
    let releaseManifest!: (v: any) => void;
    const p = new AudioPlayer(nativeDeps(
      {
        playClip: (path: string, rate: number, id: string) => calls.push([path, rate, id]),
        setClipRate: () => {}, stopAudio: () => {},
      },
      () => new Promise((r) => { releaseManifest = r; }),
    ));
    const { generation, result } = p.start({ audioId: 'aud-x', zh: '你好', rate: 1 });
    await p.setRate(0.75, generation); // during prepare
    releaseManifest({ 'aud-x': { file: 'audio/aud-x.mp3' } });
    const r = await result;
    expect(r.mode).toBe('native');
    expect(calls).toEqual([['audio/aud-x.mp3', 0.75, `clip-${generation}`]]);
    expect(p.state.rate).toBe(0.75);
  });

  it('native retune failure rolls UI rate back to the applied rate', async () => {
    const p = new AudioPlayer(nativeDeps({
      playClip: () => {}, setClipRate: () => {}, stopAudio: () => {},
    }));
    const r = await p.play({ audioId: 'aud-x', zh: '你好', rate: 1 });
    await p.setRate(0.75, r.generation);
    expect(p.state.rate).toBe(0.75); // optimistic
    (globalThis as any).__clipRateResult(false, `clip-${r.generation}`, 1);
    expect(p.state.rate).toBe(1); // rolled back to actual
    // Stale-generation result must not touch the current clip.
    await p.setRate(0.75, r.generation);
    (globalThis as any).__clipRateResult(false, 'clip-9999', 1);
    expect(p.state.rate).toBe(0.75);
  });

  it('Java stores pending rate by requestId and reports outcomes', () => {
    const java = readFileSync(
      'android/app/src/main/java/com/pandachinese/app/MainActivity.java', 'utf8');
    expect(java).toContain('pendingClipRate');
    expect(java).toContain('__clipRateResult');
    expect(java).toContain('reportClipRate(false, requestId, currentClipRate)');
  });
});

describe('review6 #5 generation ownership', () => {
  it('old owner cannot stop a newer playback of the same audioId', async () => {
    const p = new AudioPlayer(nativeDeps({ playClip: () => {}, stopAudio: () => {} }));
    const first = p.start({ audioId: 'aud-x', zh: '你好' });
    await first.result;
    const second = p.start({ audioId: 'aud-x', zh: '你好' }); // same clip, new owner
    await second.result;
    expect(p.stopGeneration(first.generation)).toBe(false);
    expect(p.state.status).toBe('playing'); // newer playback untouched
    expect(p.stopGeneration(second.generation)).toBe(true);
    expect(p.state.status).toBe('idle');
  });

  it('stale owner cannot retune a newer playback', async () => {
    const rates: any[] = [];
    const p = new AudioPlayer(nativeDeps({
      playClip: () => {},
      setClipRate: (rate: number, id: string) => rates.push([rate, id]),
      stopAudio: () => {},
    }));
    const first = p.start({ audioId: 'aud-x', zh: '你好', rate: 1 });
    await first.result;
    const second = p.start({ audioId: 'aud-x', zh: '你好', rate: 1 });
    await second.result;
    await p.setRate(0.75, first.generation);
    expect(rates).toEqual([]);
    expect(p.state.rate).toBe(1);
    await p.setRate(0.75, second.generation);
    expect(rates).toEqual([[0.75, `clip-${second.generation}`]]);
  });

  it('stopping a still-preparing generation prevents dispatch', async () => {
    const calls: any[] = [];
    let releaseManifest!: (v: any) => void;
    const p = new AudioPlayer(nativeDeps(
      { playClip: (...a: any[]) => calls.push(a), stopAudio: () => {} },
      () => new Promise((r) => { releaseManifest = r; }),
    ));
    const { generation, result } = p.start({ audioId: 'aud-x', zh: '你好' });
    expect(p.stopGeneration(generation)).toBe(true);
    releaseManifest({ 'aud-x': { file: 'audio/aud-x.mp3' } });
    expect((await result).mode).toBe('unavailable');
    expect(calls).toEqual([]);
  });
});
