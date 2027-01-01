import { useEffect, useRef, useState } from 'preact/hooks';
import type { Sentence } from '../data/types';
import { PlayControls } from './PlayControls';
import { Recorder, type RecorderState } from './recorder';
import { recognize } from './asr';
import { putRecording } from '../data/repositories';
import { getBridge } from '../platform/bridge';

export type SelfRating = 'again' | 'close' | 'good' | 'skipped';

/**
 * Shadowing loop: play original -> record -> play mine -> compare ->
 * self-rate or skip. ASR is unavailable in V1 (recognize() says so);
 * permission denial shows a clear message and the skip path, never
 * blocking progress.
 */
export function RecordCompare({ sentence, lessonId, onDone, onPlay }: {
  sentence: Sentence;
  lessonId: string;
  onDone?: (rating: SelfRating, recorded: boolean) => void;
  onPlay?: (generation: number) => void;
}) {
  const recordingId = `${lessonId}:${sentence.id}`;
  const recorderRef = useRef<Recorder>();
  if (!recorderRef.current) recorderRef.current = new Recorder(recordingId);
  const recorder = recorderRef.current;
  const [state, setState] = useState<RecorderState>(recorder.state);
  // M5: a different sentence invalidates the old recording's playback.
  useEffect(() => { recorder.setRecordingId(recordingId); }, [recordingId]);
  // M6: subscribe to async native state (started/denied/stopped).
  useEffect(() => recorder.subscribe(setState), [recorder]);
  // M4: unmount stops recording, cancels pending permission, frees mic.
  useEffect(() => () => recorder.dispose(), [recorder]);
  const [rating, setRating] = useState<SelfRating | null>(null);
  const [asrNote, setAsrNote] = useState('');
  const [saveError, setSaveError] = useState('');

  const start = async () => setState(await recorder.start());
  const stop = async () => {
    const forRecordingId = recordingId;
    const rec = await recorder.stop();
    setState(recorder.state);
    // Identity guard (review8 audit): only persist/note results
    // that belong to the sentence still on screen.
    if (rec?.blob && rec.recordingId === forRecordingId) {
      putRecording({
        recordingId: `${forRecordingId}:${Date.now()}`,
        lessonId, sentenceId: sentence.id, blob: rec.blob,
        durationMs: rec.durationMs, createdAt: new Date().toISOString(),
      }).then(() => setSaveError('')).catch(() => {
        if (recorder.id === forRecordingId) {
          setSaveError('Your recording could not be saved for later — storage may be full. You can still play it back now.');
        }
      });
    }
    const asr = await recognize();
    if (asr.status === 'unavailable'
      && recorder.id === forRecordingId) setAsrNote(asr.reason);
  };
  const rate = (r: SelfRating) => {
    setRating(r);
    onDone?.(r, state === 'ready');
  };

  return (
    <div class="record-compare">
      <div class="rc-row">
        <span class="rc-label">Original</span>
        <PlayControls audioId={sentence.audioId} zh={sentence.zh} onPlay={onPlay} />
      </div>
      <div class="rc-row">
        <span class="rc-label">You</span>
        {state === 'recording' ? (
          <button class="chip-btn rec on" onClick={stop}>■ Stop recording</button>
        ) : (
          <button class="chip-btn rec" disabled={state === 'starting'} onClick={start}>
            {state === 'starting' ? 'Starting…' : '● Record'}
          </button>
        )}
        {state === 'ready' && (
          <button class="chip-btn" onClick={() => recorder.playMine()}>▶ My recording</button>
        )}
      </div>
      {state === 'recording' && <p class="muted small">Recording… speak now, then tap Stop.</p>}
      {state === 'denied' && (
        <p class="feedback bad">Microphone permission was denied. Tap Record to try
          again, or skip recording — it never blocks the lesson.</p>
      )}
      {state === 'denied-permanent' && (
        <div class="feedback bad">
          <p>Microphone access is turned off for PandaDuo, so recording
            cannot start. To enable it: open your system Settings → Apps →
            PandaDuo → Permissions → Microphone → Allow, then come back.
            Or just skip — self-rating and the rest of the lesson still work.</p>
          {getBridge()?.openAppSettings && (
            <button class="chip-btn" onClick={() => getBridge()?.openAppSettings?.()}>
              Open app settings
            </button>
          )}
        </div>
      )}
      {state === 'unavailable' && (
        <p class="feedback bad">Recording is not available on this device/browser.
          Repeat out loud and rate yourself, or skip.</p>
      )}
      {state === 'error' && (
        <p class="feedback bad">Recording hit a problem. Try again, or skip for now.</p>
      )}
      {asrNote && state === 'ready' && <p class="muted small">{asrNote}</p>}
      {saveError && <p class="feedback bad" role="alert">{saveError}</p>}
      <div class="rc-row">
        <span class="rc-label">Self-rate</span>
        {(['again', 'close', 'good'] as SelfRating[]).map((r) => (
          <button key={r} class={`chip-btn ${rating === r ? 'on' : ''}`}
            onClick={() => rate(r)}>
            {r === 'again' ? '↻ Again' : r === 'close' ? 'Close' : '✓ Good'}
          </button>
        ))}
        <button class={`chip-btn ${rating === 'skipped' ? 'on' : ''}`}
          onClick={() => rate('skipped')}>Skip</button>
      </div>
      {rating && <p class="feedback ok">
        {rating === 'skipped' ? 'Skipped — you can come back any time.' : 'Saved. Keep going!'}
      </p>}
    </div>
  );
}
