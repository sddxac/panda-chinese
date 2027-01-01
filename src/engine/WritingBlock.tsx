import { useEffect, useRef, useState } from 'preact/hooks';
import { charByChar, loadStrokeData } from '../data/content';
import type { StrokeData } from '../data/types';
import { hapticTap } from '../platform/haptics';
import {
  applyStrokeResult, freshWritingSession, judgeStrokeInContext, STROKE_FEEDBACK_EN,
  type Pt, type WritingSession,
} from './writing';

export type WritingMode = 'watch' | 'trace' | 'recall';

/**
 * 米字格 writing canvas for one character: watch the stroke order,
 * trace over a ghost, or recall from pinyin+meaning only. Judging is
 * lenient (order + rough direction/start/end, see writing.ts); after 2
 * consecutive errors the next stroke flashes as a hint.
 */
export function WritingCanvas({ char, promptEn, initialMode = 'trace', onComplete, haptics = true }: {
  char: string;
  promptEn?: string;
  initialMode?: WritingMode;
  onComplete?: (char: string, mode: 'trace' | 'recall', errors: number) => void;
  /** Gentle tap when the last stroke lands (M2 spec, setting-gated). */
  haptics?: boolean;
}) {
  const [data, setData] = useState<StrokeData | null>(null);
  const [mode, setMode] = useState<WritingMode>(initialMode);
  const [session, setSession] = useState<WritingSession>(freshWritingSession());
  const [feedback, setFeedback] = useState('');
  const [watchIndex, setWatchIndex] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [drawing, setDrawing] = useState<Pt[]>([]); // screen coords (1024 box)
  const svgRef = useRef<SVGSVGElement>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    loadStrokeData().then((m) => { if (alive) setData(m.get(char) ?? null); })
      .catch(() => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [char, attempt]);

  useEffect(() => {
    setSession(freshWritingSession());
    setFeedback('');
    setDrawing([]);
    completedRef.current = false;
    setWatchIndex(0);
  }, [char, mode]);

  useEffect(() => {
    if (mode !== 'watch' || !data) return;
    setWatchIndex(0);
    const t = setInterval(() => {
      setWatchIndex((i) => {
        if (i >= data.strokes.length) { clearInterval(t); return i; }
        return i + 1;
      });
    }, 750);
    return () => clearInterval(t);
  }, [mode, data, char]);

  if (!data) return loadError ? (
    <p class="feedback bad" role="alert">Could not load stroke data.{' '}
      <button class="chip-btn" onClick={() => { setLoadError(false); setAttempt((n) => n + 1); }}>Retry</button></p>
  ) : <p class="muted">Loading stroke data…</p>;
  const strokeCount = data.strokes.length;
  const info = charByChar.get(char);

  const toBox = (e: PointerEvent): Pt => {
    const rect = svgRef.current!.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) / rect.width) * 1024,
      ((e.clientY - rect.top) / rect.height) * 1024,
    ];
  };
  // Screen box -> Make Me a Hanzi data coords (y flipped, 900 baseline).
  const toData = (p: Pt): Pt => [p[0], 900 - p[1]];

  const onDown = (e: PointerEvent) => {
    if (mode === 'watch' || session.completed) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrawing([toBox(e)]);
  };
  const onMove = (e: PointerEvent) => {
    if (!drawing.length) return;
    const p = toBox(e);
    const last = drawing[drawing.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 6) return;
    setDrawing([...drawing, p]);
  };
  const onUp = () => {
    if (!drawing.length || mode === 'watch') return;
    const user = drawing.map(toData);
    setDrawing([]);
    const verdict = judgeStrokeInContext(user, data.medians as Pt[][], session.strokeIndex);
    const next = applyStrokeResult(session, verdict.ok, strokeCount);
    setSession(next);
    setFeedback(verdict.ok
      ? (next.completed ? `✓ ${char} complete — nice writing!` : STROKE_FEEDBACK_EN.ok)
      : `${STROKE_FEEDBACK_EN[verdict.reason]}${next.hintVisible ? ' Watch the flashing stroke.' : ''}`);
    if (next.completed && !completedRef.current) {
      completedRef.current = true;
      hapticTap(haptics);
      onComplete?.(char, mode === 'recall' ? 'recall' : 'trace', next.totalErrors);
    }
  };

  const doneStrokes = mode === 'watch' ? watchIndex : session.strokeIndex;
  return (
    <div class="writing">
      <div class="writing-head">
        <div>
          {mode === 'recall'
            ? <span class="writing-prompt">{promptEn ?? `${info?.pinyin?.[0] ?? ''} ${info?.meaningHint ?? ''}`}</span>
            : <span class="writing-char">{char}</span>}
          <span class="muted small"> {info?.pinyin?.[0]} · {strokeCount} strokes
            {mode !== 'watch' && !session.completed ? ` · stroke ${session.strokeIndex + 1} of ${strokeCount}` : ''}</span>
        </div>
        <div class="mode-tabs" role="tablist" aria-label="Writing mode">
          {(['watch', 'trace', 'recall'] as WritingMode[]).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m}
              class={`chip-btn ${mode === m ? 'on' : ''}`} onClick={() => setMode(m)}>
              {m === 'watch' ? '▶ Watch' : m === 'trace' ? 'Trace' : 'Recall'}
            </button>
          ))}
        </div>
      </div>
      <svg ref={svgRef} class="mi-grid" viewBox="0 0 1024 1024" role="img"
        aria-label={`Writing practice for ${char}`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrawing([])}>
        <rect x="6" y="6" width="1012" height="1012" class="grid-border" />
        <line x1="512" y1="6" x2="512" y2="1018" class="grid-line" />
        <line x1="6" y1="512" x2="1018" y2="512" class="grid-line" />
        <line x1="6" y1="6" x2="1018" y2="1018" class="grid-diag" />
        <line x1="1018" y1="6" x2="6" y2="1018" class="grid-diag" />
        <g transform="scale(1,-1) translate(0,-900)">
          {data.strokes.map((d, i) => {
            const isDone = i < doneStrokes;
            const isHint = mode !== 'watch' && session.hintVisible && i === session.strokeIndex;
            const isGhost = mode === 'trace' && !isDone;
            if (!isDone && !isHint && !isGhost) return null;
            return <path key={i} d={d}
              class={isDone ? 'stroke-done' : isHint ? 'stroke-hint' : 'stroke-ghost'} />;
          })}
        </g>
        {drawing.length > 1 && (
          <polyline class="user-stroke" fill="none"
            points={drawing.map((p) => p.join(',')).join(' ')} />
        )}
      </svg>
      {feedback && <p class={`feedback ${feedback.startsWith('✓') ? 'ok' : 'bad'}`}>{feedback}</p>}
      <div class="writing-actions">
        {mode === 'watch'
          ? <button type="button" class="chip-btn" onClick={() => setWatchIndex(0)}>↻ Replay</button>
          : <button type="button" class="chip-btn"
              onClick={() => { setSession(freshWritingSession()); setFeedback(''); completedRef.current = false; }}>
              ↻ Start over</button>}
        <span class="muted small">Order and direction matter — wobbly lines are fine.</span>
      </div>
    </div>
  );
}

/** Lesson writing block: practise each character in turn. */
export function WritingBlock({ charIds, onTraced, haptics = true }: {
  charIds: string[];
  onTraced: (char: string, mode: 'trace' | 'recall', errors: number) => void;
  haptics?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<Set<string>>(new Set());
  const char = charIds[index];
  if (!char) return <p class="muted">No writing characters in this lesson.</p>;
  return (
    <div>
      <div class="char-picker">
        {charIds.map((c, i) => (
          <button key={c} type="button" class={`chip-btn ${i === index ? 'on' : ''}`}
            onClick={() => setIndex(i)}>{c}{done.has(c) ? ' ✓' : ''}</button>
        ))}
      </div>
      <WritingCanvas key={char} char={char} initialMode="trace" haptics={haptics}
        onComplete={(c, mode, errors) => {
          setDone(new Set([...done, c]));
          onTraced(c, mode, errors);
        }} />
      <p class="muted small">Writing is optional practice — it never blocks speaking progress.
        Finishing a character adds it to your writing review.</p>
    </div>
  );
}
