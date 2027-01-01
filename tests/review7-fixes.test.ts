import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AudioPlayer, type AudioDeps } from '../src/engine/audio';
import { SettingsController } from '../src/app/settings-controller';
import { DEFAULT_SETTINGS, type Settings } from '../src/data/types';
import { withRatingLock, rateAndLog, newCard } from '../src/engine/fsrs';
import { recordQuizAnswer, rateCardWithMistakes } from '../src/engine/mistakes';
import {
  getAllMistakes, getAllReviewLog, getCardsForWord, putCard,
} from '../src/data/repositories';

const flush = () => new Promise((r) => setTimeout(r, 0));
const DAY1 = new Date('2027-01-01T09:00:00.000Z');

describe('review7 #1 per-word queue: different operations never coalesce', () => {
  it('two different operations both run, each with its own result', async () => {
    const order: string[] = [];
    let release!: () => void;
    const first = withRatingLock('w-queue-test', async () => {
      order.push('first-start');
      await new Promise<void>((r) => { release = r; });
      order.push('first-end');
      return 'first-result';
    });
    const second = withRatingLock('w-queue-test', async () => {
      order.push('second');
      return 'second-result';
    });
    await flush();
    expect(order).toEqual(['first-start']); // second queued, not dropped
    release();
    // The old lock resolved `second` with the first promise and its
    // callback never ran.
    await expect(first).resolves.toBe('first-result');
    await expect(second).resolves.toBe('second-result');
    expect(order).toEqual(['first-start', 'first-end', 'second']);
  });

  it('a failed operation does not poison the queue', async () => {
    await expect(withRatingLock('w-queue-fail', async () => {
      throw new Error('boom');
    })).rejects.toThrow('boom');
    await expect(withRatingLock('w-queue-fail', async () => 'ok'))
      .resolves.toBe('ok');
  });

  it('only an identical dedupeKey joins the in-flight operation', async () => {
    let runs = 0;
    let release!: () => void;
    const run = async () => {
      runs++;
      await new Promise<void>((r) => { release = r; });
      return runs;
    };
    const a = withRatingLock('w-dedupe', run, 'attempt-1');
    const b = withRatingLock('w-dedupe', run, 'attempt-1'); // same attempt
    const c = withRatingLock('w-dedupe', async () => 99, 'attempt-2');
    await flush();
    release();
    await expect(a).resolves.toBe(1);
    await expect(b).resolves.toBe(1); // joined, not re-run
    await expect(c).resolves.toBe(99); // different attempt ran
    expect(runs).toBe(1);
  });

  it('quiz and review rating of the same card overlapping both land', async () => {
    await putCard(newCard('w-xuexi', 'listening', 'lesson', 'hsk1-01', DAY1));
    // Review repro: the second call used to receive the first
    // call's promise (review got the quiz's undefined).
    const [quiz, updated] = await Promise.all([
      recordQuizAnswer('w-xuexi', false,
        { kind: 'choose-meaning', lessonId: 'hsk1-01', now: DAY1, attemptId: 'q-xuexi-1' }),
      rateCardWithMistakes('w-xuexi:listening', 3, DAY1),
    ]);
    expect(quiz).toBeUndefined();
    expect(updated).toBeDefined();
    expect(updated.cardId).toBe('w-xuexi:listening');
    expect(updated.reps).toBe(2); // quiz Again + review Good, both applied
    const log = (await getAllReviewLog())
      .filter((r: any) => r.cardId === 'w-xuexi:listening');
    expect(log.map((r: any) => r.source).sort()).toEqual(['quiz', 'review']);
    const mistakes = (await getAllMistakes())
      .filter((m: any) => m.dictId === 'w-xuexi');
    expect(mistakes[0].count).toBe(1);
    expect(mistakes[0].correctStreak).toBe(1); // review Good advanced it
  });

  it('two different quiz attempts overlapping both count', async () => {
    await Promise.all([
      recordQuizAnswer('w-tongxue', false,
        { kind: 'choose-meaning', now: DAY1, attemptId: 'q-tongxue-1' }),
      recordQuizAnswer('w-tongxue', false,
        { kind: 'choose-meaning', now: DAY1, attemptId: 'q-tongxue-2' }),
    ]);
    const mistakes = (await getAllMistakes())
      .filter((m: any) => m.dictId === 'w-tongxue');
    expect(mistakes[0].count).toBe(2);
    const card = (await getCardsForWord('w-tongxue'))
      .find((c) => c.skill === 'listening')!;
    expect(card.reps).toBe(2);
  });

  it('identical rating double-submit still records exactly once', async () => {
    await putCard(newCard('w-chongfu', 'meaning', 'lesson', 'hsk1-01', DAY1));
    const [a, b] = await Promise.all([
      rateCardWithMistakes('w-chongfu:meaning', 3, DAY1),
      rateCardWithMistakes('w-chongfu:meaning', 3, DAY1),
    ]);
    expect(a).toBe(b);
    const log = (await getAllReviewLog())
      .filter((r: any) => r.cardId === 'w-chongfu:meaning');
    expect(log).toHaveLength(1);
    // A later, legitimately separate rating (different time) queues
    // and records normally.
    await rateAndLog('w-chongfu:meaning', 3,
      { now: new Date('2027-01-02T09:00:00.000Z') });
    const log2 = (await getAllReviewLog())
      .filter((r: any) => r.cardId === 'w-chongfu:meaning');
    expect(log2).toHaveLength(2);
  });
});

