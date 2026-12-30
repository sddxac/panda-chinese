import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import mockExams from '../content/mock-exams.json';
import {
  appendHistory, bestAndLatest, canPlayAudio, formatClock, historyEntryFrom,
  MOCK_HISTORY_CAP, MOCK_HISTORY_KEY, nextUnanswered, parseMockHistory,
  scoreExam, secondsLeft, type MockExamsFile, type MockHistoryEntry,
} from '../src/engine/mock-exam';
import { applyBackup, exportBackup, validateBackup, type Backup } from '../src/data/backup';
import { getMeta, setMeta } from '../src/data/repositories';
import { recordWrong } from '../src/engine/mistakes';
import { getAllCards, getAllMistakes } from '../src/data/repositories';

const data = mockExams as unknown as MockExamsFile;
const paper = data.papers[0];

const allCorrect = Object.fromEntries(paper.questions.map((q) => [q.id, q.answerIndex]));

describe('mock exam content shape', () => {
  it('has 3 papers x 40 questions (20 listening + 20 reading)', () => {
    expect(data.papers).toHaveLength(3);
    for (const p of data.papers) {
      expect(p.questions).toHaveLength(40);
      expect(p.questions.filter((q) => q.section === 'listening')).toHaveLength(20);
      expect(p.questions.filter((q) => q.section === 'reading')).toHaveLength(20);
      expect(p.listeningMinutes).toBe(12);
      expect(p.readingMinutes).toBe(20);
    }
  });
});

describe('scoreExam', () => {
  it('all correct = 200, pass, section scores 100/100', () => {
    const r = scoreExam(paper, allCorrect);
    expect(r).toMatchObject({
      listeningCorrect: 20, readingCorrect: 20,
      listeningScore: 100, readingScore: 100, totalScore: 200, passed: true,
    });
    expect(r.correct.every(Boolean)).toBe(true);
  });

  it('unanswered questions score 0; empty attempt = 0, fail', () => {
    const r = scoreExam(paper, {});
    expect(r.totalScore).toBe(0);
    expect(r.passed).toBe(false);
    expect(r.correct.some(Boolean)).toBe(false);
  });

  it('pass boundary: 24/40 correct = 120 passes, 23/40 = 115 fails', () => {
    const first = (n: number) => Object.fromEntries(
      paper.questions.slice(0, n).map((q) => [q.id, q.answerIndex]));
    expect(scoreExam(paper, first(24))).toMatchObject({ totalScore: 120, passed: true });
    expect(scoreExam(paper, first(23))).toMatchObject({ totalScore: 115, passed: false });
    // Section split for the 24-correct case: 20 listening + 4 reading.
    expect(scoreExam(paper, first(24))).toMatchObject({
      listeningScore: 100, readingScore: 20,
    });
  });

  it('wrong option index is incorrect even when answered', () => {
    const answers = { ...allCorrect };
    const q = paper.questions[0];
    answers[q.id] = (q.answerIndex + 1) % q.options.length;
    const r = scoreExam(paper, answers);
    expect(r.totalScore).toBe(195);
    expect(r.correct[0]).toBe(false);
  });
});

describe('audio play limit + section clock', () => {
  it('allows at most two plays per question', () => {
    expect(canPlayAudio(0)).toBe(true);
    expect(canPlayAudio(1)).toBe(true);
    expect(canPlayAudio(2)).toBe(false);
    expect(canPlayAudio(3)).toBe(false);
  });

  it('secondsLeft never goes negative; formatClock renders m:ss', () => {
    expect(secondsLeft(10_000, 4_000)).toBe(6);
    expect(secondsLeft(10_000, 99_000)).toBe(0);
    expect(formatClock(12 * 60)).toBe('12:00');
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(0)).toBe('0:00');
  });

  it('nextUnanswered wraps within the section', () => {
    const answers: Record<string, number> = {};
    for (const q of paper.questions.slice(0, 20)) answers[q.id] = 0;
    delete answers[paper.questions[2].id];
    expect(nextUnanswered(paper.questions, answers, 0, 20, 5)).toBe(2);
    answers[paper.questions[2].id] = 0;
    expect(nextUnanswered(paper.questions, answers, 0, 20, 5)).toBe(-1);
  });
});

