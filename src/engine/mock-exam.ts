/**
 * HSK 1 mock exam engine (pure logic, unit-tested).
 *
 * Format mirrors HSK 3.0 Level 1: listening 20 + reading 20 = 40
 * questions, 5 points each, 200 total, 120 to pass. Listening audio
 * may be played at most twice per question (real-exam rule).
 * History lives in the existing IndexedDB `meta` store under
 * MOCK_HISTORY_KEY, so backup export/import carries it with no new
 * store and no backup-version bump (see src/data/backup.ts validation
 * of that meta value).
 */
import type { Token } from '../data/types';

export interface MockSentence { zh: string; tokens: Token[] }
export interface MockAudioLine extends MockSentence {
  speaker: string;
  audioId: string;
}
export type MockKind =
  | 'ltf' | 'lreply' | 'ldlg' | 'lstmt'
  | 'rfill' | 'rqa' | 'rtf' | 'rcomp';
export interface MockQuestion {
  id: string;
  number: number;
  section: 'listening' | 'reading';
  kind: MockKind;
  promptEn: string;
  audio?: MockAudioLine[];
  shown?: MockSentence;
  statement?: MockSentence;
  question?: MockSentence;
  options: MockSentence[];
  answerIndex: number;
  explainEn: string;
  focusDictId: string;
}
export interface MockPaper {
  paperId: string;
  titleEn: string;
  listeningMinutes: number;
  readingMinutes: number;
  questions: MockQuestion[];
}
export interface MockExamsFile {
  schemaVersion: number;
  contentVersion: string;
  formatNoteEn: string;
  papers: MockPaper[];
}

export const POINTS_PER_QUESTION = 5;
export const TOTAL_POINTS = 200;
export const PASS_POINTS = 120;
export const MAX_AUDIO_PLAYS = 2;
export const MOCK_HISTORY_KEY = 'mockExamHistory';
export const MOCK_HISTORY_CAP = 50;

export interface MockResult {
  paperId: string;
  listeningCorrect: number;
  readingCorrect: number;
  listeningScore: number;
  readingScore: number;
  totalScore: number;
  passed: boolean;
  /** Per-question correctness, index-aligned with paper.questions. */
  correct: boolean[];
}

/** answers: questionId -> chosen option index (missing = unanswered). */
export function scoreExam(
  paper: MockPaper,
  answers: Record<string, number>,
): MockResult {
  let listeningCorrect = 0;
  let readingCorrect = 0;
  const correct = paper.questions.map((q) => {
    const ok = answers[q.id] === q.answerIndex;
    if (ok && q.section === 'listening') listeningCorrect += 1;
    if (ok && q.section === 'reading') readingCorrect += 1;
    return ok;
  });
  const listeningScore = listeningCorrect * POINTS_PER_QUESTION;
  const readingScore = readingCorrect * POINTS_PER_QUESTION;
  const totalScore = listeningScore + readingScore;
  return {
    paperId: paper.paperId,
    listeningCorrect,
    readingCorrect,
    listeningScore,
    readingScore,
    totalScore,
    passed: totalScore >= PASS_POINTS,
    correct,
  };
}

export interface MockHistoryEntry {
  paperId: string;
  finishedAt: string;
  listeningScore: number;
  readingScore: number;
  totalScore: number;
  passed: boolean;
}

export function historyEntryFrom(
  result: MockResult,
  finishedAt: Date,
): MockHistoryEntry {
  return {
    paperId: result.paperId,
    finishedAt: finishedAt.toISOString(),
    listeningScore: result.listeningScore,
    readingScore: result.readingScore,
    totalScore: result.totalScore,
    passed: result.passed,
  };
}

/** Append newest-last, capped so the meta value (and backups) stay small. */
export function appendHistory(
  history: MockHistoryEntry[],
  entry: MockHistoryEntry,
): MockHistoryEntry[] {
  return [...history, entry].slice(-MOCK_HISTORY_CAP);
}

