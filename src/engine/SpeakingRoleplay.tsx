import { useEffect, useState } from 'preact/hooks';
import type { Block, Lesson, Sentence, Settings } from '../data/types';
import { TokenText } from './TokenText';
import { PlayControls } from './PlayControls';
import { RecordCompare, type SelfRating } from './RecordCompare';
import {
  advanceFromNpc, chooseResponse, currentNode, finishShadow,
  initRoleplay, roleplaySummary, shadowSentence, type RoleplayState,
} from './roleplay';
import { player } from './audio';

/** Resolve speaking sentenceIds against the lesson's dialogue lines. */
export function speakingSentences(lesson: Lesson, block: Block): Sentence[] {
  const byId = new Map<string, Sentence>();
  for (const b of lesson.blocks) {
    for (const s of b.sentences ?? []) byId.set(s.id, s);
    for (const s of b.examples ?? []) byId.set(s.id, s);
  }
  return (block.sentenceIds ?? [])
    .map((id) => byId.get(id)).filter((s): s is Sentence => !!s);
}

export function SpeakingBlock({ block, lesson, settings, onWord, ratings, onRate, onPlay }: {
  block: Block; lesson: Lesson; settings: Settings;
  onWord: (id: string) => void;
  ratings: Record<string, SelfRating>;
  onRate: (sentenceId: string, rating: SelfRating) => void;
  onPlay?: (generation: number) => void;
}) {
  const sentences = speakingSentences(lesson, block);
  return (
    <div>
      <p class="muted">Shadow each line: listen, record yourself, compare, self-rate.
        Skipping is always fine.</p>
      {sentences.map((s) => (
        <div class="bubble" key={s.id}>
          {s.speaker && <div class="speaker">{s.speaker}</div>}
          <TokenText sentence={s} pinyinMode={settings.pinyinMode} onWord={onWord} />
          <RecordCompare sentence={s} lessonId={lesson.lessonId} onPlay={onPlay}
            onDone={(r) => onRate(s.id, r)} />
          {ratings[s.id] && <p class="muted small">Last rating: {ratings[s.id]}</p>}
        </div>
      ))}
    </div>
  );
}

export function RoleplayBlock({ block, lesson, settings, onWord, saved, onSave, onPlay }: {
  block: Block; lesson: Lesson; settings: Settings;
  onWord: (id: string) => void;
  saved?: RoleplayState;
  onSave: (state: RoleplayState) => void;
  onPlay?: (generation: number) => void;
}) {
  const [state, setState] = useState<RoleplayState>(() => saved ?? initRoleplay(block));
  // Generation of the NPC auto-play clip, handed to the visible
  // PlayControls so it shows Stop / retunes (review7 #4).
  const [autoGen, setAutoGen] = useState<number | null>(null);
  const node = currentNode(block, state);
  const update = (s: RoleplayState) => { setState(s); onSave(s); };

  // Auto-play each NPC line once when it appears (replay/0.75x remain).
  useEffect(() => {
    if (state.phase === 'npc' && node?.sentence) {
      // Start FIRST, then notify (review7 P2): wrapping the start
      // call in the optional callback's argument skipped playback
      // entirely when that callback was absent.
      const { generation } = player.start(
        { audioId: node.sentence.audioId, zh: node.sentence.zh, rate: 1 });
      setAutoGen(generation);
      onPlay?.(generation);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.nodeId, state.phase]);

  if (state.phase === 'done' || !node) {
    return (
      <div>
        {block.sceneEn && <p class="scene">{block.sceneEn}</p>}
        <p class="feedback ok">✓ Roleplay complete.</p>
        {node?.summaryEn && <p class="explain">{node.summaryEn}</p>}
        <p class="muted">{roleplaySummary(block, state)}</p>
        <button class="ghost-btn" onClick={() => update(initRoleplay(block))}>
          ↻ Play again</button>
      </div>
    );
  }

  const shadow = state.phase === 'shadow' ? shadowSentence(block, state) : undefined;
  return (
    <div>
      {block.sceneEn && <p class="scene">{block.sceneEn}</p>}
      {state.phase === 'npc' && node.sentence && (
        <div class="bubble">
          <div class="speaker">{node.sentence.speaker ?? 'Partner'}</div>
          <TokenText sentence={node.sentence} pinyinMode={settings.pinyinMode} onWord={onWord} />
          <PlayControls key={state.nodeId} audioId={node.sentence.audioId}
            zh={node.sentence.zh} onPlay={onPlay} adoptGeneration={autoGen} />
          <div class="rc-row">
            <button class="primary-btn" onClick={() => update(advanceFromNpc(block, state))}>
              Your turn →</button>
          </div>
        </div>
      )}
      {state.phase === 'choose' && (
        <div>
          <p class="quiz-prompt">{node.promptEn ?? 'What do you say?'}</p>
          <div class="options">
            {(node.choices ?? []).map((c) => (
              <button key={c.id} type="button"
                class={`option ${state.lastWrongChoiceId === c.id ? 'wrong' : ''}`}
                onClick={() => update(chooseResponse(block, state, c.id).state)}>
                <TokenText sentence={c.sentence} pinyinMode={settings.pinyinMode}
                  onWord={onWord} showEnglish={false} />
              </button>
            ))}
          </div>
          {state.feedbackEn && state.lastWrongChoiceId && (
            <p class="feedback bad">✗ {state.feedbackEn} Try again.</p>
          )}
        </div>
      )}
      {state.phase === 'shadow' && shadow && (
        <div class="bubble me">
          <div class="speaker">You</div>
          <TokenText sentence={shadow} pinyinMode={settings.pinyinMode} onWord={onWord} />
          {state.feedbackEn && <p class="feedback ok">✓ {state.feedbackEn}</p>}
          <p class="muted small">Now say it yourself — record and compare, or skip.</p>
          <RecordCompare sentence={shadow} lessonId={lesson.lessonId} onPlay={onPlay}
            onDone={(rating, recorded) =>
              update(finishShadow(block, state, recorded && rating !== 'skipped'))} />
        </div>
      )}
    </div>
  );
}