const entry = (total: number, paperId = 'mock-1', day = 1): MockHistoryEntry => ({
  paperId,
  finishedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  listeningScore: total / 2,
  readingScore: total / 2,
  totalScore: total,
  passed: total >= 120,
});

describe('mock history', () => {
  it('appendHistory caps at 50, newest kept', () => {
    let h: MockHistoryEntry[] = [];
    for (let i = 0; i < 60; i++) h = appendHistory(h, entry(100, 'mock-1', (i % 28) + 1));
    expect(h).toHaveLength(MOCK_HISTORY_CAP);
  });

  it('bestAndLatest per paper and overall', () => {
    const h = [entry(100, 'mock-1', 1), entry(160, 'mock-1', 2), entry(130, 'mock-2', 3)];
    expect(bestAndLatest(h, 'mock-1')).toMatchObject({ attempts: 2 });
    expect(bestAndLatest(h, 'mock-1').best?.totalScore).toBe(160);
    expect(bestAndLatest(h, 'mock-1').latest?.totalScore).toBe(160);
    expect(bestAndLatest(h).best?.totalScore).toBe(160);
    expect(bestAndLatest(h, 'mock-3')).toEqual({ best: null, latest: null, attempts: 0 });
  });

  it('historyEntryFrom carries scores and pass flag', () => {
    const r = scoreExam(paper, allCorrect);
    const e = historyEntryFrom(r, new Date('2026-12-30T08:00:00Z'));
    expect(e).toMatchObject({ paperId: 'mock-1', totalScore: 200, passed: true });
    expect(parseMockHistory([e])).toEqual([e]);
  });

  it('parseMockHistory rejects malformed values', () => {
    expect(parseMockHistory('nope')).toBeNull();
    expect(parseMockHistory([{ ...entry(100), totalScore: 999 }])).toBeNull();
    expect(parseMockHistory([{ ...entry(100), listeningScore: 52, readingScore: 48 }])).toBeNull(); // not multiples of 5
    expect(parseMockHistory([{ ...entry(100), passed: true }])).toBeNull();
    expect(parseMockHistory([{ ...entry(100), finishedAt: 'yesterday' }])).toBeNull();
    expect(parseMockHistory([{ ...entry(100), paperId: 'paper-1' }])).toBeNull();
    expect(parseMockHistory([])).toEqual([]);
  });
});

const emptyBackup = (meta: { key: string; value: unknown }[]): Backup => ({
  backupVersion: 1,
  exportedAt: '2026-12-30T09:00:00.000Z',
  cards: [], reviewLog: [], progress: [], mistakes: [], settings: [], meta,
});

describe('mock history backup compatibility', () => {
  it('history in meta exports and re-imports; old backup without it still imports', async () => {
    const history = [entry(140, 'mock-2', 5)];
    await setMeta(MOCK_HISTORY_KEY, history);
    const exported = await exportBackup(new Date('2026-12-30T09:00:00Z'));
    const row = exported.meta.find((m) => m.key === MOCK_HISTORY_KEY);
    expect(row?.value).toEqual(history);
    expect(() => validateBackup(exported)).not.toThrow();

    // Restore into a wiped history.
    await setMeta(MOCK_HISTORY_KEY, []);
    await applyBackup(exported);
    expect(await getMeta(MOCK_HISTORY_KEY)).toEqual(history);

    // Pre-feature backup (no history key) imports fine and, per existing
    // meta-merge semantics, leaves current history intact.
    await applyBackup(emptyBackup([]));
    expect(await getMeta(MOCK_HISTORY_KEY)).toEqual(history);
  });

  it('malformed history in a backup is rejected before anything is cleared', async () => {
    await setMeta(MOCK_HISTORY_KEY, [entry(120, 'mock-1', 6)]);
    const bad = emptyBackup([{ key: MOCK_HISTORY_KEY, value: [{ nope: true }] }]);
    expect(() => validateBackup(bad)).toThrow(/mock-exam history is malformed/);
    await expect(applyBackup(bad)).rejects.toThrow(/mock-exam history is malformed/);
    expect(await getMeta(MOCK_HISTORY_KEY)).toEqual([entry(120, 'mock-1', 6)]);
  });
});

