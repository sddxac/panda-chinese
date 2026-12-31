import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { applyBackup, migrateBackup, validateBackup, type Backup } from '../src/data/backup';
import { getAllCards, getAllReviewLog, getSettings, putCard } from '../src/data/repositories';
import { DEFAULT_SETTINGS, type FsrsCard } from '../src/data/types';
import { burySiblings } from '../src/engine/fsrs-queue';
import { applyRating, newCard, queueFromCards, rateAndLog } from '../src/engine/fsrs';
import { rateCardWithMistakes } from '../src/engine/mistakes';
import { Recorder, recorderTransition } from '../src/engine/recorder';
import { AudioPlayer, type AudioDeps } from '../src/engine/audio';
import { hapticTap } from '../src/platform/haptics';
// @ts-ignore -- plain .mjs build helper
import { collectPrecache, precacheVersion, renderServiceWorker, audioFingerprint } from '../tools/precache.mjs';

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
    }],
    mistakes: [],
    settings: [{ key: 'app', value: { ...DEFAULT_SETTINGS, dailyNewWords: 5 } }],
    meta: [],
  };
}
const clone = (b: Backup) => JSON.parse(JSON.stringify(b));

describe('C1 backup validation hardening', () => {
  it('rejects bad dates, missing fields, duplicate keys, out-of-range, bad settings', () => {
    const bad = (mutate: (b: any) => void, pattern: RegExp) => {
      const b = clone(sampleBackup()); mutate(b);
      expect(() => validateBackup(b)).toThrow(pattern);
    };
    bad((b) => { b.cards[0].due = 'not-a-date'; }, /invalid "due" date/);
    bad((b) => { b.progress[0].updatedAt = 'not-a-date'; }, /invalid "updatedAt" date/);
    bad((b) => { delete b.progress[0].completedBlockIds; }, /completedBlockIds/);
    bad((b) => { b.cards.push({ ...b.cards[0] }); }, /duplicate card/);
    bad((b) => { b.progress.push({ ...b.progress[0] }); }, /duplicate progress/);
    bad((b) => { b.settings.push({ key: 'app', value: {} }); }, /duplicate settings/);
    bad((b) => { b.cards[0].difficulty = 99; }, /invalid "difficulty"/);
    bad((b) => { b.cards[0].reps = -1; }, /invalid "reps"/);
    bad((b) => { b.settings[0].value.dailyNewWords = 0; }, /dailyNewWords/);
    bad((b) => { b.settings[0].value.pinyinMode = 'sometimes'; }, /pinyinMode/);
    bad((b) => { b.settings[0].value = 'not-an-object'; }, /settings must be an object/);
    bad((b) => { b.reviewLog.push({
      cardId: 'w-nihao:meaning', dictId: 'w-nihao', skill: 'meaning', rating: 9, stateBefore: 0,
      reviewedAt: '2026-12-29T09:00:00.000Z', dueAfter: '2026-12-30T09:00:00.000Z',
    }); }, /invalid rating/);
  });

  it('applyBackup validates before clearing: existing data survives a bad file', async () => {
    await applyBackup(sampleBackup());
    expect(await getAllCards()).toHaveLength(1);
    const badDate = clone(sampleBackup());
    badDate.cards[0].due = 'not-a-date';
    badDate.settings[0].value.dailyNewWords = 7;
    await expect(applyBackup(badDate)).rejects.toThrow(/invalid "due" date/);
    // Nothing was cleared or overwritten.
    const cards = await getAllCards();
    expect(cards).toHaveLength(1);
    expect(cards[0].cardId).toBe('w-nihao:meaning');
    expect((await getSettings()).dailyNewWords).toBe(5);
  });

  it('legacy backups are explicitly migrated, then fully validated', () => {
    const legacy: any = clone(sampleBackup());
    delete legacy.backupVersion;
    legacy.settings = { dailyNewWords: 4, writingReinforcement: false, pinyinMode: 'always', speechRate: 1, theme: 'system' };
    delete legacy.progress[0].completedBlockIds;
    delete legacy.cards[0].elapsedDays;
    const migrated = migrateBackup(legacy);
    expect(migrated.backupVersion).toBe(1);
    const valid = validateBackup(legacy);
    expect(valid.progress[0].completedBlockIds).toEqual([]);
    expect(valid.settings[0]).toMatchObject({ key: 'app' });
    // Migration does not smuggle bad values past validation.
    const badLegacy: any = clone(legacy);
    badLegacy.cards[0].due = 'not-a-date';
    expect(() => validateBackup(badLegacy)).toThrow(/invalid "due" date/);
    expect(() => validateBackup({ backupVersion: 2 })).toThrow(/Unsupported backup version/);
  });
});

