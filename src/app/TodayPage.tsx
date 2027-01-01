import { useEffect, useState } from 'preact/hooks';
import { authoredLessons } from '../data/content';
import {
  getAllCards, getAllMistakes, getAllProgress, getAllRecordings,
  getAllReviewLog, getSettings,
} from '../data/repositories';
import type { LessonProgress, ReviewLogEntry } from '../data/types';
import { computeTodayStats, type TodayStats } from '../engine/today';

const SKILLS = [
  { key: 'listening', en: 'Listening', zh: '听', hint: 'Do a listening section' },
  { key: 'speaking', en: 'Speaking', zh: '说', hint: 'Record yourself shadowing' },
  { key: 'reading', en: 'Reading', zh: '读', hint: 'Read a dialogue, tap words' },
  { key: 'writing', en: 'Writing', zh: '写', hint: 'Trace a character' },
] as const;

export function TodayPage() {
  const [stats, setStats] = useState<TodayStats | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, LessonProgress>>({});
  const [dailyNewWords, setDailyNewWords] = useState(6);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [cards, reviewLog, progress, recordings, mistakes, settings] = await Promise.all([
        getAllCards(), getAllReviewLog(), getAllProgress(),
        getAllRecordings(), getAllMistakes(), getSettings(),
      ]);
      const rows = progress as LessonProgress[];
      const map: Record<string, LessonProgress> = {};
      const lessonBlockTypes: Record<string, Record<string, string>> = {};
      for (const p of rows) {
        map[p.lessonId] = p;
        lessonBlockTypes[p.lessonId] = {};
        // Block ids encode their type: hsk1-01-blk-listening.
        for (const id of p.completedBlockIds) {
          lessonBlockTypes[p.lessonId][id] = id.split('-blk-')[1] ?? '';
        }
      }
      if (!alive) return;
      setProgressMap(map);
      setDailyNewWords(settings.dailyNewWords);
      setStats(computeTodayStats({
        now: new Date(),
        dailyNewWords: settings.dailyNewWords,
        cards,
        reviewLog: reviewLog as ReviewLogEntry[],
        progress: rows,
        recordings: recordings as { createdAt?: string }[],
        openMistakes: (mistakes as { resolved: boolean }[]).filter((m) => !m.resolved).length,
        lessonBlockTypes,
      }));
    })().catch(() => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [attempt]);

  const lessons = authoredLessons();
  const nextLesson = lessons.find((l) => progressMap[l.lessonId]?.status !== 'completed') ?? lessons[0];
  const maxSkill = stats ? Math.max(1, ...Object.values(stats.skills)) : 1;

  return (
    <>
      <div class="card">
        <h2>Today · 今日</h2>
        {stats ? (
          <>
            <div class="today-stats">
              <div><strong>🔥 {stats.streakDays}</strong><span>day streak</span></div>
              <div><strong>{stats.dueCount}</strong><span>reviews due</span></div>
              <div><strong>{stats.newWordsToday}/{dailyNewWords}</strong><span>new words</span></div>
              <div><strong>{stats.openMistakes}</strong><span>in mistake book</span></div>
            </div>
            <div class="progress-bar" aria-label="Daily goal progress">
              <div style={{ width: `${Math.round(stats.dailyGoal.ratio * 100)}%` }} />
            </div>
            <p class="muted small">Daily goal: {stats.dailyGoal.done}/{stats.dailyGoal.total}
              {' '}(reviews done + new words started, vs. what remains today)
              {stats.newAvailable > 0 && stats.newAllowance > 0
                ? ` · ${stats.newAvailable} new words waiting, ${stats.newAllowance} can start today` : ''}
              {' '}· next 7 days due: {stats.forecast.map((f) => f.count).join(' / ')}</p>
          </>
        ) : loadError ? (
          <p class="feedback bad" role="alert">Could not load your progress — storage may be unavailable.{' '}
            <button class="chip-btn" onClick={() => { setLoadError(false); setAttempt((n) => n + 1); }}>Retry</button></p>
        ) : <p class="muted">Loading your progress…</p>}
        {nextLesson && (
          <p><a class="primary-link" href={`#/lesson/${nextLesson.lessonId}`}>
            {progressMap[nextLesson.lessonId] ? '▶ Continue' : '▶ Start'}: {nextLesson.titleEn} →
          </a></p>
        )}
        {stats && stats.dueCount > 0 && (
          <p><a class="primary-link" href="#/review">Review {stats.dueCount} due cards →</a></p>
        )}
      </div>
      <div class="card">
        <h2>HSK 1 Mock Exam · 模拟考</h2>
        <p class="muted small">Three full practice papers (listening 20 + reading 20,
          200 points, 120 to pass) in the real HSK 3.0 Level 1 format.</p>
        <p><a class="primary-link" href="#/mock">Open mock exams →</a></p>
      </div>
      <div class="card">
        <h2>Your four skills · 听 说 读 写</h2>
        {stats && SKILLS.map((s) => (
          <div class="skill-row" key={s.key}>
            <span class="skill-name">{s.zh} {s.en}</span>
            <span class="skill-bar"><span style={{ width: `${Math.round((stats.skills[s.key] / maxSkill) * 100)}%` }} /></span>
            <span class="skill-count">{stats.skills[s.key]}</span>
            {stats.skills[s.key] === 0 && <span class="muted small">{s.hint}</span>}
          </div>
        ))}
        <p class="muted small">Counts of real practice: sections finished, reviews,
          recordings and traced characters. Writing never blocks the rest.</p>
      </div>
    </>
  );
}