describe('mistake-book integration (no FSRS side effects)', () => {
  it('recordWrong lands in the mistake book without creating cards', async () => {
    const before = (await getAllCards()).length;
    const q = paper.questions[0];
    await recordWrong(q.focusDictId, { kind: 'mock-exam-listening', lessonId: null });
    const mistakes = await getAllMistakes() as any[];
    const mine = mistakes.find((m) => m.dictId === q.focusDictId);
    expect(mine).toMatchObject({ kind: 'mock-exam-listening', resolved: false });
    expect(mine.count).toBeGreaterThanOrEqual(1);
    // Exam mistakes must not create FSRS cards / consume new-word quota.
    expect((await getAllCards()).length).toBe(before);
  });
});

import {
  examInProgress, requestExamExit, setExamGuard, subscribeExamGuard,
} from '../src/engine/mock-exam';
import { applyMockMistakes, persistMockHistory } from '../src/engine/mock-submit';
import { putCard } from '../src/data/repositories';
import { AudioPlayer, type AudioDeps } from '../src/engine/audio';

describe('exam-in-progress guard (Major 1)', () => {
  it('back request opens exit confirmation only while registered', () => {
    expect(examInProgress()).toBe(false);
    expect(requestExamExit()).toBe(false);
    let exits = 0;
    const seen: boolean[] = [];
    const unsub = subscribeExamGuard((a) => seen.push(a));
    setExamGuard(() => { exits += 1; });
    expect(examInProgress()).toBe(true);
    expect(requestExamExit()).toBe(true);
    expect(exits).toBe(1);
    setExamGuard(null);
    expect(examInProgress()).toBe(false);
    expect(requestExamExit()).toBe(false);
    expect(seen).toEqual([true, false]);
    unsub();
  });
});

describe('applyMockMistakes (Major 2)', () => {
  it('only studied+wrong recorded; correct does not clear; no new cards', async () => {
    const p2 = data.papers[1];
    const [qWrong, qRight, qBlank, qUnstudied] = p2.questions;
    const card = (dictId: string) => ({
      cardId: `${dictId}:meaning`, dictId, skill: 'meaning' as const,
      source: 'lesson' as const, due: '2026-12-30T00:00:00.000Z',
      stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1,
      reps: 1, lapses: 0, state: 2, lastReview: null,
      createdAt: '2026-12-29T00:00:00.000Z', firstReviewedAt: '2026-12-29T00:00:00.000Z',
    });
    for (const q of [qWrong, qRight, qBlank]) await putCard(card(q.focusDictId) as any);
    // Pre-existing mistake for the word about to be answered correctly.
    await recordWrong(qRight.focusDictId, { kind: 'mock-exam-listening', lessonId: null });

    const answers: Record<string, number> = {
      [qWrong.id]: (qWrong.answerIndex + 1) % qWrong.options.length,
      [qRight.id]: qRight.answerIndex,
      [qUnstudied.id]: (qUnstudied.answerIndex + 1) % qUnstudied.options.length,
      // qBlank deliberately unanswered.
    };
    const cardsBefore = (await getAllCards()).length;
    await applyMockMistakes(p2, answers, scoreExam(p2, answers));
    const mistakes = await getAllMistakes() as any[];
    const byDict = (id: string) => mistakes.find((m) => m.dictId === id);
    expect(byDict(qWrong.focusDictId)).toMatchObject({ resolved: false });
    expect(byDict(qWrong.focusDictId).count).toBeGreaterThanOrEqual(1);
    // Correct exam answer does NOT advance the streak (v0.2.2
    // Minor 4): a lucky guess must not clear a mistake; clearing
    // is left to review / in-lesson quizzes.
    expect(byDict(qRight.focusDictId)).toMatchObject({ correctStreak: 0, resolved: false });
    // Unanswered studied word and wrong unstudied word: not recorded.
    expect(byDict(qBlank.focusDictId)).toBeUndefined();
    expect(byDict(qUnstudied.focusDictId)).toBeUndefined();
    // No FSRS cards created / quota consumed.
    expect((await getAllCards()).length).toBe(cardsBefore);
  });
});

