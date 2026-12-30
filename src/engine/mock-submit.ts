/**
 * Mock-exam submit side effects (review Majors/Minors, 2026-12-30).
 * Kept out of the pure mock-exam.ts so that module stays IO-free.
 */
import { getAllCards, getMeta, setMeta } from '../data/repositories';
import { recordCorrect, recordWrong } from './mistakes';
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
 * nothing was written.
 */
export async function persistMockHistory(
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
 * answered. Unanswered questions and unstudied words still show in
 * the results review; they just stay out of the mistake book, where
 * they could otherwise sit unresolved forever (exam mistakes create
 * no review cards, by design, so an exam never consumes the daily
 * new-word quota). A studied word answered correctly advances the
 * mistake-book streak via recordCorrect, so exam success can clear
 * entries the exam itself created.
 */
export async function applyMockMistakes(
  paper: MockPaper,
  answers: Record<string, number>,
  result: MockResult,
): Promise<void> {
  const studied = new Set((await getAllCards()).map((c) => c.dictId));
  for (const [i, q] of paper.questions.entries()) {
    if (answers[q.id] === undefined || !studied.has(q.focusDictId)) continue;
    if (result.correct[i]) {
      await recordCorrect(q.focusDictId).catch(() => {});
    } else {
      await recordWrong(q.focusDictId, {
        kind: q.section === 'listening' ? 'mock-exam-listening' : 'mock-exam-reading',
        lessonId: null,
      }).catch(() => {});
    }
  }
}
