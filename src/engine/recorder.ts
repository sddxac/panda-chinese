/**
 * Recording abstraction (M1.2): Web MediaRecorder, or the native bridge
 * (startRecord/stopRecord/playRecording) inside the APK where WebView
 * getUserMedia is unreliable. Permission denial is a first-class state
 * the UI shows with a skip path -- it never blocks lesson progress.
 */
import { getBridge, nextRequestId, type BridgeCallbacks } from '../platform/bridge';

export type RecorderState =
  | 'idle' | 'recording' | 'ready' | 'denied' | 'unavailable' | 'error';

export interface Recording {
  blob?: Blob;
  url?: string;          // object URL (web) for playback comparison
  durationMs?: number;
  native?: boolean;      // stored natively; play via bridge.playRecording
}

/** Pure transition helper (unit-tested): denial/unavailable are sticky
 *  until an explicit retry, everything else can return to idle. */
export function recorderTransition(
  state: RecorderState,
  event: 'start' | 'started' | 'stopped' | 'denied' | 'unavailable' | 'error' | 'reset',
): RecorderState {
  switch (event) {
    case 'started': return 'recording';
    case 'stopped': return state === 'recording' ? 'ready' : state;
    case 'denied': return 'denied';
    case 'unavailable': return 'unavailable';
    case 'error': return 'error';
    case 'reset': return 'idle';
    case 'start': return state === 'recording' ? 'recording' : state;
  }
}

export class Recorder {
  state: RecorderState = 'idle';
  recording: Recording | null = null;
  private media: any = null;
  private chunks: Blob[] = [];
  private stream: any = null;
  private startedAt = 0;
  private requestId = '';

  get native(): boolean { return !!getBridge()?.startRecord; }

  async start(): Promise<RecorderState> {
    this.recording = null;
    const bridge = getBridge();
    if (bridge?.startRecord) {
      this.requestId = nextRequestId('rec');
      const w = globalThis as BridgeCallbacks;
      w.__recError = (id, reason) => {
        if (id !== this.requestId) return;
        this.state = recorderTransition(this.state,
          /denied|permission/i.test(reason) ? 'denied' : 'error');
      };
      bridge.startRecord(this.requestId);
      this.state = recorderTransition(this.state, 'started');
      this.startedAt = Date.now();
      return this.state;
    }
    const nav = (globalThis as any).navigator;
    const MR = (globalThis as any).MediaRecorder;
    if (!nav?.mediaDevices?.getUserMedia || !MR) {
      this.state = recorderTransition(this.state, 'unavailable');
      return this.state;
    }
    try {
      this.stream = await nav.mediaDevices.getUserMedia({ audio: true });
    } catch (e: any) {
      this.state = recorderTransition(this.state,
        e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'error');
      return this.state;
    }
    this.chunks = [];
    this.media = new MR(this.stream);
    this.media.ondataavailable = (ev: any) => { if (ev.data?.size) this.chunks.push(ev.data); };
    this.media.start();
    this.startedAt = Date.now();
    this.state = recorderTransition(this.state, 'started');
    return this.state;
  }

  async stop(): Promise<Recording | null> {
    const bridge = getBridge();
    if (bridge?.stopRecord && this.native) {
      bridge.stopRecord(this.requestId);
      this.recording = { native: true, durationMs: Date.now() - this.startedAt };
      this.state = recorderTransition(this.state, 'stopped');
      return this.recording;
    }
    if (!this.media) return null;
    const done = new Promise<void>((resolve) => { this.media.onstop = () => resolve(); });
    this.media.stop();
    await done;
    this.stream?.getTracks?.().forEach((t: any) => t.stop());
    const blob = new Blob(this.chunks, { type: this.media.mimeType || 'audio/webm' });
    this.recording = {
      blob,
      url: (globalThis as any).URL?.createObjectURL?.(blob),
      durationMs: Date.now() - this.startedAt,
    };
    this.media = null;
    this.state = recorderTransition(this.state, 'stopped');
    return this.recording;
  }

  /** Play back the learner's own recording for comparison. */
  playMine(rate = 1): boolean {
    const bridge = getBridge();
    if (this.recording?.native && bridge?.playRecording) {
      bridge.playRecording(rate, nextRequestId('recplay'));
      return true;
    }
    if (this.recording?.url) {
      const el = new Audio(this.recording.url);
      el.playbackRate = rate;
      (el as any).preservesPitch = true;
      void el.play().catch(() => {});
      return true;
    }
    return false;
  }

  reset() {
    if (this.recording?.url) (globalThis as any).URL?.revokeObjectURL?.(this.recording.url);
    this.recording = null;
    this.state = recorderTransition(this.state, 'reset');
  }
}
