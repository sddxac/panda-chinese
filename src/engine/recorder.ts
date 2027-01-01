/**
 * Recording abstraction (M1.2, lifecycle hardened in review M4-M6):
 * Web MediaRecorder, or the native bridge (startRecord/stopRecord/
 * playRecording) inside the APK where WebView getUserMedia is
 * unreliable. Permission denial is a first-class state the UI shows
 * with a skip path -- it never blocks lesson progress.
 *
 * M4: dispose() (component unmount / page leave) stops recording,
 * cancels a pending permission request and releases the mic.
 * M5: every recording is keyed by recordingId (lesson:sentence), so
 * playing sentence A can never return sentence B's audio; switching
 * sentence invalidates the previous recording's playback state.
 * M6: native start success/failure is explicit (__recStarted /
 * __recError); permanent permission denial is its own state so the
 * UI can guide the learner to system settings.
 */
import { getBridge, nextRequestId, type BridgeCallbacks } from '../platform/bridge';

export type RecorderState =
  | 'idle' | 'starting' | 'recording' | 'ready'
  | 'denied' | 'denied-permanent' | 'unavailable' | 'error';

export interface Recording {
  recordingId: string;
  blob?: Blob;
  url?: string;          // object URL (web) for playback comparison
  durationMs?: number;
  native?: boolean;      // stored natively; play via bridge.playRecording
}

/** Pure transition helper (unit-tested): denial/unavailable are sticky
 *  until an explicit retry, everything else can return to idle. */
export function recorderTransition(
  state: RecorderState,
  event: 'start' | 'started' | 'stopped' | 'denied' | 'denied-permanent'
    | 'unavailable' | 'error' | 'reset',
): RecorderState {
  switch (event) {
    case 'start': return state === 'recording' ? 'recording' : 'starting';
    case 'started': return 'recording';
    case 'stopped': return state === 'recording' || state === 'starting' ? 'ready' : state;
    case 'denied': return 'denied';
    case 'denied-permanent': return 'denied-permanent';
    case 'unavailable': return 'unavailable';
    case 'error': return 'error';
    case 'reset': return 'idle';
  }
}

/**
 * Native callback dispatch (second-review M5 regression): callbacks
 * are routed by requestId through ONE installed dispatcher instead
 * of each Recorder overwriting the global __recStarted/__recError,
 * which left the first of two RecordCompare instances stuck in
 * 'starting' forever. A single native owner is tracked: a new
 * start() explicitly ends/resets the previous owner's request.
 */
interface NativeRecHandlers {
  started: () => void;
  error: (reason: string) => void;
  done: (ok: boolean, durationMs?: number) => void;
  stopped: (reason: string) => void;
}
const nativePending = new Map<string, NativeRecHandlers>();
/** Native own-recording playback ids (review8 audit): playMine
 *  must know when ITS playback finished/was replaced, or a later
 *  clearRecording() would stopAudio() an unrelated newer clip. */
const nativePlayPending = new Map<string, () => void>();
let nativeOwner: Recorder | null = null;
let dispatchersInstalled = false;

function installDispatchers() {
  if (dispatchersInstalled) return;
  dispatchersInstalled = true;
  const w = globalThis as BridgeCallbacks;
  w.__recStarted = (id) => nativePending.get(id)?.started();
  w.__recError = (id, reason) => {
    const h = nativePending.get(id);
    nativePending.delete(id);
    h?.error(reason);
  };
  w.__recDone = (ok, id, durationMs) => {
    const h = nativePending.get(id);
    nativePending.delete(id);
    h?.done(ok, durationMs);
  };
  const prevClipDone = w.__clipDone;
  w.__clipDone = (ok, requestId) => {
    const done = nativePlayPending.get(requestId);
    if (done) {
      nativePlayPending.delete(requestId);
      done();
      return; // own-recording playback: not the AudioPlayer's clip
    }
    prevClipDone?.(ok, requestId);
  };
  w.__recStopped = (reason, requestId) => {
    if (requestId) {
      const h = nativePending.get(requestId);
      nativePending.delete(requestId);
      h?.stopped(reason);
    } else {
      // Legacy/native lifecycle stop without an id: current owner.
      nativeOwner?.handleNativeStopped(reason);
    }
  };
}

