/**
 * Mock-exam submit side effects (review Majors/Minors, 2026-12-30).
 * Kept out of the pure mock-exam.ts so that module stays IO-free.
 */
import { getAllCards, getMeta, setMeta } from '../data/repositories';
import { recordWrong } from './mistakes';
import {
  appendHistory, MOCK_HISTORY_KEY, parseMockHistory,
  type MockHistoryEntry, type MockPaper, type MockResult,
} from './mock-exam';

/**
 * Persist one history entry (Minor 1): re-read the stored value at
 * submit time instead of appending to whatever the page loaded on
 * open. If the stored value is malformed, do NOT overwrite it —
 * silently replacing all saved history with a single entry is worse
 * than losing this one entry. Returns the saved list, or null when
 * nothing was written (the results page tells the user — a skipped
 * save must not be silent).
 */
let historyChain: Promise<unknown> = Promise.resolve();
export function persistMockHistory(
  entry: MockHistoryEntry,
): Promise<MockHistoryEntry[] | null> {
  // Serialise the read-modify-write (review8 audit): two submits
  // overlapping could otherwise read the same stored list and the
  // later write would drop the earlier entry.
  const run = historyChain.then(() => persistMockHistoryOnce(entry));
  historyChain = run.then(() => {}, () => {});
  return run;
}
async function persistMockHistoryOnce(
  entry: MockHistoryEntry,
): Promise<MockHistoryEntry[] | null> {
  const stored = await getMeta(MOCK_HISTORY_KEY);
  const current = stored === undefined ? [] : parseMockHistory(stored);
  if (current === null) return null;
  const next = appendHistory(current, entry);
  await setMeta(MOCK_HISTORY_KEY, next);
  return next;
}

/**
 * Feed exam outcomes into the mistake book (Major 2), without
 * flooding it: only focus words the learner has actually studied
 * (an FSRS card exists) are recorded, and only when the question was
 * answered wrong. Unanswered questions and unstudied words still
 * show in the results review; they just stay out of the mistake
 * book, where they could otherwise sit unresolved forever (exam
 * mistakes create no review cards, by design, so an exam never
 * consumes the daily new-word quota).
 *
 * Correct exam answers deliberately do NOT clear mistakes (v0.2.2
 * review Minor 4): true/false items are 50/50, so two lucky guesses
 * could resolve an entry the learner still gets wrong. Clearing
 * stays with review and in-lesson quizzes, where correctness is
 * demonstrated repeatedly — exam-created entries clear through
 * those paths like any other.
 */
export async function applyMockMistakes(
  paper: MockPaper,
  answers: Record<string, number>,
  result: MockResult,
): Promise<{ recorded: number; failed: number }> {
  const studied = new Set((await getAllCards()).map((c) => c.dictId));
  let recorded = 0; let failed = 0;
  for (const [i, q] of paper.questions.entries()) {
    if (result.correct[i]) continue;
    if (answers[q.id] === undefined || !studied.has(q.focusDictId)) continue;
    try {
      await recordWrong(q.focusDictId, {
        kind: q.section === 'listening' ? 'mock-exam-listening' : 'mock-exam-reading',
        lessonId: null,
      });
      recorded += 1;
    } catch { failed += 1; } // aggregated + surfaced by caller, never silent
  }
  return { recorded, failed };
}