describe('M1 daily new-word quota counts first study, not card creation', () => {
  const words = Array.from({ length: 10 }, (_, i) => `w-${i}`);
  const freshCards = (created: Date) => words.flatMap((w) =>
    (['meaning', 'listening', 'pinyin-tone'] as const)
      .map((s) => newCard(w, s, 'lesson', 'hsk1-01', created)));

  it('backlog created yesterday, first studied today: cap applies today', () => {
    let cards = freshCards(DAY1); // created day 1, never studied
    const day2Queue = queueFromCards(cards, DAY2, 6);
    expect(day2Queue.newAllowance).toBe(6); // full allowance on day 2
    expect(new Set(day2Queue.queue.map((c) => c.dictId)).size).toBe(6);
    // Study only the meaning card of each of the 6 words today.
    const studied = new Set(day2Queue.queue
      .filter((c) => c.skill === 'meaning').map((c) => c.cardId));
    cards = cards.map((c) => (studied.has(c.cardId) ? applyRating(c, 3, DAY2) : c));
    const later = queueFromCards(cards, new Date('2026-12-30T20:00:00Z'), 6);
    expect(later.newAllowance).toBe(0); // 6 words started today
    // Remaining skill cards of those 6 words still ride along free,
    // but no 7th new word enters.
    const freshInQueue = later.queue.filter((c) => c.state === 0);
    expect(new Set(freshInQueue.map((c) => c.dictId)).size).toBe(6);
    expect(freshInQueue).toHaveLength(12);
  });

  it('legacy cards without firstReviewedAt derive it from the review log', () => {
    const cards = freshCards(DAY1).map((c) => {
      const { firstReviewedAt, ...rest } = c as any;
      return rest as FsrsCard;
    });
    const log = words.slice(0, 6).map((w) => ({
      cardId: `${w}:meaning`, dictId: w, skill: 'meaning' as const, rating: 3,
      stateBefore: 0, reviewedAt: DAY2.toISOString(),
      dueAfter: '2026-12-31T09:00:00.000Z', source: 'review' as const,
    }));
    expect(queueFromCards(cards, DAY2, 6, log).newAllowance).toBe(0);
  });
});

describe('M2 sibling burying by remaining count', () => {
  it('A/B/C with 3 cards each come out A B C A B C A B C', () => {
    const mk = (dictId: string, skill: string, due: string) =>
      ({ cardId: `${dictId}:${skill}`, dictId, skill, due });
    const input = ['w-a', 'w-b', 'w-c'].flatMap((w, wi) =>
      ['meaning', 'listening', 'pinyin-tone'].map((s, si) =>
        mk(w, s, `2026-12-29T0${wi}:${si}0:00.000Z`)));
    expect(burySiblings(input).map((c) => c.dictId)).toEqual(
      ['w-a', 'w-b', 'w-c', 'w-a', 'w-b', 'w-c', 'w-a', 'w-b', 'w-c']);
  });
});

describe('M3 atomic rating + double-tap lock', () => {
  it('concurrent double rating records exactly one log entry', async () => {
    await putCard(newCard('w-wo', 'meaning', 'lesson', 'hsk1-01', DAY1));
    const [a, b] = await Promise.all([
      rateCardWithMistakes('w-wo:meaning', 3, DAY1),
      rateCardWithMistakes('w-wo:meaning', 3, DAY1),
    ]);
    expect(a).toBe(b); // joined the in-flight call
    const log = (await getAllReviewLog()).filter((r: any) => r.cardId === 'w-wo:meaning');
    expect(log).toHaveLength(1);
    const card = (await getAllCards()).find((c) => c.cardId === 'w-wo:meaning')!;
    expect(card.reps).toBe(1);
    expect(card.firstReviewedAt).toBe(DAY1.toISOString());
    // Lock released afterwards: a later rating works normally.
    await rateAndLog('w-wo:meaning', 3, { now: DAY2 });
    const log2 = (await getAllReviewLog()).filter((r: any) => r.cardId === 'w-wo:meaning');
    expect(log2).toHaveLength(2);
  });
});

