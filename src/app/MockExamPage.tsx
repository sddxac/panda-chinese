import { useEffect, useRef, useState } from 'preact/hooks';
import { getMeta } from '../data/repositories';
import { player } from '../engine/audio';
import { applyMockMistakes, persistMockHistory } from '../engine/mock-submit';
import {
  bestAndLatest, canPlayAudio, formatClock, historyEntryFrom,
  MAX_AUDIO_PLAYS, MOCK_HISTORY_KEY, nextUnanswered, parseMockHistory,
  PASS_POINTS, scoreExam, secondsLeft, setExamGuard, TOTAL_POINTS,
  type MockAudioLine, type MockExamsFile, type MockHistoryEntry,
  type MockPaper, type MockResult, type MockSentence,
} from '../engine/mock-exam';

/** Non-interactive token text with pinyin over hanzi (exam rendering). */
function ExamText({ sentence, small = false }: { sentence: MockSentence; small?: boolean }) {
  return (
    <span class={`exam-text${small ? ' small' : ''}`}>
      {sentence.tokens.map((tok, i) => (
        <span class="exam-token" key={i}>
          <span class="exam-py">{tok.pinyin ?? '\u00a0'}</span>
          <span class="exam-zh">{tok.t}</span>
        </span>
      ))}
    </span>
  );
}

type Phase = 'list' | 'intro' | 'exam' | 'result';

/** Play listening lines in sequence (dual voices), resolving when done. */
async function playLines(
  lines: MockAudioLine[], token: number, tokenRef: { current: number },
  genRef: { current: number | null },
  onStarted?: () => void,
) {
  for (const line of lines) {
    if (tokenRef.current !== token) return;
    await new Promise<void>((resolve) => {
      let generation = -1;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        unsub();
        clearTimeout(timer);
        resolve();
      };
      const unsub = player.subscribe((s) => {
        if (generation < 0) return;
        // Finished normally, or superseded/stopped (generation moved
        // on): resolve now instead of waiting out the 30s backstop.
        if (s.generation !== generation || s.status === 'idle') done();
      });
      const timer = setTimeout(done, 30_000);
      const started = player.start({ audioId: line.audioId, zh: line.zh, onStarted });
      generation = started.generation;
      genRef.current = generation;
      started.result
        .then(() => { if (player.state.status === 'idle') done(); })
        .catch(done);
    });
  }
}

