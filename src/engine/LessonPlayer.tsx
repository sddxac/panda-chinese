import { useEffect, useState } from 'preact/hooks';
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


function QuizItems({ items, lessonId, settings, onWord }: {
  items: QuizItem[]; lessonId: string; settings: Settings; onWord: (id: string) => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const choose = (item: QuizItem, opt: string) => {
    if (picked[item.id]) return;
    setPicked({ ...picked, [item.id]: opt });
    if (item.dictId) {
      // Wrong: mistake book + matching card Again. Correct: advances
      // the mistake-book streak (2 in a row = 已攻克).
      recordQuizAnswer(item.dictId, opt === item.answer, {
        kind: item.kind, lessonId,
      }).catch(() => {});
    }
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
            {item.sentence && <PlayControls audioId={item.sentence.audioId} zh={item.sentence.zh} compact />}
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
          </div>
        );
      })}
    </div>
  );
}

function BlockView({ block, lesson, settings, onWord, progress, onProgress }: {
  block: Block; lesson: Lesson; settings: Settings; onWord: (id: string) => void;
  progress: LessonProgress;
  onProgress: (patch: Partial<LessonProgress>) => void;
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
              <PlayControls audioId={s.audioId} zh={s.zh} compact />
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
              <PlayControls audioId={s.audioId} zh={s.zh} compact />
            </div>
          ))}
          {block.items && <QuizItems items={block.items} lessonId={lesson.lessonId} settings={settings} onWord={onWord} />}
        </div>
      );
    case 'listening':
    case 'quiz':
      return <QuizItems items={block.items ?? []} lessonId={lesson.lessonId} settings={settings} onWord={onWord} />;
    case 'roleplay':
      return (
        <RoleplayBlock block={block} lesson={lesson} settings={settings} onWord={onWord}
          saved={progress.roleplay?.[block.id] as RoleplayState | undefined}
          onSave={(st) => onProgress({ roleplay: { ...(progress.roleplay ?? {}), [block.id]: st } })} />
      );
    case 'speaking':
      return (
        <SpeakingBlock block={block} lesson={lesson} settings={settings} onWord={onWord}
          ratings={(progress.speaking ?? {}) as Record<string, SelfRating>}
          onRate={(sid, r) => onProgress({ speaking: { ...(progress.speaking ?? {}), [sid]: r } })} />
      );
      return <p class="muted">Shadowing with recording comparison arrives in the next update.
        For now, play each dialogue line and repeat out loud.</p>;
    case 'writing':
      return (
        <WritingBlock charIds={block.charIds ?? []} haptics={settings.haptics}
          onTraced={(char, mode, errors) => {
            onProgress({
              writing: {
                ...(progress.writing ?? {}),
                [char]: { mode, errors, completedAt: new Date().toISOString() },
              },
            });
            // Only now (actual tracing done) does a writing card exist.
            ensureWritingCardsForChar(char, lesson.newWordIds).catch(() => {});
          }} />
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

export function LessonPlayer({ lessonId, settings, onWord, onExit }: Props) {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [progress, setProgress] = useState<LessonProgress | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');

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
    return () => { alive = false; player.stop(); };
  }, [lessonId]);

  if (error) return <div class="card"><p>Could not load lesson. {error}</p></div>;
  if (!lesson || !progress) return <div class="card"><p class="muted">Loading lesson…</p></div>;

  const block = lesson.blocks[index];
  const patchProgress = (patch: Partial<LessonProgress>) => {
    const p = { ...progress, ...patch, updatedAt: new Date().toISOString() };
    setProgress(p);
    // Never swallow a progress-save failure (review5 #1): keep the
    // in-memory state, warn, and offer a retry that re-saves it.
    putProgress(p as unknown as Record<string, unknown>)
      .then(() => setSaveError(''))
      .catch(() => setSaveError(
        'Your progress could not be saved — storage may be full. Tap Retry save.'));
  };
  const retrySave = () => {
    putProgress(progress as unknown as Record<string, unknown>)
      .then(() => setSaveError(''))
      .catch(() => setSaveError(
        'Still could not save — storage may be full. Free some space, then tap Retry save.'));
  };
  const isLast = index === lesson.blocks.length - 1;
  const next = async () => {
    player.stop();
    // Finishing the vocab block introduces the lesson's new words into
    // FSRS (meaning/listening/pinyin-tone; writing only per settings).
    if (block.type === 'vocab' && lesson.newWordIds.length) {
      ensureLessonCards(lesson.newWordIds).catch(() => {});
    }
    const p = completeBlock(lesson, progress, index);
    try {
      await putProgress(p as unknown as Record<string, unknown>);
    } catch {
      // Stay on this step (review5 #1): advancing would pretend the
      // progress was saved. Continue retries the same save.
      setProgress(p);
      setSaveError('Your progress could not be saved — storage may be full. Tap Continue to retry.');
      return;
    }
    setSaveError('');
    setProgress(p);
    if (isLast) onExit();
    else setIndex(index + 1);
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
        <BlockView block={block} lesson={lesson} settings={settings} onWord={onWord} progress={progress} onProgress={patchProgress} />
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
        <button class="ghost-btn" disabled={index === 0} onClick={() => { player.stop(); setIndex(index - 1); }}>Back</button>
        <button class="primary-btn" onClick={next}>{isLast ? 'Finish lesson ✓' : 'Continue →'}</button>
      </div>
    </div>
  );
}