describe('persistMockHistory (Minor 1)', () => {
  it('re-reads stored history and appends instead of overwriting', async () => {
    await setMeta(MOCK_HISTORY_KEY, [entry(100, 'mock-1', 2)]);
    const next = await persistMockHistory(entry(160, 'mock-1', 3));
    expect(next).toHaveLength(2);
    expect(await getMeta(MOCK_HISTORY_KEY)).toEqual(next);
  });

  it('malformed stored history is never overwritten', async () => {
    const bad = [{ nope: true }];
    await setMeta(MOCK_HISTORY_KEY, bad);
    expect(await persistMockHistory(entry(160, 'mock-1', 4))).toBeNull();
    expect(await getMeta(MOCK_HISTORY_KEY)).toEqual(bad);
  });

  it('missing stored history starts a fresh list', async () => {
    await setMeta(MOCK_HISTORY_KEY, undefined);
    const next = await persistMockHistory(entry(120, 'mock-3', 5));
    expect(next).toEqual([entry(120, 'mock-3', 5)]);
  });
});

describe('play counting only on actual start (Minor 3)', () => {
  const deps = (over: Partial<AudioDeps>): AudioDeps => ({
    loadManifest: async () => ({ 'aud-x': { file: 'audio/aud-x.mp3' } }),
    createAudio: () => ({
      src: '', playbackRate: 1, onended: null, onerror: null,
      play: async () => {}, pause() {},
    } as any),
    synth: null, utterance: (t: string) => ({ text: t }),
    bridge: undefined, baseUrl: '/', ...over,
  });

  it('file playback that starts fires onStarted once', async () => {
    let started = 0;
    const p = new AudioPlayer(deps({}));
    await p.play({ audioId: 'aud-x', zh: '你好', onStarted: () => { started += 1; } });
    expect(started).toBe(1);
  });

  it('failed clip with no TTS fallback never fires onStarted', async () => {
    let started = 0;
    const p = new AudioPlayer(deps({
      createAudio: () => ({
        src: '', playbackRate: 1, onended: null, onerror: null,
        play: async () => { throw new Error('decode failed'); }, pause() {},
      } as any),
    }));
    const r = await p.play({ audioId: 'aud-x', zh: '你好', onStarted: () => { started += 1; } });
    expect(r.mode).toBe('unavailable');
    expect(started).toBe(0);
  });

  it('temporary voice fires onStarted on utterance onstart, not before', async () => {
    let started = 0;
    const spoken: any[] = [];
    const p = new AudioPlayer(deps({
      loadManifest: async () => ({}),
      synth: { cancel() {}, getVoices: () => [{ lang: 'zh-CN' }], speak(u: any) { spoken.push(u); } },
    }));
    await p.play({ audioId: 'aud-x', zh: '你好', onStarted: () => { started += 1; } });
    expect(started).toBe(0);
    spoken[0].onstart();
    expect(started).toBe(1);
  });
});

describe('started-callback leak (v0.2.2 Minor 1)', () => {
  it('superseded/stopped native clips drop their started callbacks', async () => {
    const clips: string[] = [];
    const p = new AudioPlayer({
      loadManifest: async () => ({ 'aud-x': { file: 'audio/aud-x.mp3' } }),
      createAudio: () => { throw new Error('native path expected'); },
      synth: null, utterance: (t: string) => ({ text: t }),
      bridge: { playClip: (_f: string, _r: number, id: string) => clips.push(id) } as any,
      baseUrl: '/',
    });
    const started: string[] = [];
    const pending = () => (p as any).startedCallbacks.size as number;
    const fireStarted = (id: string) => (globalThis as any).__clipStarted(id);

    // Clip A superseded by B before A starts: A's callback is dropped.
    await p.play({ audioId: 'aud-x', zh: '你好', onStarted: () => started.push('a') });
    await p.play({ audioId: 'aud-x', zh: '你好', onStarted: () => started.push('b') });
    expect(pending()).toBe(1); // only B remains
    fireStarted(clips[0]);
    expect(started).toEqual([]);
    fireStarted(clips[1]);
    expect(started).toEqual(['b']);
    expect(pending()).toBe(0);

    // Clip C stopped before it starts: stop() drops its callback.
    await p.play({ audioId: 'aud-x', zh: '你好', onStarted: () => started.push('c') });
    expect(pending()).toBe(1);
    p.stop();
    expect(pending()).toBe(0);
    fireStarted(clips[2]);
    expect(started).toEqual(['b']);
  });
});
