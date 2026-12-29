import { describe, expect, it } from 'vitest';
import { loadBundle, validateContent } from '../tools/validate-content';

describe('validate-content', () => {
  it('stage0 + lessons 1-3 pass in partial mode', () => {
    const errors = validateContent(loadBundle(), { partial: true });
    expect(errors).toEqual([]);
  });

  it('full mode fails while only lessons 1-3 exist (union != 300)', () => {
    const errors = validateContent(loadBundle(), { partial: false });
    expect(errors.some((e) => e.includes('full mode'))).toBe(true);
  });

  it('catches a deliberately wrong token concatenation vs zh', () => {
    const bundle = loadBundle();
    const lesson = structuredClone(bundle.lessons.find((l: any) => l.lessonId === 'hsk1-01'));
    lesson.blocks[0].sentences[0].zh = '你好！我叫小明。'; // tokens say Anna
    const errors = validateContent({ ...bundle, lessons: [lesson] }, { partial: true });
    expect(errors.some((e) => e.includes('token concatenation'))).toBe(true);
  });

  it('catches unknown dictId and unintroduced quiz words', () => {
    const bundle = loadBundle();
    const lesson = structuredClone(bundle.lessons.find((l: any) => l.lessonId === 'hsk1-01'));
    lesson.blocks[0].sentences[0].tokens[0].dictId = 'w-does-not-exist';
    const quiz = lesson.blocks.find((b: any) => b.type === 'quiz');
    quiz.items[0].dictId = 'w-cha'; // real word, but not introduced by lesson 1
    const errors = validateContent({ ...bundle, lessons: [lesson] }, { partial: true });
    expect(errors.some((e) => e.includes('w-does-not-exist'))).toBe(true);
    expect(errors.some((e) => e.includes('unintroduced'))).toBe(true);
  });

  it('dictionary has 300 entries and 246 characters', () => {
    const bundle = loadBundle();
    expect(bundle.dictEntries).toHaveLength(300);
    expect(bundle.characters).toHaveLength(246);
    expect(bundle.characters.filter((c) => c.isWritingChar)).toHaveLength(95);
    for (const c of bundle.characters) {
      expect(c.strokesRef).toMatch(/^hsk1-strokes\.json#u[0-9a-f]+$/);
    }
  });
});
