/**
 * Unified AudioPlayer (M1.2).
 *
 * Playback order: native bridge playClip (APK, bundled asset) ->
 * HTMLAudio lazy-loaded from audio/<audioId>.mp3 (Web) -> temporary
 * device speechSynthesis voice, clearly labelled, until the Azure
 * files are generated. The interface never changes when real audio
 * lands; only public/audio/manifest.json gains entries.
 *
 * Supports replay, 0.75x/1x pitch-preserving rate, stop-on-leave, and a
 * generation token so callbacks from a superseded clip are ignored.
 */
import { getBridge, type BridgeCallbacks } from '../platform/bridge';

export const AUDIO_NOTE =
  'Temporary device voice — studio audio (synthetic voices) arrives once generated.';
export type PlayMode = 'native' | 'file' | 'temporary' | 'unavailable';
export interface PlayRequest {
  audioId?: string | null; zh: string; rate?: number;
  /** Fired once, only when playback actually starts (file play()
   *  resolved, native __clipStarted, or TTS onstart). A clip that
   *  fails before starting never fires it — the mock exam counts its
   *  2-play limit from this, so a failed play costs nothing. */
  onStarted?: () => void;
}
export interface PlayResult { mode: PlayMode; generation: number }
export interface PlayerState {
  status: 'idle' | 'playing';
  audioId: string | null;
  zh: string | null;
  rate: number;
  mode: PlayMode | null;
  generation: number;
}

export const clampRate = (r: number) => Math.min(1.5, Math.max(0.5, r || 1));
export const isCurrent = (state: PlayerState, generation: number) =>
  state.generation === generation;

interface AudioLike {
  src: string; playbackRate: number; preservesPitch?: boolean;
  play(): Promise<void> | void; pause(): void;
  onended: (() => void) | null; onerror: (() => void) | null;
}
export interface AudioDeps {
  loadManifest: () => Promise<Record<string, { file: string }>>;
  createAudio: (src: string) => AudioLike;
  synth: any;
  utterance: (text: string) => any;
  bridge: ReturnType<typeof getBridge>;
  baseUrl: string;
}

const defaultDeps = (): AudioDeps => ({
  loadManifest: async () => {
    const r = await fetch(`${import.meta.env.BASE_URL}audio/manifest.json`);
    if (!r.ok) return {};
    const j = await r.json();
    return j.entries ?? {};
  },
  createAudio: (src) => new Audio(src) as unknown as AudioLike,
  synth: (globalThis as any).speechSynthesis,
  utterance: (t) => new (globalThis as any).SpeechSynthesisUtterance(t),
  bridge: getBridge(),
  baseUrl: import.meta.env.BASE_URL,
});

export class AudioPlayer {
  state: PlayerState = { status: 'idle', audioId: null, zh: null, rate: 1, mode: null, generation: 0 };
  private listeners = new Set<(s: PlayerState) => void>();
  private element: AudioLike | null = null;
  private manifestPromise: Promise<Record<string, { file: string }>> | null = null;
  private last: PlayRequest | null = null;
  /** Rate the current clip is actually playing at (native-confirmed
   *  when the bridge reports; dispatch rate otherwise). */
  private appliedRate = 1;
  /** Bundled file of the current native clip, for same-generation
   *  restart when the bridge has no live retune (review7 #3). */
  private currentFile: string | null = null;
  /** Wire requestId of the current native clip. A same-generation
   *  restart (legacy retune) gets a fresh suffix so the stopped
   *  clip's __clipDone cannot finish the restarted one, while the
   *  ownership generation the UI holds stays the same. */
  private currentNativeId: string | null = null;
  private nativeSeq = 0;
  /** Utterance identity for temporary TTS: cancelling for a
   *  same-generation restart can fire the old utterance's
   *  onend/onerror, which must not finish the new one. */
  private tempSeq = 0;
  private startedCallbacks = new Map<number, () => void>();

  constructor(private deps: AudioDeps = defaultDeps()) {
    const w = globalThis as BridgeCallbacks;
    const prev = w.__clipDone;
    w.__clipDone = (ok, requestId) => {
      prev?.(ok, requestId);
      if (requestId !== null && requestId === this.currentNativeId) {
        this.finish(this.state.generation);
      }
    };
    const prevRate = w.__clipRateResult;
    w.__clipRateResult = (ok, requestId, actualRate) => {
      prevRate?.(ok, requestId, actualRate);
      // Native retune outcome (review6 #4): on failure the UI must
      // fall back to the rate actually playing, not keep showing
      // the requested one. Only the owning generation is touched.
      if (requestId !== this.currentNativeId) return;
      if (typeof actualRate === 'number' && actualRate > 0) {
        this.appliedRate = clampRate(actualRate);
      }
      if (!ok && this.state.status === 'playing') {
        this.state.rate = this.appliedRate;
        if (this.last) this.last.rate = this.appliedRate;
        this.emit();
      }
    };
    const prevStarted = w.__clipStarted;
    w.__clipStarted = (requestId) => {
      prevStarted?.(requestId);
      // Exact wire-id match (review8 audit): a superseded clip's
      // started event must not fire the current clip's onStarted
      // (mock-exam play counting), even within one generation
      // after a legacy-retune restart (clip-N vs clip-Nr1).
      if (requestId !== this.currentNativeId) return;
      const m = /^clip-(\d+)(?:r\d+)?$/.exec(requestId);
      if (m) this.startedCallbacks.get(Number(m[1]))?.();
    };
  }

