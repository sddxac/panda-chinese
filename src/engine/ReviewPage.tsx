import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { dictById, dictEntries, wordAudioId } from '../data/content';
import { getAllCards, getAllMistakes, getAllReviewLog, getSettings } from '../data/repositories';
import type { ReviewLogEntry } from '../data/types';
import { hapticTap } from '../platform/haptics';
import type { FsrsCard, Mistake } from '../data/types';
import { forecastDue, intervalPreview, queueFromCards, RATING_LABELS, type RatingValue } from './fsrs';
import { rateCardWithMistakes, reopenMistake } from './mistakes';
import { PlayControls } from './PlayControls';
import { player } from './audio';
import { WritingCanvas } from './WritingBlock';

const SKILL_LABEL: Record<FsrsCard['skill'], string> = {
  meaning: 'Meaning · 看汉字想意思',
  listening: 'Listening · 听音选义',
  'pinyin-tone': 'Pinyin & tone · 选拼音',
  writing: 'Writing · 写汉字',
};

/** Deterministic distractors: other words' senses / pinyin. */
function optionsFor(card: FsrsCard): string[] {
  const entry = dictById.get(card.dictId)!;
  const answer = card.skill === 'pinyin-tone' ? entry.pinyin : entry.senses[0];
  const pool = dictEntries.filter((e) => e.dictId !== card.dictId
    && (card.skill === 'pinyin-tone' ? e.pinyin !== answer : e.senses[0] !== answer));
  const seed = [...card.cardId].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  const picks: string[] = [];
  for (let i = 0; picks.length < 3 && i < pool.length; i++) {
    const e = pool[(seed + i * 37) % pool.length];
    const v = card.skill === 'pinyin-tone' ? e.pinyin : e.senses[0];
    if (!picks.includes(v)) picks.push(v);
  }
  const all = [...picks, answer];
  return all.sort((a, b) => ((seed + a.length * 13) % 7) - ((seed + b.length * 13) % 7));
}

