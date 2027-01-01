import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import mockExams from '../content/mock-exams.json';
import { scoreExam, type MockExamsFile } from '../src/engine/mock-exam';

// recordWrong fails for one word (storage full), succeeds for others;
// getAllCards reports both words as studied.
vi.mock('../src/engine/mistakes', () => ({
  recordWrong: vi.fn(async (dictId: string) => {
    if (dictId === 'w-fail') throw new Error('quota');
  }),
}));
vi.mock('../src/data/repositories', () => ({
  getAllCards: vi.fn(async () => [{ dictId: 'w-fail' }, { dictId: 'w-ok' }]),
  getMeta: vi.fn(async () => undefined),
  setMeta: vi.fn(async () => {}),
}));

import { applyMockMistakes } from '../src/engine/mock-submit';

describe('review9 applyMockMistakes failure aggregation', () => {
  it('counts recorded vs failed instead of swallowing write failures', async () => {
    const data = mockExams as unknown as MockExamsFile;
    const base = data.papers[0];
    const paper = {
      ...base,
      questions: [
        { ...base.questions[0], id: 'q1', focusDictId: 'w-fail' },
        { ...base.questions[1], id: 'q2', focusDictId: 'w-ok' },
        { ...base.questions[2], id: 'q3', focusDictId: 'w-unstudied' },
      ],
    } as typeof base;
    const answers = Object.fromEntries(
      paper.questions.map((q) => [q.id, (q.answerIndex + 1) % q.options.length]));
    const result = scoreExam(paper, answers);
    await expect(applyMockMistakes(paper, answers, result))
      .resolves.toEqual({ recorded: 1, failed: 1 });
  });
});

describe('review9 P2 MistakesCard errors are visible', () => {
  const src = readFileSync('src/engine/ReviewPage.tsx', 'utf8');
  it('reopenMistake failure shows a retryable save error, row unchanged', () => {
    expect(src).toContain('Could not move that word back');
    expect(src).not.toContain('reopenMistake(m).then(load).catch(() => {})');
  });
  it('load failure shows error + Retry instead of an empty book', () => {
    expect(src).toContain('Could not load your mistake book');
  });
});

describe('review9 no silent user-facing catches remain', () => {
  it('write/read failure sites surface errors', () => {
    const files = [
      'src/app/App.tsx', 'src/app/TodayPage.tsx', 'src/app/MockExamPage.tsx',
      'src/engine/ReviewPage.tsx', 'src/engine/RecordCompare.tsx',
      'src/engine/DictPopup.tsx', 'src/engine/WritingBlock.tsx',
      'src/engine/mock-submit.ts',
    ];
    for (const f of files) {
      expect(readFileSync(f, 'utf8'), f).not.toContain('.catch(() => {})');
    }
  });
});