describe('review7 #2 settings import/reload race', () => {
  it('edit during post-import reload is refused; UI ends equal to storage', async () => {
    let stored: Settings = { ...DEFAULT_SETTINGS, wordVoice: 'male', dailyNewWords: 6 };
    let releaseLoad!: (s: Settings) => void;
    let firstLoad = true;
    const ctl = new SettingsController(
      () => {
        if (firstLoad) { firstLoad = false; return Promise.resolve(stored); }
        return new Promise<Settings>((r) => { releaseLoad = r; });
      },
      async (s) => { stored = s; },
    );
    await ctl.load();
    expect(ctl.state.loaded).toBe(true);

    // Import replaces storage, then reload starts (App onImported).
    const imported: Settings = { ...DEFAULT_SETTINGS, wordVoice: 'female', dailyNewWords: 9 };
    stored = imported;
    const reloading = ctl.load();
    // Review repro: editing here used to build from pre-import
    // male/6 and overwrite the imported female/9.
    expect(ctl.state.loaded).toBe(false);
    expect(ctl.update({ wordVoice: 'male' })).toBe(false);
    expect(ctl.update({ dailyNewWords: 6 })).toBe(false);
    await flush(); // let the queued load reach loadFn
    releaseLoad(stored);
    await reloading;
    await flush();
    expect(ctl.state.settings).toEqual(imported);
    expect(stored).toEqual(imported);
    // Editing works again after the reload.
    expect(ctl.update({ dailyNewWords: 7 })).toBe(true);
    await flush();
    expect(stored.dailyNewWords).toBe(7);
    expect(stored.wordVoice).toBe('female');
  });

  it('suspendForReplace drains queued saves before the replace', async () => {
    let stored: Settings = { ...DEFAULT_SETTINGS, wordVoice: 'female' };
    let releaseSave!: () => void;
    const ctl = new SettingsController(
      async () => stored,
      async (s) => {
        await new Promise<void>((r) => { releaseSave = r; });
        stored = s;
      },
    );
    await ctl.load();
    ctl.update({ wordVoice: 'male' }); // save in flight
    let suspended = false;
    const suspending = ctl.suspendForReplace()
      .then(() => { suspended = true; });
    await flush();
    expect(suspended).toBe(false); // waits for the in-flight save
    expect(ctl.update({ dailyNewWords: 3 })).toBe(false); // refused
    releaseSave();
    await suspending;
    expect(stored.wordVoice).toBe('male'); // drained, not lost
    // Import replaces storage; reload re-syncs and re-enables.
    stored = { ...DEFAULT_SETTINGS, wordVoice: 'female', dailyNewWords: 9 };
    expect(ctl.update({ dailyNewWords: 3 })).toBe(false); // still suspended
    await ctl.loadAfterReplace();
    expect(ctl.state.settings.dailyNewWords).toBe(9);
    expect(ctl.update({ dailyNewWords: 3 })).toBe(true);
  });

  it('failed reload keeps editing refused until a retry succeeds', async () => {
    let stored: Settings = { ...DEFAULT_SETTINGS, wordVoice: 'male' };
    let fail = false;
    const ctl = new SettingsController(
      async () => { if (fail) throw new Error('io'); return stored; },
      async (s) => { stored = s; },
    );
    await ctl.load();
    fail = true;
    expect(await ctl.load()).toBe(false);
    expect(ctl.state.loaded).toBe(false);
    expect(ctl.update({ wordVoice: 'female' })).toBe(false);
    fail = false;
    expect(await ctl.load()).toBe(true);
    expect(ctl.state.settings.wordVoice).toBe('male');
    expect(ctl.update({ wordVoice: 'female' })).toBe(true);
  });

  it('DataCard suspends before applyBackup and reloads on failure', () => {
    const card = readFileSync('src/app/DataCard.tsx', 'utf8');
    const start = card.indexOf('await onImportStart?.()');
    const apply = card.indexOf('await applyBackup(chosen.backup)');
    expect(start).toBeGreaterThan(-1);
    expect(start).toBeLessThan(apply);
    expect(card).toContain('onImportFailed?.()');
    const app = readFileSync('src/app/App.tsx', 'utf8');
    expect(app).toContain('suspendForReplace()');
  });
});