describe('M4/M5/M6 recorder lifecycle, isolation, permission states', () => {
  function fakeBridge() {
    const calls: any[] = [];
    const bridge = {
      startRecord: (requestId: string, recordingId?: string) =>
        calls.push(['start', requestId, recordingId]),
      stopRecord: (requestId: string) => {
        calls.push(['stop', requestId]);
        (globalThis as any).__recDone?.(true, requestId, 1200);
      },
      cancelRecord: () => calls.push(['cancel']),
      playRecording: (rate: number, requestId: string, recordingId?: string) =>
        calls.push(['play', rate, requestId, recordingId]),
    };
    (globalThis as any).AndroidBridge = bridge;
    return calls;
  }

  it('native start is explicit; permanent denial is its own state', async () => {
    const calls = fakeBridge();
    const rec = new Recorder('hsk1-01:s1');
    const states: string[] = [];
    rec.subscribe((s) => states.push(s));
    expect(await rec.start()).toBe('starting'); // not yet recording
    const requestId = calls[0][1];
    expect(calls[0][2]).toBe('hsk1-01:s1'); // M5 isolation id passed
    (globalThis as any).__recStarted(requestId);
    expect(rec.state).toBe('recording');
    const done = await rec.stop();
    expect(done?.durationMs).toBe(1200);
    expect(rec.state).toBe('ready');
    expect(rec.playMine()).toBe(true);
    expect(calls.at(-1)).toMatchObject(['play', 1, expect.any(String), 'hsk1-01:s1']);
    // Switching sentence invalidates the old recording (M5).
    rec.setRecordingId('hsk1-01:s2');
    expect(rec.playMine()).toBe(false);
    expect(rec.state).toBe('idle');
    // Permanent denial (M6).
    await rec.start();
    const req2 = calls.filter((c) => c[0] === 'start').at(-1)[1];
    (globalThis as any).__recError(req2, 'permission-denied-permanent');
    expect(rec.state).toBe('denied-permanent');
    expect(states).toContain('starting');
    delete (globalThis as any).AndroidBridge;
  });

  it('dispose cancels active recording and resets (M4)', async () => {
    const calls = fakeBridge();
    const rec = new Recorder('hsk1-01:s1');
    await rec.start();
    (globalThis as any).__recStarted(calls[0][1]);
    expect(rec.state).toBe('recording');
    rec.dispose();
    expect(calls.map((c) => c[0])).toContain('cancel');
    expect(rec.state).toBe('idle');
    expect(rec.recording).toBeNull();
    // Native lifecycle stop also resets the frontend (M4).
    const rec2 = new Recorder('hsk1-01:s1');
    await rec2.start();
    (globalThis as any).__recStarted(calls.filter((c) => c[0] === 'start').at(-1)[1]);
    (globalThis as any).__recStopped('paused');
    expect(rec2.state).toBe('idle');
    delete (globalThis as any).AndroidBridge;
  });

  it('transition helper covers starting/permanent states', () => {
    expect(recorderTransition('idle', 'start')).toBe('starting');
    expect(recorderTransition('starting', 'started')).toBe('recording');
    expect(recorderTransition('starting', 'denied-permanent')).toBe('denied-permanent');
    expect(recorderTransition('recording', 'reset')).toBe('idle');
  });
});

describe('audio play() cancellation does not trigger TTS fallback', () => {
  function depsWith(playImpl: () => Promise<void>, synth: any): AudioDeps {
    return {
      loadManifest: async () => ({ 'aud-1': { file: 'audio/aud-1.mp3' } }),
      createAudio: () => ({
        src: '', playbackRate: 1, preservesPitch: false,
        play: playImpl, pause: () => {}, onended: null, onerror: null,
      }),
      synth,
      utterance: (t: string) => ({ text: t }),
      bridge: undefined,
      baseUrl: './',
    };
  }
  it('superseded play() rejection stays silent', async () => {
    const synth = { cancel: vi.fn(), speak: vi.fn(), getVoices: () => [] };
    let rejectPlay: (e: Error) => void = () => {};
    const player = new AudioPlayer(depsWith(
      () => new Promise<void>((_res, rej) => { rejectPlay = rej; }), synth));
    const pending = player.play({ audioId: 'aud-1', zh: '你好' });
    await vi.waitFor(() => expect(player.state.mode).toBe('file'));
    player.stop(); // supersede before play() settles
    rejectPlay(new Error('AbortError'));
    await pending;
    expect(synth.speak).not.toHaveBeenCalled();
  });
  it('genuine play() failure still falls back to device voice', async () => {
    const synth = { cancel: vi.fn(), speak: vi.fn(), getVoices: () => [] };
    const player = new AudioPlayer(depsWith(
      () => Promise.reject(new Error('decode')), synth));
    const result = await player.play({ audioId: 'aud-1', zh: '你好' });
    expect(result.mode).toBe('temporary');
    expect(synth.speak).toHaveBeenCalledTimes(1);
  });
});

