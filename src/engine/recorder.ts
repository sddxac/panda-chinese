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
    this.recording = null;
    this.setState('idle');
  }

  /** Native lifecycle stop routed to this recorder (owner path). */
  handleNativeStopped(_reason: string) {
    if (this.state === 'recording' || this.state === 'starting') {
      this.recording = null;
      this.setState('idle');
    }
    if (nativeOwner === this) nativeOwner = null;
  }

  /** A newer start() took over the mic: end this request explicitly
   *  instead of leaving it stuck in 'starting' (second-review M5). */
  private takeoverReset() {
    if (this.requestId) nativePending.delete(this.requestId);
    this.cancelActive(false);
    this.recording = null;
    this.setState('idle');
  }

  /** Stop/cancel whatever is active and release the mic (M4).
   *  `notifyNative=false` when another recorder already owns the
   *  native side -- cancelling then would kill ITS recording. */
  private cancelActive(notifyNative = true) {
    const bridge = getBridge();
    if (this.requestId) nativePending.delete(this.requestId);
    if (nativeOwner === this) nativeOwner = null;
    if (notifyNative && (this.state === 'recording' || this.state === 'starting')) {
      try { bridge?.cancelRecord?.(); } catch { /* ignore */ }
      if (!bridge?.cancelRecord && bridge?.stopRecord && this.requestId) {
        try { bridge.stopRecord(this.requestId); } catch { /* ignore */ }
      }
    }
    if (this.media) {
      try { this.media.onstop = null; this.media.stop(); } catch { /* ignore */ }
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
    if (this.recording?.url) (globalThis as any).URL?.revokeObjectURL?.(this.recording.url);
    this.recording = null;
    this.setState('idle');
    this.listeners.clear();
  }

  private doneWaiter: ((durationMs?: number) => void) | null = null;

  async start(): Promise<RecorderState> {
    this.disposed = false;
    this.recording = null;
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
          if (this.disposed || this.requestId !== requestId) return;
          this.startedAt = Date.now();
          this.setState(recorderTransition(this.state, 'started'));
        },
        error: (reason) => {
          if (this.disposed || this.requestId !== requestId) return;
          if (nativeOwner === this) nativeOwner = null;
          this.setState(recorderTransition(this.state,
            /permanent/i.test(reason) ? 'denied-permanent'
              : /denied|permission/i.test(reason) ? 'denied' : 'error'));
        },
        done: (_ok, durationMs) => { this.doneWaiter?.(durationMs); },
        stopped: (reason) => this.handleNativeStopped(reason),
      });
      this.setState(recorderTransition(this.state, 'start'));
      bridge.startRecord(requestId, this.recordingId);
      return this.state;
    }
    const nav = (globalThis as any).navigator;
    const MR = (globalThis as any).MediaRecorder;
    if (!nav?.mediaDevices?.getUserMedia || !MR) {
      this.setState(recorderTransition(this.state, 'unavailable'));
      return this.state;
    }
    this.setState(recorderTransition(this.state, 'start'));
    try {
      this.stream = await nav.mediaDevices.getUserMedia({ audio: true });
    } catch (e: any) {
      if (this.disposed) return this.state;
      const denied = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
      let permanent = false;
      if (denied) {
        try {
          const perm = await nav.permissions?.query?.({ name: 'microphone' });
          permanent = perm?.state === 'denied';
        } catch { /* permissions API unsupported: treat as soft denial */ }
      }
      this.setState(recorderTransition(this.state,
        permanent ? 'denied-permanent' : denied ? 'denied' : 'error'));
      return this.state;
    }
    if (this.disposed) {
      // Permission granted after unmount: release immediately (M4).
      this.stream?.getTracks?.().forEach((t: any) => { try { t.stop(); } catch { /* ignore */ } });
      this.stream = null;
      return this.state;
    }
    this.chunks = [];
    this.media = new MR(this.stream);
    this.media.ondataavailable = (ev: any) => { if (ev.data?.size) this.chunks.push(ev.data); };
    this.media.start();
    this.startedAt = Date.now();
    this.setState(recorderTransition(this.state, 'started'));
    return this.state;
  }

  async stop(): Promise<Recording | null> {
    const bridge = getBridge();
    if (bridge?.stopRecord && this.native) {
      if (this.state !== 'recording') return null;
      const requestId = this.requestId;
      const done = new Promise<number | undefined>((resolve) => {
        const timer = setTimeout(() => resolve(undefined), 2000);
        this.doneWaiter = (durationMs) => { clearTimeout(timer); resolve(durationMs); };
      });
      bridge.stopRecord(requestId);
      const durationMs = await done;
      this.recording = {
        recordingId: this.recordingId, native: true,
        durationMs: durationMs ?? (Date.now() - this.startedAt),
      };
      this.setState(recorderTransition(this.state, 'stopped'));
      return this.recording;
    }
    if (!this.media) return null;
    const done = new Promise<void>((resolve) => { this.media.onstop = () => resolve(); });
    this.media.stop();
    await done;
    this.stream?.getTracks?.().forEach((t: any) => t.stop());
    this.stream = null;
    const blob = new Blob(this.chunks, { type: this.media.mimeType || 'audio/webm' });
    this.recording = {
      recordingId: this.recordingId,
      blob,
      url: (globalThis as any).URL?.createObjectURL?.(blob),
      durationMs: Date.now() - this.startedAt,
    };
    this.media = null;
    this.setState(recorderTransition(this.state, 'stopped'));
    return this.recording;
  }

  /** Play back the learner's own recording for THIS sentence (M5). */
  playMine(rate = 1): boolean {
    if (!this.recording || this.recording.recordingId !== this.recordingId) return false;
    const bridge = getBridge();
    if (this.recording.native && bridge?.playRecording) {
      bridge.playRecording(rate, nextRequestId('recplay'), this.recordingId);
      return true;
    }
    if (this.recording.url) {
      const el = new Audio(this.recording.url);
      el.playbackRate = rate;
      (el as any).preservesPitch = true;
      void el.play().catch(() => {});
      return true;
    }
    return false;
  }

  reset() {
    this.cancelActive();
    if (this.recording?.url) (globalThis as any).URL?.revokeObjectURL?.(this.recording.url);
    this.recording = null;
    this.setState(recorderTransition(this.state, 'reset'));
  }
}