export function ReviewPage({ onWord }: { onWord: (dictId: string) => void }) {
  const [queue, setQueue] = useState<FsrsCard[] | null>(null);
  const [total, setTotal] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [wordVoice, setWordVoice] = useState<'female' | 'male'>('female');
  const [picked, setPicked] = useState<string | null>(null);
  const [written, setWritten] = useState<Set<string>>(new Set());
  const [forecast, setForecast] = useState<{ date: string; count: number }[]>([]);
  const [meta, setMeta] = useState({ due: 0, newAllowance: 0, newAvailable: 0 });
  const [submitting, setSubmitting] = useState(false);
  const [rateError, setRateError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [hapticsOn, setHapticsOn] = useState(true);
  // Synchronous re-entry lock (M3): set before any await, so a fast
  // double-tap cannot start a second rating for the same card.
  const rateLock = useRef(false);
  // Generation of the clip started from this page (review6 #5):
  // rating/unmount stops only that, never a newer clip another
  // entry point (e.g. dictionary popup) started meanwhile.
  const ownGen = useRef<number | null>(null);
  const requeues = useMemo(() => new Map<string, number>(), []);

  const loadSeq = useRef(0);
  const load = async () => {
    const seq = ++loadSeq.current;
    const [cards, settings, log] = await Promise.all([
      getAllCards(), getSettings(), getAllReviewLog(),
    ]);
    // Stale load (review8 audit): a retry/newer load superseded
    // this one; applying it would resurrect an old queue.
    if (seq !== loadSeq.current) return;
    const now = new Date();
    setWordVoice(settings.wordVoice);
    setHapticsOn(settings.haptics);
    const q = queueFromCards(cards, now, settings.dailyNewWords, log as ReviewLogEntry[]);
    setQueue(q.queue);
    setTotal(q.queue.length);
    setDoneCount(0);
    setMeta({ due: q.dueCount, newAllowance: q.newAllowance, newAvailable: q.newAvailable });
    setForecast(forecastDue(cards, now, 7));
  };
  // Load failure is NOT an empty queue (review5 #1): show the error
  // with a retry instead of a false "Nothing due".
  const loadWithError = () => {
    setLoadError('');
    const seq = loadSeq.current + 1;
    load().catch((e) => {
      if (seq === loadSeq.current) setLoadError(
        `Could not load your review queue (${String(e)}). Your data is still on this device.`);
    });
  };
  useEffect(() => { loadWithError(); }, []);
  // Leaving the review page stops ITS audio (review5 #5, review6 #5).
  useEffect(() => () => { player.stopGeneration(ownGen.current); }, []);

  const card = queue?.[0];
  const entry = card ? dictById.get(card.dictId) : undefined;
  const options = useMemo(
    () => (card && (card.skill === 'listening' || card.skill === 'pinyin-tone') ? optionsFor(card) : []),
    [card?.cardId],
  );
  const answer = entry ? (card?.skill === 'pinyin-tone' ? entry.pinyin : entry.senses[0]) : '';

  const rate = async (rating: RatingValue) => {
    if (!card || rateLock.current) return; // double-tap guard (M3)
    // Stop this page's clip before moving on (review5 #5); bound to
    // the generation this page started, so a newer clip (e.g. from
    // the dictionary popup, even of the same word) is never killed.
    player.stopGeneration(ownGen.current);
    rateLock.current = true;
    setSubmitting(true);
    setRateError('');
    try {
      const updated = await rateCardWithMistakes(card.cardId, rating);
      setRevealed(false); setPicked(null); setWritten(new Set());
      setDoneCount((n) => n + 1);
      const rest = (queue ?? []).slice(1);
      // Learning/relearning cards come back at the end of this session
      // (learn-ahead, max 2 requeues) instead of waiting for their minute step.
      const n = requeues.get(card.cardId) ?? 0;
      if ((updated.state === 1 || updated.state === 3) && n < 2) {
        requeues.set(card.cardId, n + 1);
        rest.push(updated);
        setTotal((t) => t + 1);
      }
      setQueue(rest);
      if (rest.length === 0) {
        // Today's queue fully cleared: one gentle tap (M2 spec).
        hapticTap(hapticsOn);
        const seq = loadSeq.current;
        const cards = await getAllCards();
        if (seq === loadSeq.current) {
          setForecast(forecastDue(cards, new Date(), 7));
        }
      }
    } catch (e) {
      // Explicit failure: keep the card on screen so the learner can
      // retry; nothing was recorded (atomic transaction, M3).
      setRateError(`Could not save that rating (${String(e)}). Tap again to retry.`);
    } finally {
      rateLock.current = false;
      setSubmitting(false);
    }
  };

  const choose = (opt: string) => {
    if (picked) return;
    setPicked(opt);
    setRevealed(true);
    // Wrong choice = Again automatically (button below confirms after
    // the learner has seen the correct answer).
  };

  if (queue === null) {
    return loadError ? (
      <div class="card">
        <p class="feedback bad" role="alert">{loadError}</p>
        <button class="primary-btn" onClick={loadWithError}>Retry</button>
      </div>
    ) : <div class="card"><p class="muted">Loading review…</p></div>;
  }

  return (
    <>
      <div class="card">
        <h2>Review · 复习</h2>
        <p class="muted small">{meta.due} due · up to {meta.newAllowance} new words today
          ({meta.newAvailable} waiting) · forecast: {forecast.map((f) => f.count).join(' / ')} (today + 6 days)</p>
        {total > 0 && (
          <>
            <div class="progress-bar" aria-label="Review progress">
              <div style={{ width: `${Math.round((doneCount / total) * 100)}%` }} />
            </div>
            <p class="muted small">{queue.length} card{queue.length === 1 ? '' : 's'} left
              {' '}· {doneCount} done</p>
          </>
        )}
        {!card && (
          <p>{total > 0
            ? '🎉 Session complete. Come back tomorrow — FSRS has scheduled the next round.'
            : 'Nothing due right now. Learn a lesson or ★ save words, and they will appear here.'}</p>
        )}
        {card && entry && (
          <div class="review-card" key={card.cardId + doneCount}>
            <div class="muted small">{SKILL_LABEL[card.skill]}{card.state === 0 ? ' · new' : ''}</div>
            {card.skill === 'meaning' && (
              <>
                <div class="review-hanzi">{entry.hanzi}</div>
                {!revealed
                  ? <button class="primary-btn wide" onClick={() => setRevealed(true)}>Show answer</button>
                  : <div class="review-answer"><strong>{entry.pinyin}</strong> — {entry.senses.join('; ')}</div>}
              </>
            )}
            {card.skill === 'listening' && (
              <>
                <div class="review-listen">
                  <PlayControls audioId={wordAudioId(entry, wordVoice)} zh={entry.hanzi}
                    onPlay={(g) => { ownGen.current = g; }} />
                  <span class="muted small">Listen, then choose the meaning.</span>
                </div>
                <div class="options">
                  {options.map((opt) => (
                    <button key={opt} type="button" disabled={!!picked}
                      class={`option ${picked ? (opt === answer ? 'correct' : opt === picked ? 'wrong' : '') : ''}`}
                      onClick={() => choose(opt)}>{opt}</button>
                  ))}
                </div>
                {revealed && <div class="review-answer">{entry.hanzi} · {entry.pinyin}</div>}
              </>
            )}
            {card.skill === 'pinyin-tone' && (
              <>
                <div class="review-hanzi">{entry.hanzi}</div>
                <p class="muted small">Which pinyin (with tones) is correct?</p>
                <div class="options">
                  {options.map((opt) => (
                    <button key={opt} type="button" disabled={!!picked}
                      class={`option ${picked ? (opt === answer ? 'correct' : opt === picked ? 'wrong' : '') : ''}`}
                      onClick={() => choose(opt)}>{opt}</button>
                  ))}
                </div>
                {revealed && <div class="review-answer">{entry.senses.join('; ')}</div>}
              </>
            )}
            {card.skill === 'writing' && (
              <>
                <p class="muted small">Write {entry.characters.length > 1 ? 'each character of ' : ''}
                  “{entry.pinyin}” ({entry.senses[0]}) from memory.</p>
                {entry.characters.map((ch) => (
                  <WritingCanvas key={ch} char={ch} initialMode="recall" haptics={hapticsOn}
                    promptEn={`${entry.pinyin} — ${entry.senses[0]}`}
                    onComplete={(c) => setWritten(new Set([...written, c]))} />
                ))}
                {written.size >= entry.characters.length
                  ? <div class="review-answer">✓ {entry.hanzi} · {entry.pinyin}</div>
                  : <button class="ghost-btn wide" disabled={submitting} onClick={() => void rate(1)}>Give up — show me later (Again)</button>}
              </>
            )}
            {picked && picked !== answer && (
              <button class="primary-btn wide" disabled={submitting} onClick={() => void rate(1)}>
                ✗ Not quite — this comes back soon (Again). Continue →
              </button>
            )}
            {revealed && !(picked && picked !== answer) && card.skill !== 'writing' && (
              <div class="rating-row">
                {([1, 2, 3, 4] as RatingValue[]).map((r) => (
                  <button key={r} type="button" class={`rating-btn r${r}`} disabled={submitting} onClick={() => void rate(r)}>
                    {RATING_LABELS[r]}<span>{intervalPreview(card, r, new Date())}</span>
                  </button>
                ))}
              </div>
            )}
            {card.skill === 'writing' && written.size >= entry.characters.length && (
              <div class="rating-row">
                {([1, 2, 3, 4] as RatingValue[]).map((r) => (
                  <button key={r} type="button" class={`rating-btn r${r}`} disabled={submitting} onClick={() => void rate(r)}>
                    {RATING_LABELS[r]}<span>{intervalPreview(card, r, new Date())}</span>
                  </button>
                ))}
              </div>
            )}
            {rateError && <p class="feedback bad" role="alert">{rateError}</p>}
            <button class="back-btn" onClick={() => onWord(card.dictId)}>Look up {entry.hanzi} in dictionary</button>
          </div>
        )}
      </div>
      <MistakesCard onWord={onWord} />
    </>
  );
}

export function MistakesCard({ onWord }: { onWord: (dictId: string) => void }) {
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState('');
  const loadSeq = useRef(0);
  const load = () => {
    const seq = ++loadSeq.current;
    return getAllMistakes()
      .then((rows) => {
        if (seq === loadSeq.current) {
          setLoadError(false);
          setMistakes((rows as Mistake[]).sort((a, b) => b.lastAt.localeCompare(a.lastAt)));
        }
      })
      .catch(() => { if (seq === loadSeq.current) setLoadError(true); });
  };
  const moveBack = (m: Mistake) => {
    setSaveError('');
    void reopenMistake(m).then(load).catch(() => {
      // Row stays mastered; say so instead of swallowing (review9 P2).
      setSaveError('Could not move that word back — storage may be full. Tap Move back to retry.');
    });
  };
  useEffect(() => { load(); }, []);
  const open = mistakes.filter((m) => !m.resolved);
  const resolved = mistakes.filter((m) => m.resolved);
  const row = (m: Mistake) => {
    const e = dictById.get(m.dictId);
    if (!e) return null;
    return (
      <div class="mistake-row" key={m.mistakeId}>
        <button class="vocab-row grow" onClick={() => onWord(m.dictId)}>
          <span class="vocab-hanzi">{e.hanzi}</span>
          <span class="vocab-py">{e.pinyin}</span>
          <span class="vocab-en">{e.senses[0]} · missed ×{m.count}
            {!m.resolved && m.correctStreak > 0 ? ` · ${m.correctStreak}/2 correct` : ''}</span>
        </button>
        {m.resolved && (
          <button class="chip-btn" onClick={() => moveBack(m)}>Move back</button>
        )}
      </div>
    );
  };
  return (
    <div class="card">
      <h2>Mistake book · 错词本</h2>
      <p class="muted small">Wrong answers land here automatically. Two correct in a row moves a word to 已攻克.</p>
      {loadError && (
        <p class="feedback bad" role="alert">Could not load your mistake book — storage may be unavailable.{' '}
          <button class="chip-btn" onClick={() => void load()}>Retry</button></p>
      )}
      {saveError && <p class="feedback bad" role="alert">{saveError}</p>}
      <h3 class="block-title">未攻克 · Still learning ({open.length})</h3>
      {open.length === 0 && <p class="muted">Nothing here — nice.</p>}
      {open.map(row)}
      <h3 class="block-title">已攻克 · Mastered ({resolved.length})</h3>
      {resolved.length === 0 && <p class="muted">Words you fix twice in a row will appear here.</p>}
      {resolved.map(row)}
    </div>
  );
}
