import { useEffect, useRef, useState } from 'preact/hooks';
import { dictById, loadLesson } from '../data/content';
import { getProgress, putProgress } from '../data/repositories';
import { ensureLessonCards, ensureWritingCardsForChar } from './fsrs';
import { recordQuizAnswer } from './mistakes';
import { WritingBlock } from './WritingBlock';
import type { Block, Lesson, LessonProgress, QuizItem, Settings } from '../data/types';
import { TokenText } from './TokenText';
import { completeBlock, freshProgress, resumeBlockIndex } from './progress';
import { player } from './audio';
import { PlayControls } from './PlayControls';
import { RoleplayBlock, SpeakingBlock } from './SpeakingRoleplay';
import type { RoleplayState } from './roleplay';
import type { SelfRating } from './RecordCompare';

interface Props {
  lessonId: string;
  settings: Settings;
  onWord: (dictId: string) => void;
  onExit: () => void;
}


function QuizItems({ items, lessonId, settings, onWord, onPlay }: {
  items: QuizItem[]; lessonId: string; settings: Settings; onWord: (id: string) => void;
  onPlay?: (generation: number) => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  // Answer-recording failures are explicit + retryable (review6 #2):
  // the attemptId is stable per pick, and recordQuizAnswer is
  // idempotent on it, so Retry can never double-count.
  const [saveFailed, setSaveFailed] = useState<Record<string, boolean>>({});
  const attempts = useState(() => new Map<string, string>())[0];
  const record = (item: QuizItem, opt: string) => {
    if (!item.dictId) return;
    let attemptId = attempts.get(item.id);
    if (!attemptId) {
      attemptId = `quiz-${lessonId}-${item.id}-${Date.now()}`;
      attempts.set(item.id, attemptId);
    }
    recordQuizAnswer(item.dictId, opt === item.answer, {
      kind: item.kind, lessonId, attemptId,
    }).then(() => setSaveFailed((f) => ({ ...f, [item.id]: false })))
      .catch(() => setSaveFailed((f) => ({ ...f, [item.id]: true })));
  };
  const choose = (item: QuizItem, opt: string) => {
    if (picked[item.id]) return;
    setPicked({ ...picked, [item.id]: opt });
    // Wrong: mistake book + matching card Again. Correct: advances
    // the mistake-book streak (2 in a row = 已攻克).
    record(item, opt);
  };
  return (
    <div>
      {items.map((item) => {
        const done = picked[item.id];
        return (
          <div class="quiz-item" key={item.id}>
            {item.sentence && item.kind !== 'dictation' && (
              <TokenText sentence={item.sentence} pinyinMode={settings.pinyinMode} onWord={onWord} showEnglish={false} />
            )}
            {item.sentence && <PlayControls audioId={item.sentence.audioId} zh={item.sentence.zh} compact onPlay={onPlay} />}
            <p class="quiz-prompt">{item.promptEn}</p>
            <div class="options">
              {(item.options ?? []).map((opt) => (
                <button key={opt} type="button" disabled={!!done}
                  class={`option ${done ? (opt === item.answer ? 'correct' : opt === done ? 'wrong' : '') : ''}`}
                  onClick={() => choose(item, opt)}>{opt}</button>
              ))}
            </div>
            {done && (
              <p class={done === item.answer ? 'feedback ok' : 'feedback bad'}>
                {done === item.answer ? '✓ Correct.' : `✗ Answer: ${item.answer}.`}
                {item.explainEn ? ` ${item.explainEn}` : ''}
              </p>
            )}
            {done && saveFailed[item.id] && (
              <p class="feedback bad" role="alert">
                This answer could not be saved — storage may be full.{' '}
                <button class="chip-btn" onClick={() => record(item, done)}>Retry save</button>
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function BlockView({ block, lesson, settings, onWord, progress, onProgress, onPlay }: {
  block: Block; lesson: Lesson; settings: Settings; onWord: (id: string) => void;
  progress: LessonProgress;
  onProgress: (patch: Partial<LessonProgress>) => void;
  onPlay?: (generation: number) => void;
}) {
  switch (block.type) {
    case 'dialogue':
      return (
        <div>
          {block.sceneEn && <p class="scene">{block.sceneEn}</p>}
          {(block.sentences ?? []).map((s) => (
            <div class={`bubble ${s.speaker === 'Anna' ? 'me' : ''}`} key={s.id}>
              {s.speaker && <div class="speaker">{s.speaker}</div>}
              <TokenText sentence={s} pinyinMode={settings.pinyinMode} onWord={onWord} />
              <PlayControls audioId={s.audioId} zh={s.zh} compact onPlay={onPlay} />
            </div>
          ))}
          <p class="muted small">Tap any word to look it up and save it to review.</p>
        </div>
      );
    case 'vocab':
      return (
        <div class="vocab-list">
          {(block.wordIds ?? []).map((id) => {
            const e = dictById.get(id);
            if (!e) return null;
            return (
              <button class="vocab-row" key={id} onClick={() => onWord(id)}>
                <span class="vocab-hanzi">{e.hanzi}</span>
                <span class="vocab-py">{e.pinyin}</span>
                <span class="vocab-en">{e.senses[0]}</span>
              </button>
            );
          })}
          <p class="muted small">Tap a word for details and ★ Save to review.</p>
        </div>
      );
    case 'grammar':
      return (
        <div>
          {block.pattern && <div class="pattern">{block.pattern}</div>}
          {block.explainEn && <p class="explain">{block.explainEn}</p>}
          {(block.rows ?? []).map((r) => (
            <div class="row-table" key={r.label}>
              <div class="row-label">{r.label}</div>
              <div class="row-cells">{r.cells.map((c) => <span class="cell" key={c}>{c}</span>)}</div>
            </div>
          ))}
          {(block.examples ?? []).map((s) => (
            <div class="example" key={s.id}>
              <TokenText sentence={s} pinyinMode={settings.pinyinMode} onWord={onWord} />
              <PlayControls audioId={s.audioId} zh={s.zh} compact onPlay={onPlay} />
            </div>
          ))}
          {block.items && <QuizItems key={block.id} items={block.items} lessonId={lesson.lessonId} settings={settings} onWord={onWord} onPlay={onPlay} />}
        </div>
      );
    case 'listening':
    case 'quiz':
      return <QuizItems key={block.id} items={block.items ?? []} lessonId={lesson.lessonId} settings={settings} onWord={onWord} onPlay={onPlay} />;
    case 'roleplay':
      return (
        <RoleplayBlock key={block.id} block={block} lesson={lesson} settings={settings} onWord={onWord} onPlay={onPlay}
          saved={progress.roleplay?.[block.id] as RoleplayState | undefined}
          onSave={(st) => onProgress({ roleplay: { ...(progress.roleplay ?? {}), [block.id]: st } })} />
      );
    case 'speaking':
      return (
        <SpeakingBlock key={block.id} block={block} lesson={lesson} settings={settings} onWord={onWord} onPlay={onPlay}
          ratings={(progress.speaking ?? {}) as Record<string, SelfRating>}
          onRate={(sid, r) => onProgress({ speaking: { ...(progress.speaking ?? {}), [sid]: r } })} />
      );
      return <p class="muted">Shadowing with recording comparison arrives in the next update.
        For now, play each dialogue line and repeat out loud.</p>;
    case 'writing':
      return (
        <WritingSection key={block.id} block={block} lesson={lesson} settings={settings}
          progress={progress} onProgress={onProgress} />
      );
    case 'reading':
      return (
        <div>{(block.paragraphs ?? []).flat().map((s) => (
          <TokenText key={s.id} sentence={s} pinyinMode={settings.pinyinMode} onWord={onWord} />
        ))}</div>
      );
    default:
      return <p class="muted">This section arrives in a later update.</p>;
  }
}

/** Writing block + writing-card creation with explicit failure
 *  (review6 #2): ensureWritingCardsForChar is idempotent (creates
 *  only missing cards), so Retry is always safe. */
function WritingSection({ block, lesson, settings, progress, onProgress }: {
  block: Block; lesson: Lesson; settings: Settings;
  progress: LessonProgress;
  onProgress: (patch: Partial<LessonProgress>) => void;
}) {
  const [failedChars, setFailedChars] = useState<string[]>([]);
  const ensure = (char: string) => {
    ensureWritingCardsForChar(char, lesson.newWordIds)
      .then(() => setFailedChars((f) => f.filter((c) => c !== char)))
      .catch(() => setFailedChars((f) => (f.includes(char) ? f : [...f, char])));
  };
  return (
    <div>
      <WritingBlock charIds={block.charIds ?? []} haptics={settings.haptics}
        onTraced={(char, mode, errors) => {
          onProgress({
            writing: {
              ...(progress.writing ?? {}),
              [char]: { mode, errors, completedAt: new Date().toISOString() },
            },
          });
          // Only now (actual tracing done) does a writing card exist.
          ensure(char);
        }} />
      {failedChars.map((char) => (
        <p class="feedback bad" role="alert" key={char}>
          The writing card for {char} could not be saved — storage may be full.{' '}
          <button class="chip-btn" onClick={() => ensure(char)}>Retry save</button>
        </p>
      ))}
    </div>
  );
}

export function LessonPlayer({ lessonId, settings, onWord, onExit }: Props) {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [progress, setProgress] = useState<LessonProgress | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [advancing, setAdvancing] = useState(false);
  // Generation started inside this lesson (review6 #5): leaving /
  // advancing stops only that, never a dictionary-popup clip.
  const ownGen = useRef<number | null>(null);
  const trackPlay = (g: number) => { ownGen.current = g; };
  // Save-completion identity (review8 audit): only the latest
  // progress save may set/clear the save error; a slow older save
  // succeeding must not clear a newer save's failure warning.
  const saveSeq = useRef(0);
  const lessonIdRef = useRef(lessonId);
  lessonIdRef.current = lessonId;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const l = await loadLesson(lessonId);
        const p = (await getProgress(lessonId)) as LessonProgress | undefined;
        if (!alive) return;
        setLesson(l);
        setProgress(p ?? freshProgress(lessonId));
        setIndex(resumeBlockIndex(l, p));
      } catch (e) { if (alive) setError(String(e)); }
    })();
    return () => { alive = false; player.stopGeneration(ownGen.current); };
  }, [lessonId]);

  if (error) return <div class="card"><p>Could not load lesson. {error}</p></div>;
  if (!lesson || !progress) return <div class="card"><p class="muted">Loading lesson…</p></div>;

  const block = lesson.blocks[index];
  const patchProgress = (patch: Partial<LessonProgress>) => {
    const p = { ...progress, ...patch, updatedAt: new Date().toISOString() };
    setProgress(p);
    // Never swallow a progress-save failure (review5 #1): keep the
    // in-memory state, warn, and offer a retry that re-saves it.
    const seq = ++saveSeq.current;
    putProgress(p as unknown as Record<string, unknown>)
      .then(() => { if (seq === saveSeq.current) setSaveError(''); })
      .catch(() => {
        if (seq === saveSeq.current) setSaveError(
          'Your progress could not be saved — storage may be full. Tap Retry save.');
      });
  };
  const retrySave = () => {
    const seq = ++saveSeq.current;
    putProgress(progress as unknown as Record<string, unknown>)
      .then(() => { if (seq === saveSeq.current) setSaveError(''); })
      .catch(() => {
        if (seq === saveSeq.current) setSaveError(
          'Still could not save — storage may be full. Free some space, then tap Retry save.');
      });
  };
  const isLast = index === lesson.blocks.length - 1;
  const next = async () => {
    if (advancing) return;
    const forLessonId = lessonId;
    setAdvancing(true);
    try {
    player.stopGeneration(ownGen.current);
    // Finishing the vocab block introduces the lesson's new words into
    // FSRS (meaning/listening/pinyin-tone; writing only per settings).
    // Awaited (review6 #2): if card creation fails we stay on this
    // step instead of silently completing it without review cards;
    // Continue retries (ensureLessonCards is idempotent).
    if (block.type === 'vocab' && lesson.newWordIds.length) {
      try {
        await ensureLessonCards(lesson.newWordIds);
      } catch {
        if (lessonIdRef.current === forLessonId) {
          setSaveError('Review cards for the new words could not be created — '
            + 'storage may be full. Tap Continue to retry.');
        }
        return;
      }
      // Lesson changed/unmounted during the await: this advance
      // belongs to the old lesson and must not move the new one.
      if (lessonIdRef.current !== forLessonId) return;
    }
    const p = completeBlock(lesson, progress, index);
    try {
      await putProgress(p as unknown as Record<string, unknown>);
    } catch {
      if (lessonIdRef.current !== forLessonId) return;
      // Stay on this step (review5 #1): advancing would pretend the
      // progress was saved. Continue retries the same save.
      setProgress(p);
      setSaveError('Your progress could not be saved — storage may be full. Tap Continue to retry.');
      return;
    }
    if (lessonIdRef.current !== forLessonId) return;
    setSaveError('');
    setProgress(p);
    if (isLast) onExit();
    else setIndex(index + 1);
    } finally { setAdvancing(false); }
  };

  return (
    <div>
      <button class="back-btn" onClick={onExit}>← Lessons</button>
      <div class="card">
        <h2>{lesson.titleEn}</h2>
        <p class="muted">{lesson.canDoEn}</p>
        <div class="progress-bar">
          <div style={{ width: `${Math.round(((index) / lesson.blocks.length) * 100)}%` }} />
        </div>
        <p class="muted small">Step {index + 1} of {lesson.blocks.length}
          {progress.completedBlockIds.length > 0 && progress.status !== 'completed' ? ' · resumed where you left off' : ''}</p>
      </div>
      <div class="card">
        {block.titleEn && <h3 class="block-title">{block.titleEn}</h3>}
        <BlockView block={block} lesson={lesson} settings={settings} onWord={onWord} progress={progress} onProgress={patchProgress} onPlay={trackPlay} />
        {lesson.cultureNote && block.type === 'dialogue' && (
          <aside class="culture-note">
            <span class="culture-note-label">Culture note</span>
            <p>{lesson.cultureNote}</p>
          </aside>
        )}
      </div>
      {saveError && (
        <p class="feedback bad" role="alert">{saveError}{' '}
          <button class="chip-btn" onClick={retrySave}>Retry save</button>
        </p>
      )}
      <div class="player-nav">
        <button class="ghost-btn" disabled={index === 0} onClick={() => { player.stopGeneration(ownGen.current); setIndex(index - 1); }}>Back</button>
        <button class="primary-btn" disabled={advancing} onClick={next}>{isLast ? 'Finish lesson ✓' : 'Continue →'}</button>
      </div>
    </div>
  );
}