export function bestAndLatest(
  history: MockHistoryEntry[],
  paperId?: string,
): { best: MockHistoryEntry | null; latest: MockHistoryEntry | null; attempts: number } {
  const rows = paperId ? history.filter((h) => h.paperId === paperId) : history;
  if (rows.length === 0) return { best: null, latest: null, attempts: 0 };
  const best = rows.reduce((a, b) => (b.totalScore > a.totalScore ? b : a));
  return { best, latest: rows[rows.length - 1], attempts: rows.length };
}

const ISO_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
const isScore = (v: unknown, max: number) =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max
  && (v as number) % POINTS_PER_QUESTION === 0;

/**
 * Strict shape check for a history value coming from IndexedDB or a
 * backup file. Returns the cleaned entries, or null if malformed
 * (callers decide: backup import rejects, local read falls back to []).
 */
export function parseMockHistory(value: unknown): MockHistoryEntry[] | null {
  if (!Array.isArray(value) || value.length > MOCK_HISTORY_CAP) return null;
  const out: MockHistoryEntry[] = [];
  for (const row of value) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return null;
    const r = row as Record<string, unknown>;
    if (typeof r.paperId !== 'string' || !/^mock-[1-9]\d*$/.test(r.paperId)) return null;
    if (typeof r.finishedAt !== 'string' || !ISO_DT.test(r.finishedAt)
      || Number.isNaN(Date.parse(r.finishedAt))) return null;
    if (!isScore(r.listeningScore, 100) || !isScore(r.readingScore, 100)
      || !isScore(r.totalScore, TOTAL_POINTS)) return null;
    if ((r.listeningScore as number) + (r.readingScore as number) !== r.totalScore) return null;
    if (typeof r.passed !== 'boolean'
      || r.passed !== ((r.totalScore as number) >= PASS_POINTS)) return null;
    out.push({
      paperId: r.paperId,
      finishedAt: r.finishedAt,
      listeningScore: r.listeningScore as number,
      readingScore: r.readingScore as number,
      totalScore: r.totalScore as number,
      passed: r.passed,
    });
  }
  return out;
}

/** Real-exam rule: each listening question may be played at most twice. */
export function canPlayAudio(playsUsed: number): boolean {
  return playsUsed < MAX_AUDIO_PLAYS;
}

/** Section clock: seconds left, never negative. */
export function secondsLeft(deadlineMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Exam-in-progress guard (review Major 1): while a paper is being sat,
 * MockExamPage registers an exit handler here. App's hardware-back
 * handler and bottom tab bar consult it so one accidental tap cannot
 * unmount the page and silently throw away up to 32 minutes of
 * answers, bypassing the page's own Quit-exam confirmation. The guard
 * is only registered during the exam phase — list/intro/result keep
 * normal navigation.
 */
let examExitHandler: (() => void) | null = null;
const examGuardListeners = new Set<(active: boolean) => void>();

export function setExamGuard(handler: (() => void) | null): void {
  examExitHandler = handler;
  for (const fn of examGuardListeners) fn(handler !== null);
}
export function examInProgress(): boolean {
  return examExitHandler !== null;
}
export function subscribeExamGuard(fn: (active: boolean) => void): () => void {
  examGuardListeners.add(fn);
  return () => { examGuardListeners.delete(fn); };
}
/** Ask the exam page to open its quit confirmation. True if handled. */
export function requestExamExit(): boolean {
  if (!examExitHandler) return false;
  examExitHandler();
  return true;
}

/**
 * First unanswered index in section [start, end), searching from
 * `current + 1` and wrapping to the section start; -1 if all answered.
 */
export function nextUnanswered(
  questions: MockQuestion[],
  answers: Record<string, number>,
  start: number,
  end: number,
  current: number,
): number {
  for (let k = 1; k <= end - start; k++) {
    const i = start + ((current - start + k) % (end - start));
    if (answers[questions[i].id] === undefined) return i;
  }
  return -1;
}