export class Recorder {
  state: RecorderState = 'idle';
  recording: Recording | null = null;
  private media: any = null;
  private chunks: Blob[] = [];
  private stream: any = null;
  private startedAt = 0;
  private requestId = '';
  private disposed = false;
  /** Operation generation (third-review fix): every start/stop/
   *  cancel/takeover bumps it; each await re-checks generation +
   *  requestId + ownership before touching state, so a stale
   *  getUserMedia resolution or stop timeout can never overwrite
   *  a newer operation's state. */
  private generation = 0;
  private listeners = new Set<(s: RecorderState) => void>();

  constructor(private recordingId: string = 'default') {}

  get native(): boolean { return !!getBridge()?.startRecord; }
  get id(): string { return this.recordingId; }

  subscribe(fn: (s: RecorderState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private setState(next: RecorderState) {
    this.state = next;
    for (const fn of this.listeners) fn(next);
  }

  /**
   * Point this recorder at a different sentence (M5): any previous
   * recording immediately stops being playable from here, and an
   * in-progress recording for the old sentence is cancelled.
   */
  setRecordingId(id: string) {
    if (id === this.recordingId) return;
    this.cancelActive();
    this.recordingId = id;
    this.clearRecording();
    this.setState('idle');
  }

  /** Native lifecycle stop routed to this recorder (owner path).
   *  Fourth-review fix: also ends a stop() already in flight --
   *  stop() bumped the generation, so the matching __recStopped
   *  must still be received here, resolving the pending stop as
   *  cancelled (and clearing its timeout) instead of letting
   *  the 2s timeout mark a cancelled take 'ready'. */
  handleNativeStopped(_reason: string) {
    if (this.state === 'recording' || this.state === 'starting') {
      this.recording = null;
      this.setState('idle');
    }
    if (nativeOwner === this) nativeOwner = null;
    const waiter = this.stopWaiter;
    this.stopWaiter = null;
    waiter?.({ cancelled: true });
  }

  /** A newer start() took over the mic: end an in-flight request
   *  explicitly instead of leaving it stuck in 'starting'
   *  (second-review M5). Third-review fix: ONLY starting/recording
   *  operations are cancelled -- a completed recording ('ready')
   *  keeps its playback state, so recording sentence B never
   *  destroys sentence A's playable take. */
  private takeoverReset() {
    if (this.state !== 'starting' && this.state !== 'recording') return;
    this.generation++;
    if (this.requestId) nativePending.delete(this.requestId);
    this.cancelActive(false);
    this.recording = null;
    this.setState('idle');
  }

  /** Stop/cancel whatever is active and release the mic (M4).
   *  `notifyNative=false` when another recorder already owns the
   *  native side -- cancelling then would kill ITS recording. */
  private cancelActive(notifyNative = true) {
    this.generation++;
    // End any in-flight stop() as cancelled right away; its
    // timeout is cleared by the waiter closure.
    const waiter = this.stopWaiter;
    this.stopWaiter = null;
    waiter?.({ cancelled: true });
    const bridge = getBridge();
    if (this.requestId) nativePending.delete(this.requestId);
    if (nativeOwner === this) nativeOwner = null;
    if (notifyNative && (this.state === 'recording' || this.state === 'starting')) {
      // Bound to this requestId: a stale cancel must not kill a
      // newer legitimate native start (third-review fix).
      try { bridge?.cancelRecord?.(this.requestId || undefined); } catch { /* ignore */ }
      if (!bridge?.cancelRecord && bridge?.stopRecord && this.requestId) {
        try { bridge.stopRecord(this.requestId); } catch { /* ignore */ }
      }
    }
    if (this.media) {
      // Detach ALL handlers: a late ondataavailable from the old
      // recorder must not push chunks into a newer take.
      try {
        this.media.onstop = null;
        this.media.ondataavailable = null;
        this.media.onerror = null;
        this.media.stop();
      } catch { /* ignore */ }
      this.media = null;
    }
    this.stream?.getTracks?.().forEach((t: any) => { try { t.stop(); } catch { /* ignore */ } });
    this.stream = null;
    this.chunks = [];
  }

  /**
   * Component unmount / leaving the page (M4): stop recording,
   * cancel a pending permission prompt, release resources, reset.
   * A getUserMedia promise resolving after dispose has its tracks
   * stopped immediately and never starts recording.
   */
  dispose() {
    this.disposed = true;
    this.cancelActive();
    this.clearRecording();
    this.setState('idle');
    this.listeners.clear();
  }

  private stopWaiter:
    ((r: { cancelled: boolean; ok?: boolean; durationMs?: number }) => void) | null = null;
  /** Web playback element for playMine(), so it can be stopped when
   *  the take is replaced/disposed (review5 #10). */
  private playbackEl: any = null;
  private playingMineNative = false;
  private playingMineId = '';

  /** Drop the current take: stop its playback and revoke its Blob
   *  URL (review5 #10 -- overwriting `recording` without revoking
   *  leaked one URL + blob per re-record). */
  private clearRecording() {
    if (this.playbackEl) {
      try { this.playbackEl.pause(); } catch { /* ignore */ }
      this.playbackEl = null;
    }
    if (this.playingMineNative) {
      // Only stop while OUR playback is still the native one:
      // its __clipDone (natural end or replacement by another
      // clip) clears the flag, so this cannot kill a newer
      // unrelated clip (review8 audit).
      this.playingMineNative = false;
      nativePlayPending.delete(this.playingMineId);
      this.playingMineId = '';
      try { getBridge()?.stopAudio?.(); } catch { /* ignore */ }
    }
    if (this.recording?.url) {
      (globalThis as any).URL?.revokeObjectURL?.(this.recording.url);
    }
    this.recording = null;
  }

  async start(): Promise<RecorderState> {
    this.disposed = false;
    // Re-starting while starting/recording: end the old operation
    // first (web mic/stream and native request alike) instead of
    // leaking it under the new generation (review8 audit).
    if (this.state === 'starting' || this.state === 'recording') {
      this.cancelActive();
    }
    if (this.requestId) nativePending.delete(this.requestId);
    this.clearRecording();
    const gen = ++this.generation;
    // Unique owner: a new start explicitly ends the previous
    // recorder's request (second-review M5), native or web.
    if (nativeOwner && nativeOwner !== this) nativeOwner.takeoverReset();
    nativeOwner = this;
    const bridge = getBridge();
    if (bridge?.startRecord) {
      installDispatchers();
      this.requestId = nextRequestId('rec');
      const requestId = this.requestId;
      nativePending.set(requestId, {
        started: () => {
          if (this.disposed || gen !== this.generation
            || this.requestId !== requestId || nativeOwner !== this) return;
          this.startedAt = Date.now();
          this.setState(recorderTransition(this.state, 'started'));
        },
        error: (reason) => {
          if (this.disposed || gen !== this.generation
            || this.requestId !== requestId) return;
          if (nativeOwner === this) nativeOwner = null;
          this.setState(recorderTransition(this.state,
            /permanent/i.test(reason) ? 'denied-permanent'
              : /denied|permission/i.test(reason) ? 'denied' : 'error'));
        },
        done: (ok, durationMs) => {
          if (this.requestId === requestId) {
            this.stopWaiter?.({ cancelled: false, ok, durationMs });
          }
        },
        stopped: (reason) => {
          // Match by requestId only, NOT generation: stop() bumps
          // the generation, and a background cancel arriving
          // during that stop must still land (fourth-review fix).
          // A newer request has a different requestId, so stale
          // stops cannot touch it.
          if (this.requestId === requestId) {
            this.handleNativeStopped(reason);
          }
        },
      });
      this.setState(recorderTransition(this.state, 'start'));
      bridge.startRecord(requestId, this.recordingId);
      return this.state;
    }
    const nav = (globalThis as any).navigator;
    const MR = (globalThis as any).MediaRecorder;
    if (!nav?.mediaDevices?.getUserMedia || !MR) {
      if (nativeOwner === this) nativeOwner = null;
      this.setState(recorderTransition(this.state, 'unavailable'));
      return this.state;
    }
    this.setState(recorderTransition(this.state, 'start'));
    let stream: any;
    try {
      stream = await nav.mediaDevices.getUserMedia({ audio: true });
    } catch (e: any) {
      if (this.disposed || gen !== this.generation || nativeOwner !== this) {
        return this.state;
      }
      const denied = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
      let permanent = false;
      if (denied) {
        try {
          const perm = await nav.permissions?.query?.({ name: 'microphone' });
          permanent = perm?.state === 'denied';
        } catch { /* permissions API unsupported: treat as soft denial */ }
        // Fourth-review fix: validate AFTER the whole try/catch.
        // Checking only on the success path let a rejected query
        // from a stale request mark a restarted recording
        // 'denied' and release ownership while the mic was live.
        if (this.disposed || gen !== this.generation
          || nativeOwner !== this) {
          return this.state;
        }
      }
      if (nativeOwner === this) nativeOwner = null;
      this.setState(recorderTransition(this.state,
        permanent ? 'denied-permanent' : denied ? 'denied' : 'error'));
      return this.state;
    }
    if (this.disposed || gen !== this.generation || nativeOwner !== this) {
      // Permission granted after unmount/takeover: release the
      // stream immediately, never start for a stale operation.
      stream?.getTracks?.().forEach((t: any) => { try { t.stop(); } catch { /* ignore */ } });
      return this.state;
    }
    this.stream = stream;
    const chunks: Blob[] = [];
    this.chunks = chunks;
    try {
      this.media = new MR(this.stream);
      const media = this.media;
      // Capture THIS take's chunk array: a late data event from a
      // superseded recorder cannot contaminate a newer take.
      media.ondataavailable = (ev: any) => { if (ev.data?.size) chunks.push(ev.data); };
      media.onerror = () => {
        if (this.media !== media || gen !== this.generation || this.disposed) return;
        this.cancelActive();
        this.setState(recorderTransition(this.state, 'error'));
      };
      media.start();
    } catch {
      stream?.getTracks?.().forEach((t: any) => { try { t.stop(); } catch { /* ignore */ } });
      if (this.stream === stream) this.stream = null;
      this.media = null;
      if (nativeOwner === this) nativeOwner = null;
      this.setState(recorderTransition(this.state, 'error'));
      return this.state;
    }
    this.startedAt = Date.now();
    this.setState(recorderTransition(this.state, 'started'));
    return this.state;
  }

  async stop(): Promise<Recording | null> {
    const bridge = getBridge();
    if (bridge?.stopRecord && this.native) {
      if (this.state !== 'recording') return null;
      const gen = ++this.generation;
      const requestId = this.requestId;
      const done = new Promise<{ cancelled: boolean; ok?: boolean; durationMs?: number }>(
        (resolve) => {
          // The timeout only resolves THIS stop's promise; the
          // checks after the await decide whether it may still
          // touch state. A lifecycle cancel during the stop
          // resolves it as cancelled and clears the timeout, so
          // the timeout can never resurrect it as 'ready'
          // (fourth-review fix).
          const timer = setTimeout(() => {
            this.stopWaiter = null;
            // No native confirmation within 2s = failed stop
            // (review5 #9), never a playable 'ready' take.
            resolve({ cancelled: false, ok: false });
          }, 2000);
          this.stopWaiter = (r) => {
            clearTimeout(timer);
            this.stopWaiter = null;
            resolve(r);
          };
        });
      bridge.stopRecord(requestId);
      const result = await done;
      const durationMs = result.durationMs;
      if (result.cancelled) {
        nativePending.delete(requestId);
        // Only release ownership if this stop is still the current
        // operation: a same-recorder restart during the stop owns
        // nativeOwner now, and clearing it would orphan the new
        // recording's callbacks (review8 audit).
        if (gen === this.generation && this.requestId === requestId
          && nativeOwner === this) nativeOwner = null;
        return null; // cancelled while stopping: never 'ready'
      }
      if (gen !== this.generation || this.requestId !== requestId
        || this.disposed) {
        return null; // superseded while stopping: newer state wins
      }
      nativePending.delete(requestId);
      if (!result.ok) {
        // Native stop failed/timed out (review5 #9): the file may
        // be unusable, so surface a retryable error, not 'ready'.
        if (nativeOwner === this) nativeOwner = null;
        this.clearRecording();
        this.setState(recorderTransition(this.state, 'error'));
        return null;
      }
      // Third-review fix: release native ownership as soon as the
      // take is complete ('ready'), so the next start() takeover
      // has nothing to reset and this take stays playable.
      if (nativeOwner === this) nativeOwner = null;
      this.recording = {
        recordingId: this.recordingId, native: true,
        durationMs: durationMs ?? (Date.now() - this.startedAt),
      };
      this.setState(recorderTransition(this.state, 'stopped'));
      return this.recording;
    }
    if (!this.media) return null;
    const gen = ++this.generation;
    const media = this.media;
    const stream = this.stream;
    const chunks = this.chunks;
    const done = new Promise<void>((resolve) => { media.onstop = () => resolve(); });
    try {
      media.stop();
    } catch {
      stream?.getTracks?.().forEach((t: any) => t.stop());
      if (gen === this.generation && !this.disposed) {
        if (nativeOwner === this) nativeOwner = null;
        this.clearRecording();
        this.setState(recorderTransition(this.state, 'error'));
      }
      return null;
    }
    await done;
    stream?.getTracks?.().forEach((t: any) => t.stop());
    if (gen !== this.generation || this.disposed) return null;
    if (this.stream === stream) this.stream = null;
    const blob = new Blob(chunks, { type: media.mimeType || 'audio/webm' });
    if (nativeOwner === this) nativeOwner = null;
    if (blob.size === 0) {
      // Nothing captured: retryable error, not a playable take.
      this.clearRecording();
      if (this.media === media) this.media = null;
      this.setState(recorderTransition(this.state, 'error'));
      return null;
    }
    this.recording = {
      recordingId: this.recordingId,
      blob,
      url: (globalThis as any).URL?.createObjectURL?.(blob),
      durationMs: Date.now() - this.startedAt,
    };
    if (this.media === media) this.media = null;
    this.setState(recorderTransition(this.state, 'stopped'));
    return this.recording;
  }

  /** Play back the learner's own recording for THIS sentence (M5). */
  playMine(rate = 1): boolean {
    if (!this.recording || this.recording.recordingId !== this.recordingId) return false;
    const bridge = getBridge();
    if (this.recording.native && bridge?.playRecording) {
      installDispatchers();
      const playId = nextRequestId('recplay');
      this.playingMineNative = true;
      this.playingMineId = playId;
      nativePlayPending.set(playId, () => {
        if (this.playingMineId === playId) {
          this.playingMineNative = false;
          this.playingMineId = '';
        }
      });
      bridge.playRecording(rate, playId, this.recordingId);
      return true;
    }
    if (this.recording.url) {
      if (this.playbackEl) { try { this.playbackEl.pause(); } catch { /* ignore */ } }
      const el = new Audio(this.recording.url);
      el.playbackRate = rate;
      (el as any).preservesPitch = true;
      el.onended = () => { if (this.playbackEl === el) this.playbackEl = null; };
      this.playbackEl = el;
      void Promise.resolve(el.play()).catch(() => {
        if (this.playbackEl === el) this.playbackEl = null;
      });
      return true;
    }
    return false;
  }

  reset() {
    this.cancelActive();
    this.clearRecording();
    this.setState(recorderTransition(this.state, 'reset'));
  }
}
