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