export function MockExamPage() {
  const [data, setData] = useState<MockExamsFile | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [history, setHistory] = useState<MockHistoryEntry[]>([]);
  const [phase, setPhase] = useState<Phase>('list');
  const [paper, setPaper] = useState<MockPaper | null>(null);
  const [section, setSection] = useState<'listening' | 'reading'>('listening');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [plays, setPlays] = useState<Record<string, number>>({});
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const [confirm, setConfirm] = useState<null | 'listening' | 'submit' | 'exit'>(null);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<MockResult | null>(null);
  const [historySaveFailed, setHistorySaveFailed] = useState(false);
  const [historyLoadFailed, setHistoryLoadFailed] = useState(false);
  const [mistakesSaveFailed, setMistakesSaveFailed] = useState(0);
  const playToken = useRef(0);
  // Generation this exam started (review6 #5): exam stops never
  // kill a clip another entry point started.
  const ownGen = useRef<number | null>(null);
  const stopOwn = () => player.stopGeneration(ownGen.current);
  const submittedRef = useRef(false);
  const historySeq = useRef(0);

  useEffect(() => {
    // Identity guard (review8 audit): a superseded load attempt's
    // late success/failure must not overwrite the current one,
    // and the initial history read must not overwrite history a
    // submit already persisted meanwhile.
    let alive = true;
    import('../../content/mock-exams.json')
      .then((m) => {
        if (!alive) return;
        setData((m.default ?? m) as MockExamsFile); setLoadError(false);
      })
      .catch(() => { if (alive) setLoadError(true); });
    const historyAtLoad = historySeq.current;
    getMeta(MOCK_HISTORY_KEY)
      .then((v) => {
        if (alive && historySeq.current === historyAtLoad) {
          setHistory(parseMockHistory(v) ?? []);
        }
      })
      .catch(() => { if (alive) setHistoryLoadFailed(true); });
    return () => { alive = false; playToken.current += 1; stopOwn(); };
  }, [loadAttempt]);

  // Exam-in-progress guard (Major 1): hardware back opens the quit
  // confirmation instead of navigating away; App disables the tab
  // bar while registered. Only during the exam phase.
  useEffect(() => {
    if (phase !== 'exam') return;
    setExamGuard(() => setConfirm('exit'));
    return () => setExamGuard(null);
  }, [phase]);

  const startSection = (which: 'listening' | 'reading', p: MockPaper) => {
    setSection(which);
    setIndex(which === 'listening' ? 0 : 20);
    const minutes = which === 'listening' ? p.listeningMinutes : p.readingMinutes;
    setDeadline(Date.now() + minutes * 60_000);
    setNowMs(Date.now());
    setConfirm(null);
  };

  const submit = (auto = false) => {
    if (!paper || submittedRef.current) return;
    submittedRef.current = true;
    playToken.current += 1;
    stopOwn();
    const r = scoreExam(paper, answers);
    setResult(r);
    setPhase('result');
    setConfirm(null);
    setNotice(auto ? 'Time is up — your exam was submitted automatically.' : '');
    // Persist history (meta store; travels in backups) by re-reading
    // the stored value at submit time, never overwriting malformed
    // stored history (Minor 1); a skipped save is surfaced on the
    // results page, never silent. Mistake-book feeding only records
    // studied words answered wrong — correct exam answers do not
    // clear mistakes, a lucky guess must not resolve an entry
    // (Major 2 + v0.2.2 Minor 4). Deliberately NOT rating FSRS
    // cards Again here: an exam must not consume the new-word quota.
    const entry = historyEntryFrom(r, new Date());
    setHistorySaveFailed(false);
    const seq = ++historySeq.current;
    persistMockHistory(entry)
      .then((next) => {
        if (seq !== historySeq.current) return; // newer submit owns UI
        if (next) setHistory(next);
        else setHistorySaveFailed(true);
      })
      .catch(() => {
        if (seq === historySeq.current) setHistorySaveFailed(true);
      });
    setMistakesSaveFailed(0);
    applyMockMistakes(paper, answers, r)
      .then(({ failed }) => { if (failed > 0) setMistakesSaveFailed(failed); })
      .catch(() => setMistakesSaveFailed(-1));
  };

  // Section clock + timeout transitions.
  useEffect(() => {
    if (phase !== 'exam') return;
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'exam' || !paper || deadline === 0) return;
    if (secondsLeft(deadline, nowMs) > 0) return;
    if (section === 'listening') {
      playToken.current += 1;
      stopOwn();
      setNotice('Listening time is up. Now the reading section — listening answers are locked.');
      startSection('reading', paper);
    } else {
      submit(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowMs, phase, section, deadline, paper]);

  if (!data) {
    return loadError ? (
      <div class="card">
        <h2>HSK 1 Mock Exam</h2>
        <p>Could not load the exam papers. Check your connection and try again.</p>
        <div class="player-nav">
          <a class="ghost-btn" href="#/courses">Back to courses</a>
          <button class="primary-btn" onClick={() => {
            // Some browsers cache a failed dynamic import() and
            // keep returning the same failure, so a second Retry
            // would never recover — reload the page instead.
            // (In the APK the file is local; this is web-only.)
            if (loadAttempt >= 1) location.reload();
            else setLoadAttempt((n) => n + 1);
          }}>Retry</button>
        </div>
      </div>
    ) : (
      <div class="card"><h2>HSK 1 Mock Exam</h2><p class="muted">Loading…</p></div>
    );
  }

  if (phase === 'list' || phase === 'intro') {
    const overall = bestAndLatest(history);
    return (
      <>
        <div class="card">
          <h2>HSK 1 Mock Exam · 模拟考</h2>
          <p>Three full practice papers in the HSK 3.0 Level 1 format:
            <strong> listening 20 + reading 20 = 40 questions</strong>, about
            35 minutes (listening ~12 min, reading 20 min), scored out of
            {' '}{TOTAL_POINTS} with <strong>{PASS_POINTS} to pass</strong>.
            Reading questions show pinyin over the characters, and each
            listening question can be played at most {MAX_AUDIO_PLAYS} times,
            like the real exam.</p>
          <p class="muted small">Original practice questions written for this app —
            not an official paper, and not affiliated with CTI or the HSK
            programme. One difference: the real exam uses pictures for some
            listening items; here those are text options instead.</p>
          {historyLoadFailed && (
            <p class="feedback bad" role="alert">Could not load your past attempts — storage may be unavailable. New attempts still work.</p>
          )}
          {overall.attempts > 0 && (
            <p class="muted small">Attempts: {overall.attempts} · best {overall.best?.totalScore}/{TOTAL_POINTS}
              {' '}· latest {overall.latest?.totalScore}/{TOTAL_POINTS}</p>
          )}
        </div>
        {phase === 'list' && data.papers.map((p) => {
          const h = bestAndLatest(history, p.paperId);
          return (
            <div class="card" key={p.paperId}>
              <h2>{p.titleEn}</h2>
              <p class="muted small">40 questions · listening {p.listeningMinutes} min ·
                reading {p.readingMinutes} min
                {h.attempts > 0
                  ? ` · best ${h.best?.totalScore}/${TOTAL_POINTS} · latest ${h.latest?.totalScore}/${TOTAL_POINTS} (${h.attempts} attempt${h.attempts > 1 ? 's' : ''})`
                  : ' · not attempted yet'}</p>
              <button class="primary-btn" onClick={() => { setPaper(p); setPhase('intro'); }}>
                Start {p.titleEn}
              </button>
            </div>
          );
        })}
        {phase === 'intro' && paper && (
          <div class="card">
            <h2>{paper.titleEn} — before you start</h2>
            <ul class="exam-rules">
              <li>Listening first ({paper.listeningMinutes} minutes, 20 questions), then
                reading ({paper.readingMinutes} minutes, 20 questions). You cannot go
                back to listening once reading starts.</li>
              <li>Each listening question plays at most {MAX_AUDIO_PLAYS} times.
                No transcript until you submit.</li>
              <li>You can skip, flag (🚩) and revisit questions inside a section.
                Nothing is marked right or wrong until you submit.</li>
              <li>When a section timer runs out it moves on automatically;
                reading timeout submits the exam.</li>
              <li>Wrong answers for words you have already studied are added
                to your mistake book for review.</li>
            </ul>
            <div class="player-nav">
              <button class="ghost-btn" onClick={() => setPhase('list')}>Back</button>
              <button class="primary-btn" onClick={() => {
                submittedRef.current = false;
                setAnswers({}); setFlagged(new Set()); setPlays({});
                setResult(null); setNotice(''); setHistorySaveFailed(false);
                setPhase('exam');
                startSection('listening', paper);
              }}>Begin exam</button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (!paper) return null;

  if (phase === 'result' && result) {
    return (
      <>
        <div class="card">
          <h2>{paper.titleEn} — {result.totalScore}/{TOTAL_POINTS}
            {' '}{result.passed ? '✅ Pass' : '— not yet'}</h2>
          {notice && <p class="muted small">{notice}</p>}
          {historySaveFailed && (
            <p class="muted small">This attempt couldn't be saved to history.</p>
          )}
          {mistakesSaveFailed !== 0 && (
            <p class="feedback bad" role="alert">
              {mistakesSaveFailed > 0
                ? `${mistakesSaveFailed} wrong answer(s) could not be saved to your mistake book — storage may be full.`
                : 'Wrong answers could not be saved to your mistake book — storage may be full.'}
            </p>
          )}
          <p>Listening {result.listeningScore}/100 ({result.listeningCorrect}/20) ·
            Reading {result.readingScore}/100 ({result.readingCorrect}/20) ·
            pass mark {PASS_POINTS}/{TOTAL_POINTS}.</p>
          <p class="muted small">Wrong answers for words you have studied were
            added to your mistake book.
            Review every question below; listening transcripts are now shown
            and audio can be replayed freely.</p>
          <div class="player-nav">
            <button class="ghost-btn" onClick={() => { setPhase('list'); setPaper(null); }}>
              All mock exams
            </button>
            <a class="primary-link" href="#/courses">Back to courses</a>
          </div>
        </div>
        {paper.questions.map((q, i) => {
          const mine = answers[q.id];
          return (
            <div class="card exam-review" key={q.id}>
              <div class="exam-qhead">
                <strong>Q{q.number} · {q.section}</strong>
                <span class={result.correct[i] ? 'feedback ok' : 'feedback bad'}>
                  {result.correct[i] ? '✓ correct' : mine === undefined ? '✗ unanswered' : '✗ wrong'}
                </span>
              </div>
              {q.audio && (
                <div class="exam-transcript">
                  {q.audio.map((line) => (
                    <div key={line.audioId}>
                      <span class="speaker">{line.speaker}</span>
                      <ExamText sentence={line} small />
                    </div>
                  ))}
                  <button class="chip-btn" onClick={() => {
                    const token = ++playToken.current;
                    void playLines(q.audio!, token, playToken, ownGen);
                  }}>▶ Replay audio</button>
                </div>
              )}
              {q.shown && <div><ExamText sentence={q.shown} /></div>}
              {q.statement && <div><ExamText sentence={q.statement} /></div>}
              {q.question && <div><ExamText sentence={q.question} /></div>}
              <div class="options">
                {q.options.map((opt, oi) => (
                  <div key={oi} class={`option exam-option-static${oi === q.answerIndex ? ' correct' : oi === mine ? ' wrong' : ''}`}>
                    <ExamText sentence={opt} small />
                    {oi === q.answerIndex ? ' ✓' : oi === mine ? ' ✗ your answer' : ''}
                  </div>
                ))}
              </div>
              <p class="muted small">{q.explainEn}</p>
            </div>
          );
        })}
      </>
    );
  }

  // ---- Exam phase ----
  const start = section === 'listening' ? 0 : 20;
  const end = start + 20;
  const q = paper.questions[index];
  const left = secondsLeft(deadline, nowMs);
  const answeredInSection = paper.questions.slice(start, end)
    .filter((x) => answers[x.id] !== undefined).length;
  const unansweredTotal = paper.questions
    .filter((x) => answers[x.id] === undefined).length;
  const playsUsed = plays[q.id] ?? 0;

  const goto = (i: number) => {
    playToken.current += 1;
    stopOwn();
    setPlayingId(null);
    setIndex(Math.min(end - 1, Math.max(start, i)));
  };

  return (
    <div class="card">
      <div class="exam-topbar">
        <strong>{paper.titleEn} · {section === 'listening' ? 'Listening' : 'Reading'}</strong>
        <span class={`exam-clock${left <= 60 ? ' low' : ''}`} aria-label="Time left">
          ⏱ {formatClock(left)}
        </span>
      </div>
      <p class="muted small">Question {q.number}/40 · answered {answeredInSection}/20 in this section
        {flagged.has(q.id) ? ' · 🚩 flagged' : ''}</p>
      {notice && <p class="scene">{notice}</p>}
      <p class="quiz-prompt">{q.promptEn}</p>

      {q.audio && (
        <div class="exam-audio">
          <button class="primary-btn" disabled={!canPlayAudio(playsUsed) || playingId === q.id}
            onClick={() => {
              const token = ++playToken.current;
              setPlayingId(q.id);
              // Count toward the 2-play limit only once playback
              // actually starts; a failed clip costs nothing.
              let counted = false;
              void playLines(q.audio!, token, playToken, ownGen, () => {
                if (counted) return;
                counted = true;
                setPlays((prev) => ({ ...prev, [q.id]: (prev[q.id] ?? 0) + 1 }));
              }).finally(() => { if (playToken.current === token) setPlayingId(null); });
            }}>
            {playingId === q.id ? '🔊 Playing…' : `▶ Play audio (${playsUsed}/${MAX_AUDIO_PLAYS})`}
          </button>
          <span class="muted small">Real-exam rule: at most {MAX_AUDIO_PLAYS} plays.</span>
        </div>
      )}
      {q.shown && <div class="exam-stem"><ExamText sentence={q.shown} /></div>}
      {q.statement && <div class="exam-stem"><ExamText sentence={q.statement} /></div>}
      {q.question && <div class="exam-stem"><ExamText sentence={q.question} /></div>}

      <div class="options">
        {q.options.map((opt, oi) => (
          <button key={oi} type="button"
            class={`option mock-option${answers[q.id] === oi ? ' selected' : ''}`}
            aria-pressed={answers[q.id] === oi}
            onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}>
            <span class="exam-opt-letter">{'ABC'[oi]}</span>
            <ExamText sentence={opt} small />
          </button>
        ))}
      </div>

      <div class="exam-nav">
        <button class="ghost-btn" disabled={index === start} onClick={() => goto(index - 1)}>← Prev</button>
        <button class="ghost-btn" onClick={() => setFlagged((prev) => {
          const next = new Set(prev);
          if (next.has(q.id)) next.delete(q.id); else next.add(q.id);
          return next;
        })}>{flagged.has(q.id) ? '🚩 Flagged' : 'Flag'}</button>
        <button class="ghost-btn" onClick={() => {
          const n = nextUnanswered(paper.questions, answers, start, end, index);
          if (n >= 0) goto(n);
        }}>Next unanswered</button>
        <button class="ghost-btn" disabled={index === end - 1} onClick={() => goto(index + 1)}>Next →</button>
      </div>

      <div class="exam-grid" aria-label="Question navigator">
        {paper.questions.slice(start, end).map((x, k) => (
          <button key={x.id} type="button"
            class={`exam-cell${start + k === index ? ' current' : ''}${answers[x.id] !== undefined ? ' answered' : ''}`}
            onClick={() => goto(start + k)}>
            {x.number}{flagged.has(x.id) ? '🚩' : ''}
          </button>
        ))}
      </div>

      {confirm === null && (
        <div class="player-nav">
          <button class="ghost-btn" onClick={() => setConfirm('exit')}>Quit exam</button>
          {section === 'listening' ? (
            <button class="primary-btn" onClick={() => setConfirm('listening')}>
              Finish listening →
            </button>
          ) : (
            <button class="primary-btn" onClick={() => setConfirm('submit')}>
              Submit exam
            </button>
          )}
        </div>
      )}
      {confirm === 'listening' && (
        <div class="backup-confirm">
          <p>Move to reading? Listening answers lock and cannot be changed.
            {20 - answeredInSection > 0
              ? ` ${20 - answeredInSection} listening question(s) are still unanswered.`
              : ' All listening questions are answered.'}</p>
          <div class="player-nav">
            <button class="ghost-btn" onClick={() => setConfirm(null)}>Keep listening</button>
            <button class="primary-btn" onClick={() => {
              playToken.current += 1; stopOwn(); setPlayingId(null);
              setNotice('');
              startSection('reading', paper);
            }}>Start reading</button>
          </div>
        </div>
      )}
      {confirm === 'submit' && (
        <div class="backup-confirm">
          <p>Submit the exam?
            {unansweredTotal > 0
              ? ` ${unansweredTotal} question(s) are unanswered and will score 0.`
              : ' All 40 questions are answered.'}</p>
          <div class="player-nav">
            <button class="ghost-btn" onClick={() => setConfirm(null)}>Keep answering</button>
            <button class="primary-btn" onClick={() => submit(false)}>Confirm submit</button>
          </div>
        </div>
      )}
      {confirm === 'exit' && (
        <div class="backup-confirm">
          <p>Quit without submitting? This attempt will not be saved.</p>
          <div class="player-nav">
            <button class="ghost-btn" onClick={() => setConfirm(null)}>Stay</button>
            <button class="primary-btn" onClick={() => {
              playToken.current += 1; stopOwn();
              setConfirm(null); setPhase('list'); setPaper(null);
            }}>Quit exam</button>
          </div>
        </div>
      )}
    </div>
  );
}