describe('M7/M8 PWA precache generation', () => {
  it('precache includes shell + hashed JS/CSS, excludes audio/lessons', () => {
    const precache = collectPrecache([
      'index.html', 'assets/index-AbC123.js', 'assets/index-XyZ.css',
      'assets/hsk1-01-Qw.js', 'audio/aud-1.mp3', 'sw.js', 'privacy.html',
    ]);
    expect(precache).toContain('./index.html');
    expect(precache).toContain('./assets/index-AbC123.js');
    expect(precache).toContain('./assets/index-XyZ.css');
    // Audio manifest is precached (offline clip lookup); mp3s are not.
    expect(precache).toContain('./audio/manifest.json');
    expect(precache.some((u: string) => u.endsWith('.mp3'))).toBe(false);
    expect(precacheVersion(precache, {})).not.toBe(
      precacheVersion([...precache, './assets/new.js'], {}));
  });
  it('audio-only correction busts the cache version (stale clip regression)', () => {
    const precache = collectPrecache(['index.html', 'assets/index-AbC123.js']);
    const before = audioFingerprint([['audio/aud-ma3.mp3', Buffer.from('old-bytes')]]);
    const after = audioFingerprint([['audio/aud-ma3.mp3', Buffer.from('new-bytes')]]);
    // Same filename, same size, different bytes: version must change
    // or cache-first fetch keeps serving the old recording.
    expect(before).not.toBe(after);
    expect(precacheVersion(precache, {}, before)).not.toBe(
      precacheVersion(precache, {}, after));
    expect(audioFingerprint([['audio/aud-ma3.mp3', Buffer.from('old-bytes')]])).toBe(before);
  });
  it('native clip cache is content-addressed, shell is no-store', () => {
    const java = readFileSync(
      'android/app/src/main/java/com/pandachinese/app/MainActivity.java', 'utf8');
    // Cache dir survives overwrite installs: keying extracted clips
    // by filename alone pinned the previous build's audio.
    expect(java).toContain('MessageDigest.getInstance("SHA-256")');
    expect(java).toContain('"clip-" + hex.substring(0, 16)');
    expect(java).not.toContain('new File(getCacheDir(), "clip-" + path');
    expect(java).toContain('headers.put("Cache-Control", "no-store")');
  });
  it('generated SW never caches 206 and slices Range from cache', () => {
    const sw = renderServiceWorker(['./', './index.html'], 'abc123');
    expect(sw).toContain("panda-chinese-shell-abc123");
    expect(sw).toContain('res.status === 200');
    expect(sw).not.toMatch(/status === 206[\s\S]{0,200}c\.put/);
    expect(sw).toContain('sliceRange');
    expect(sw).toContain('Content-Range');
  });
});

describe('M2 culture notes + haptics', () => {
  it('L1-L3 culture notes are 20-40 words; schema allows the field', () => {
    for (const id of ['hsk1-01', 'hsk1-02', 'hsk1-03']) {
      const lesson = JSON.parse(readFileSync(`content/lessons/${id}.json`, 'utf8'));
      const words = lesson.cultureNote.trim().split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(20);
      expect(words).toBeLessThanOrEqual(40);
    }
    const schema = JSON.parse(readFileSync('schema/lesson.schema.json', 'utf8'));
    expect(schema.properties.cultureNote.type).toBe('string');
  });
  it('hapticTap respects the setting and degrades silently', () => {
    const vibrate = vi.fn();
    Object.defineProperty(globalThis, 'navigator', { value: { vibrate }, configurable: true });
    delete (globalThis as any).AndroidBridge;
    expect(hapticTap(false)).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
    expect(hapticTap(true)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(12);
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
    expect(hapticTap(true)).toBe(false); // no vibrate API: silent
  });
});