  subscribe(fn: (s: PlayerState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() { for (const fn of this.listeners) fn({ ...this.state }); }

  private manifest() {
    if (!this.manifestPromise) {
      // Manifest load failure degrades to labelled temporary TTS
      // (mode 'temporary'), never to silent no-audio (review9 audit).
      this.manifestPromise = this.deps.loadManifest().catch(() => ({}));
    }
    return this.manifestPromise;
  }

  /**
   * Start a clip and return its generation SYNCHRONOUSLY (review6
   * #5): the caller owns exactly this generation and can stop it
   * via stopGeneration() even while the manifest/native prepare is
   * still pending. play() is the fire-and-forget wrapper.
   */
  start(req: PlayRequest): { generation: number; result: Promise<PlayResult> } {
    const rate = clampRate(req.rate ?? this.state.rate ?? 1);
    // Only the current clip's started-callback matters: drop any
    // leftovers from clips stopped/superseded before they started,
    // or their entries (and component closures) leak forever.
    this.startedCallbacks.clear();
    // Invalidate the old native wire id BEFORE stopping it
    // (review8 #2): stopping produces its __clipDone, and if the
    // new clip is temporary/file (never assigns a native id) the
    // stale id still matched and finish()ed the NEW playback,
    // marking it idle while speaking and un-stoppable by owner.
    this.currentNativeId = null;
    this.stopInternal();
    const generation = this.state.generation + 1;
    this.last = { audioId: req.audioId, zh: req.zh, rate }; // onStarted is per-play, never replayed
    this.currentFile = null;
    this.appliedRate = rate;
    this.state = { status: 'playing', audioId: req.audioId ?? null, zh: req.zh, rate, mode: null, generation };
    this.emit();
    return { generation, result: this.dispatch(req, generation) };
  }

  async play(req: PlayRequest): Promise<PlayResult> {
    return this.start(req).result;
  }

  private async dispatch(req: PlayRequest, generation: number): Promise<PlayResult> {
    let started = false;
    const fireStarted = () => {
      if (started || !isCurrent(this.state, generation)) return;
      started = true;
      this.startedCallbacks.delete(generation);
      req.onStarted?.();
    };
    const entry = req.audioId ? (await this.manifest())[req.audioId] : undefined;
    if (!isCurrent(this.state, generation)) return { mode: 'unavailable', generation };
    // Latest target rate for THIS generation (review6 #4): a 0.75x
    // toggle during the manifest wait updated state.rate; dispatch
    // must use that, not the rate captured before the await.
    const rate = clampRate(this.state.rate);
    this.appliedRate = rate;
    if (this.last) this.last.rate = rate;

    if (entry?.file && this.deps.bridge?.playClip) {
      this.state.mode = 'native'; this.emit();
      this.currentFile = entry.file;
      this.currentNativeId = `clip-${generation}`;
      this.startedCallbacks.set(generation, fireStarted);
      this.deps.bridge.playClip(entry.file, rate, this.currentNativeId);
      return { mode: 'native', generation };
    }
    if (entry?.file) {
      const el = this.deps.createAudio(`${this.deps.baseUrl}${entry.file}`);
      el.playbackRate = rate;
      el.preservesPitch = true; // 0.75x keeps pitch (HTMLMediaElement)
      el.onended = () => { if (this.element === el) this.finish(generation); };
      el.onerror = () => { if (this.element === el && isCurrent(this.state, generation)) this.speakTemporary(req.zh, rate, generation, fireStarted); };
      this.element = el;
      this.state.mode = 'file'; this.emit();
      let mode: PlayMode = 'file';
      try {
        await el.play();
        fireStarted();
      } catch {
        // A play() rejected because stop()/a newer clip superseded it
        // (AbortError) must NOT fall back to TTS for the old clip.
        if (isCurrent(this.state, generation)) {
          mode = this.speakTemporary(req.zh, rate, generation, fireStarted);
        }
      }
      return { mode, generation };
    }
    return { mode: this.speakTemporary(req.zh, rate, generation, fireStarted), generation };
  }

  private speakTemporary(zh: string, rate: number, generation: number, fireStarted?: () => void): PlayMode {
    const synth = this.deps.synth;
    if (!synth) { this.finish(generation); return 'unavailable'; }
    try {
      synth.cancel();
      const seq = ++this.tempSeq;
      const u = this.deps.utterance(zh);
      u.lang = 'zh-CN';
      u.rate = 0.85 * rate;
      const voice = synth.getVoices?.().find((v: any) => v.lang?.startsWith('zh'));
      if (voice) u.voice = voice;
      u.onstart = () => { if (seq === this.tempSeq) fireStarted?.(); };
      u.onend = () => { if (seq === this.tempSeq) this.finish(generation); };
      u.onerror = () => { if (seq === this.tempSeq) this.finish(generation); };
      if (isCurrent(this.state, generation)) { this.state.mode = 'temporary'; this.emit(); }
      synth.speak(u);
      return 'temporary';
    } catch {
      this.finish(generation);
      return 'unavailable';
    }
  }

  /** Replay the last clip from the start (same rate unless overridden). */
  async replay(rate?: number): Promise<PlayResult | null> {
    if (!this.last) return null;
    return this.play({ ...this.last, rate: rate ?? this.last.rate });
  }

  /** Live rate change: file/native playback adjusts in place;
   *  temporary voice restarts the utterance at the new rate.
   *  Native (review5 #4): the bridge retunes the live MediaPlayer
   *  for THIS generation; without that bridge method, replay the
   *  clip at the new rate so UI and actual speed never diverge. */
  async setRate(rate: number, generation?: number): Promise<void> {
    // A stale owner must not retune a newer clip (review6 #5).
    if (generation !== undefined && generation !== this.state.generation) return;
    const r = clampRate(rate);
    this.state.rate = r;
    if (this.last) this.last.rate = r;
    if (this.state.status !== 'playing') { this.emit(); return; }
    if (this.element) {
      this.element.playbackRate = r;
      this.appliedRate = r;
      this.element.preservesPitch = true;
      this.emit();
    } else if (this.state.mode === 'native') {
      if (this.deps.bridge?.setClipRate) {
        // Optimistic UI; native reports __clipRateResult and a
        // failure rolls state.rate back to the applied rate. While
        // the clip is still preparing, native stores the pending
        // rate by requestId and applies it in onPrepared.
        this.deps.bridge.setClipRate(r, this.currentNativeId ?? `clip-${this.state.generation}`);
        this.emit();
      } else if (this.currentFile && this.deps.bridge?.playClip) {
        // Legacy bridge without live retune: restart the clip at
        // the new rate under the SAME generation (review7 #3), so
        // the owning control/parent can still stop it. Restarting
        // via play() minted a new generation and orphaned them.
        // Invalidate first: stopInternal's __clipDone for the old
        // wire id must not finish this same-generation restart.
        this.currentNativeId = null;
        this.stopInternal();
        this.appliedRate = r;
        this.currentNativeId =
          `clip-${this.state.generation}r${++this.nativeSeq}`;
        this.deps.bridge.playClip(this.currentFile, r, this.currentNativeId);
        this.emit();
      } else {
        this.emit();
      }
    } else if (this.state.mode === 'temporary' && this.last) {
      // Temporary voice cannot retune mid-utterance: restart it at
      // the new rate under the SAME generation (review7 #3).
      this.stopInternal();
      this.appliedRate = r;
      this.speakTemporary(this.last.zh, r, this.state.generation);
      this.emit();
    } else {
      // Still preparing (manifest await, mode === null): state.rate
      // IS the pending target; dispatch() reads it when it sends
      // the clip (review6 #4).
      this.emit();
    }
  }

  private finish(generation: number) {
    this.startedCallbacks.delete(generation);
    if (!isCurrent(this.state, generation)) return; // stale callback
    this.state = { ...this.state, status: 'idle' };
    this.element = null;
    this.currentFile = null;
    this.currentNativeId = null;
    this.emit();
  }

  private stopInternal() {
    // Invalidate utterance identity BEFORE cancelling: a cancel
    // can fire onend/onerror synchronously, and during a
    // same-generation TTS retune restart that stale callback
    // would finish() the clip being restarted (review8 audit).
    this.tempSeq++;
    if (this.element) {
      this.element.onended = null;
      this.element.onerror = null;
      try { this.element.pause(); } catch { /* ignore */ }
      this.element = null;
    }
    try { this.deps.synth?.cancel(); } catch { /* ignore */ }
    try { this.deps.bridge?.stopAudio?.(); } catch { /* ignore */ }
  }

  /**
   * Stop only the caller's OWN playback generation (review6 #5).
   * The previous stopIf(audioId) matched by resource id, so an old
   * owner cleaning up could stop a newer playback of the same clip
   * started by another entry point. Generation identity (from
   * start()) is the only ownership proof. Returns whether it
   * stopped anything.
   */
  stopGeneration(generation: number | null | undefined): boolean {
    if (generation == null) return false;
    if (this.state.status !== 'playing') return false;
    if (this.state.generation !== generation) return false;
    this.stop();
    return true;
  }

  /** Stop playback (leaving a page/block must call this). */
  stop() {
    this.startedCallbacks.clear();
    this.currentNativeId = null;
    this.stopInternal();
    this.currentFile = null;
    this.state = { ...this.state, status: 'idle', generation: this.state.generation + 1 };
    this.emit();
  }
}

export const player = new AudioPlayer();

/** Back-compat helper: fire-and-forget play through the unified player. */
export function speakTemporary(zh: string, rate = 1): boolean {
  void player.play({ zh, rate });
  return true;
}
