import type { Lesson, LessonProgress } from '../data/types';

export function freshProgress(lessonId: string): LessonProgress {
  return {
    lessonId, status: 'not-started', currentBlockIndex: 0,
    completedBlockIds: [], updatedAt: new Date().toISOString(), completedAt: null,
  };
}

/** Resume point: first not-yet-completed block, clamped to lesson length. */
export function resumeBlockIndex(lesson: Lesson, progress?: LessonProgress | null): number {
  if (!progress) return 0;
  if (progress.status === 'completed') return lesson.blocks.length - 1;
  const done = new Set(progress.completedBlockIds);
  const idx = lesson.blocks.findIndex((b) => !done.has(b.id));
  return idx === -1 ? lesson.blocks.length - 1 : idx;
}

/** Mark a block done and advance; completing the last block completes the lesson. */
export function completeBlock(
  lesson: Lesson, progress: LessonProgress, blockIndex: number,
): LessonProgress {
  const block = lesson.blocks[blockIndex];
  const completedBlockIds = [...new Set([...progress.completedBlockIds, block.id])];
  const allDone = lesson.blocks.every((b) => completedBlockIds.includes(b.id));
  return {
    ...progress,
    completedBlockIds,
    currentBlockIndex: Math.min(blockIndex + 1, lesson.blocks.length - 1),
    status: allDone ? 'completed' : 'in-progress',
    completedAt: allDone ? new Date().toISOString() : progress.completedAt ?? null,
    updatedAt: new Date().toISOString(),
  };
}