function deps(bridge: any, synth?: any): AudioDeps {
  return {
    loadManifest: async () => ({ 'aud-x': { file: 'audio/aud-x.mp3' } }),
    createAudio: () => ({
      src: '', playbackRate: 1, preservesPitch: false,
      play: async () => {}, pause: () => {}, onended: null, onerror: null,
    }),
    synth: synth ?? { cancel() {}, speak() {}, getVoices: () => [] },
    utterance: (t: string) => ({ text: t }),
    bridge,
    baseUrl: '/',
  };
}

describe('review7 #3 retune restart keeps ownership generation', () => {
  it('TTS speed change: same generation, owner stop still stops', async () => {
    const utterances: any[] = [];
    const synth = {
      cancel() {},
      speak(u: any) { utterances.push(u); },
      getVoices: () => [],
    };
    const p = new AudioPlayer(deps(null, synth));
    const { generation } = p.start({ zh: '你好', rate: 1 });
    await flush();
    expect(p.state.mode).toBe('temporary');
    await p.setRate(0.75, generation);
    // Old code restarted via play(): generation 2, owner held 1,
    // stopGeneration(1) returned false and speech kept going.
    expect(p.state.generation).toBe(generation);
    expect(p.state.rate).toBe(0.75);
    expect(utterances).toHaveLength(2);
    expect(utterances[1].rate).toBeCloseTo(0.85 * 0.75);
    // The cancelled utterance's late onend must not finish the new one.
    utterances[0].onend?.();
    expect(p.state.status).toBe('playing');
    expect(p.stopGeneration(generation)).toBe(true);
    expect(p.state.status).toBe('idle');
  });

  it('legacy native bridge (no setClipRate): restart keeps generation, stale done ignored', async () => {
    const calls: any[] = [];
    const p = new AudioPlayer(deps({
      playClip: (path: string, rate: number, id: string) => calls.push([path, rate, id]),
      stopAudio: () => {},
      // no setClipRate: legacy shell
    }));
    const { generation, result } = p.start({ audioId: 'aud-x', zh: '你好', rate: 1 });
    await result;
    await p.setRate(0.75, generation);
    expect(p.state.generation).toBe(generation);
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toBe(0.75);
    expect(calls[1][2]).not.toBe(calls[0][2]); // fresh wire id
    // Stopped clip's __clipDone (old wire id) must not finish restart.
    (globalThis as any).__clipDone(false, calls[0][2]);
    expect(p.state.status).toBe('playing');
    expect(p.stopGeneration(generation)).toBe(true);
    expect(p.state.status).toBe('idle');
  });
});

describe('review7 #4/P2 roleplay auto-play ownership', () => {
  it('auto-play starts before notifying and generation reaches the control', () => {
    const rp = readFileSync('src/engine/SpeakingRoleplay.tsx', 'utf8');
    // P2: no optional-callback argument evaluation skipping playback.
    expect(rp).not.toContain('onPlay?.(player.start');
    expect(rp).toContain('setAutoGen(generation)');
    expect(rp).toContain('adoptGeneration={autoGen}');
    const pc = readFileSync('src/engine/PlayControls.tsx', 'utf8');
    expect(pc).toContain('adoptGeneration');
    expect(pc).toContain('setOwnGen(adoptGeneration)');
  });

  it('no other optional callback wraps a side-effecting call', () => {
    // Audit of every `?.(` in src: arguments must be pure values.
    const files = [
      'src/engine/SpeakingRoleplay.tsx', 'src/engine/PlayControls.tsx',
      'src/engine/RecordCompare.tsx', 'src/app/DataCard.tsx',
      'src/app/App.tsx', 'src/engine/audio.ts', 'src/engine/recorder.ts',
    ];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/\?\.\([^)]*\b(player\.start|player\.play|applyBackup|saveSettings)\(/);
    }
  });
});
