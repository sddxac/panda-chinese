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
  private startedCallbacks = new Map<number, () => void>();

  constructor(private deps: AudioDeps = defaultDeps()) {
    const w = globalThis as BridgeCallbacks;
    const prev = w.__clipDone;
    w.__clipDone = (ok, requestId) => {
      prev?.(ok, requestId);
      if (requestId === `clip-${this.state.generation}`) this.finish(this.state.generation);
    };
    const prevStarted = w.__clipStarted;
    w.__clipStarted = (requestId) => {
      prevStarted?.(requestId);
      const m = /^clip-(\d+)$/.exec(requestId);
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
      this.manifestPromise = this.deps.loadManifest().catch(() => ({}));
    }
    return this.manifestPromise;
  }

  async play(req: PlayRequest): Promise<PlayResult> {
    const rate = clampRate(req.rate ?? this.state.rate ?? 1);
    // Only the current clip's started-callback matters: drop any
    // leftovers from clips stopped/superseded before they started,
    // or their entries (and component closures) leak forever.
    this.startedCallbacks.clear();
    this.stopInternal();
    const generation = this.state.generation + 1;
    this.last = { audioId: req.audioId, zh: req.zh, rate }; // onStarted is per-play, never replayed
    this.state = { status: 'playing', audioId: req.audioId ?? null, zh: req.zh, rate, mode: null, generation };
    this.emit();

    let started = false;
    const fireStarted = () => {
      if (started || !isCurrent(this.state, generation)) return;
      started = true;
      this.startedCallbacks.delete(generation);
      req.onStarted?.();
    };
    const entry = req.audioId ? (await this.manifest())[req.audioId] : undefined;
    if (!isCurrent(this.state, generation)) return { mode: 'unavailable', generation };

    if (entry?.file && this.deps.bridge?.playClip) {
      this.state.mode = 'native'; this.emit();
      this.startedCallbacks.set(generation, fireStarted);
      this.deps.bridge.playClip(entry.file, rate, `clip-${generation}`);
      return { mode: 'native', generation };
    }
    if (entry?.file) {
      const el = this.deps.createAudio(`${this.deps.baseUrl}${entry.file}`);
      el.playbackRate = rate;
      el.preservesPitch = true; // 0.75x keeps pitch (HTMLMediaElement)
      el.onended = () => this.finish(generation);
      el.onerror = () => { if (isCurrent(this.state, generation)) this.speakTemporary(req.zh, rate, generation, fireStarted); };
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
      const u = this.deps.utterance(zh);
      u.lang = 'zh-CN';
      u.rate = 0.85 * rate;
      const voice = synth.getVoices?.().find((v: any) => v.lang?.startsWith('zh'));
      if (voice) u.voice = voice;
      u.onstart = () => fireStarted?.();
      u.onend = () => this.finish(generation);
      u.onerror = () => this.finish(generation);
      this.state.mode = 'temporary'; this.emit();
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
  async setRate(rate: number): Promise<void> {
    const r = clampRate(rate);
    this.state.rate = r;
    if (this.last) this.last.rate = r;
    if (this.state.status === 'playing' && this.element) {
      this.element.playbackRate = r;
      this.element.preservesPitch = true;
      this.emit();
    } else if (this.state.status === 'playing' && this.state.mode === 'native') {
      if (this.deps.bridge?.setClipRate) {
        this.deps.bridge.setClipRate(r, `clip-${this.state.generation}`);
        this.emit();
      } else if (this.last) {
        await this.play({ ...this.last, rate: r });
      } else {
        this.emit();
      }
    } else if (this.state.status === 'playing' && this.state.mode === 'temporary' && this.last) {
      await this.play({ ...this.last, rate: r });
    } else {
      this.emit();
    }
  }

  private finish(generation: number) {
    this.startedCallbacks.delete(generation);
    if (!isCurrent(this.state, generation)) return; // stale callback
    this.state = { ...this.state, status: 'idle' };
    this.element = null;
    this.emit();
  }

  private stopInternal() {
    try { this.element?.pause(); } catch { /* ignore */ }
    this.element = null;
    try { this.deps.synth?.cancel(); } catch { /* ignore */ }
    try { this.deps.bridge?.stopAudio?.(); } catch { /* ignore */ }
  }

  /** Stop only if the currently playing clip is the caller's own
   *  (review5 #5): a page/popup leaving must not kill a newer clip
   *  another component just started. Matches by audioId when given,
   *  else by spoken text. Returns whether it stopped anything. */
  stopIf(audioId?: string | null, zh?: string): boolean {
    if (this.state.status !== 'playing') return false;
    const mine = audioId
      ? this.state.audioId === audioId
      : zh !== undefined && this.state.zh === zh;
    if (!mine) return false;
    this.stop();
    return true;
  }

  /** Stop playback (leaving a page/block must call this). */
  stop() {
    this.startedCallbacks.clear();
    this.stopInternal();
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
