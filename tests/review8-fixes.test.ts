import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AudioPlayer, type AudioDeps } from '../src/engine/audio';
import { SettingsController } from '../src/app/settings-controller';
import { DEFAULT_SETTINGS, type Settings } from '../src/data/types';
import { Recorder } from '../src/engine/recorder';
import { recognize } from '../src/engine/asr';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('review8 #1 older settings load cannot undo import suspension', () => {
  it('pending load -> suspend -> old load completes -> edit still refused', async () => {
    let stored: Settings = { ...DEFAULT_SETTINGS, wordVoice: 'female', dailyNewWords: 6 };
    let releaseLoad!: (s: Settings) => void;
    let loadCalls = 0;
    const ctl = new SettingsController(
      () => {
        loadCalls++;
        if (loadCalls === 1) {
          return new Promise<Settings>((r) => { releaseLoad = r; });
        }
        return Promise.resolve(stored);
      },
      async (s) => { stored = s; },
    );
    const loading = ctl.load(); // pending, queued first
    const suspending = ctl.suspendForReplace(); // import starts
    await flush(); // old load reaches loadFn
    releaseLoad({ ...DEFAULT_SETTINGS, wordVoice: 'female', dailyNewWords: 6 });
    await loading;
    await suspending;
    // Suspension must still be active (old code: loaded=true here).
    expect(ctl.state.loaded).toBe(false);
    // Storage is replaced by the import (male/9)...
    stored = { ...DEFAULT_SETTINGS, wordVoice: 'male', dailyNewWords: 9 };
    // ...and an edit built from old values must be refused.
    expect(ctl.update({ wordVoice: 'female' })).toBe(false);
    expect(stored.wordVoice).toBe('male');
    // A plain load() (stray Retry) cannot lift the suspension.
    expect(await ctl.load()).toBe(false);
    expect(ctl.state.loaded).toBe(false);
    expect(ctl.update({ wordVoice: 'female' })).toBe(false);
    // Only the post-import reload lifts it, synced to storage.
    expect(await ctl.loadAfterReplace()).toBe(true);
    expect(ctl.state.settings).toEqual(stored);
    expect(ctl.update({ dailyNewWords: 7 })).toBe(true);
    await flush();
    expect(stored.dailyNewWords).toBe(7);
    expect(stored.wordVoice).toBe('male');
  });

  it('stale load failure does not stamp error over a newer suspend', async () => {
    let rejectLoad!: (e: Error) => void;
    const ctl = new SettingsController(
      () => new Promise<Settings>((_r, rej) => { rejectLoad = rej; }),
      async () => {},
    );
    const loading = ctl.load();
    const suspending = ctl.suspendForReplace();
    await flush();
    rejectLoad(new Error('io'));
    await loading;
    await suspending;
    expect(ctl.state.loaded).toBe(false);
    expect(ctl.state.loadError).toBe('');
  });

  it('two overlapping loads: only the latest applies', async () => {
    const releases: ((s: Settings) => void)[] = [];
    const ctl = new SettingsController(
      () => new Promise<Settings>((r) => { releases.push(r); }),
      async () => {},
    );
    const a = ctl.load();
    const b = ctl.load();
    await flush();
    releases[0]({ ...DEFAULT_SETTINGS, dailyNewWords: 3 });
    await a;
    // Older load completing must not enable editing before the
    // newer load lands.
    expect(ctl.state.loaded).toBe(false);
    expect(ctl.update({ dailyNewWords: 4 })).toBe(false);
    await flush();
    releases[1]({ ...DEFAULT_SETTINGS, dailyNewWords: 9 });
    await b;
    expect(ctl.state.loaded).toBe(true);
    expect(ctl.state.settings.dailyNewWords).toBe(9);
  });
});

function deps(bridge: any, synth?: any): AudioDeps {
  return {
    loadManifest: async () => ({ 'aud-x': { file: 'audio/aud-x.mp3' } }),
    createAudio: () => ({
      src: '', playbackRate: 1, preservesPitch: false,
      play: async () => {}, pause: () => {}, onended: null, onerror: null,
    }),
    synth: synth ?? { cancel() {}, speak() {}, getVoices: () => [] },
    utterance: (t: string) => ({ text: t }),
    bridge,
    baseUrl: '/',
  };
}

describe('review8 #2 old native completion cannot finish newer TTS', () => {
  it('native -> temporary -> delayed old __clipDone: still playing, owner stops', async () => {
    const calls: any[] = [];
    const utterances: any[] = [];
    const synth = {
      cancel() {},
      speak(u: any) { utterances.push(u); },
      getVoices: () => [],
    };
    const p = new AudioPlayer(deps({
      playClip: (path: string, rate: number, id: string) => calls.push([path, rate, id]),
      stopAudio: () => {},
      setClipRate: () => {},
    }, synth));
    const first = p.start({ audioId: 'aud-x', zh: '你好', rate: 1 });
    await first.result;
    expect(p.state.mode).toBe('native');
    const oldNativeId = calls[0][2];

    // Replace with temporary TTS (no audioId -> no native dispatch).
    const second = p.start({ zh: '谢谢', rate: 1 });
    await second.result;
    expect(p.state.mode).toBe('temporary');
    expect(p.state.status).toBe('playing');

    // Delayed completion of the stopped native clip.
    (globalThis as any).__clipDone(false, oldNativeId);
    expect(p.state.status).toBe('playing');
    expect(p.state.generation).toBe(second.generation);
    // Stale started/rate callbacks are likewise inert.
    (globalThis as any).__clipStarted(oldNativeId);
    (globalThis as any).__clipRateResult(false, oldNativeId, 0.5);
    expect(p.state.status).toBe('playing');
    expect(p.state.rate).toBe(1);
    // Owner can still stop the TTS clip.
    expect(p.stopGeneration(second.generation)).toBe(true);
    expect(p.state.status).toBe('idle');
  });

  it('native -> file -> delayed old __clipDone ignored', async () => {
    const calls: any[] = [];
    let bridge: any = {
      playClip: (path: string, rate: number, id: string) => calls.push([path, rate, id]),
      stopAudio: () => {},
    };
    const d = deps(bridge);
    const p = new AudioPlayer(d);
    const first = p.start({ audioId: 'aud-x', zh: '你好' });
    await first.result;
    const oldNativeId = calls[0][2];
    // Web/file playback next (bridge gone, as on web).
    (d as any).bridge = null;
    const second = p.start({ audioId: 'aud-x', zh: '你好' });
    await second.result;
    expect(p.state.mode).toBe('file');
    (globalThis as any).__clipDone(false, oldNativeId);
    expect(p.state.status).toBe('playing');
    expect(p.stopGeneration(second.generation)).toBe(true);
  });

  it('synchronous TTS cancel onend during retune restart does not idle the clip', async () => {
    const utterances: any[] = [];
    const synth = {
      cancel() { utterances[utterances.length - 1]?.onend?.(); },
      speak(u: any) { utterances.push(u); },
      getVoices: () => [],
    };
    const p = new AudioPlayer(deps(null, synth));
    const { generation } = p.start({ zh: '你好', rate: 1 });
    await flush();
    expect(p.state.status).toBe('playing');
    await p.setRate(0.75, generation);
    expect(p.state.status).toBe('playing');
    expect(p.state.generation).toBe(generation);
    expect(utterances).toHaveLength(2);
  });
});

describe('review8 audit: stale completions elsewhere', () => {
  it('concurrent ASR calls each get their own result by requestId', async () => {
    const ids: string[] = [];
    (globalThis as any).AndroidBridge = {
      recognizeSpeech: (id: string) => { ids.push(id); },
      getCapabilities: () => JSON.stringify({ asr: true }),
    };
    try {
      const a = recognize('zh-CN', 1000);
      const b = recognize('zh-CN', 1000);
      expect(ids).toHaveLength(2);
      // Answer out of order: neither caller is orphaned/misrouted.
      (globalThis as any).__asrResult(ids[1], '第二', 0.9);
      (globalThis as any).__asrResult(ids[0], '第一', 0.8);
      await expect(a).resolves.toMatchObject({ status: 'ok', transcript: '第一' });
      await expect(b).resolves.toMatchObject({ status: 'ok', transcript: '第二' });
    } finally {
      delete (globalThis as any).AndroidBridge;
    }
  });

  it('source guards: identity checks at audited completion points', () => {
    const app = readFileSync('src/app/App.tsx', 'utf8');
    expect(app).toContain('loadAfterReplace()');
    expect(app).toContain('seq !== refreshSeq.current');
    const card = readFileSync('src/app/DataCard.tsx', 'utf8');
    expect(card).toContain('isCurrentOp(op)');
    expect(card).toContain('consumed = true');
    const popup = readFileSync('src/engine/DictPopup.tsx', 'utf8');
    expect(popup).toContain('if (alive) setSaved');
    const java = readFileSync(
      'android/app/src/main/java/com/pandachinese/app/MainActivity.java', 'utf8');
    expect(java).toContain('if (gen != audioGen || mp != player) return;');
    const rec = readFileSync('src/engine/recorder.ts', 'utf8');
    expect(rec).toContain('nativePlayPending');
    expect(rec).toContain('gen === this.generation && this.requestId === requestId');
  });

  it('recorder restart during pending stop keeps new ownership', async () => {
    // Native bridge mock: stop never confirms until we say so.
    const started: string[] = [];
    (globalThis as any).AndroidBridge = {
      startRecord: (id: string) => {
        started.push(id);
        (globalThis as any).__recStarted(id);
      },
      stopRecord: () => {},
      cancelRecord: () => {},
    };
    try {
      const r = new Recorder('lesson:s1');
      await r.start();
      expect(r.state).toBe('recording');
      const stopping = r.stop(); // pending native confirmation
      // Same recorder starts a new take before stop resolves
      // (cancelActive inside start resolves the stop as cancelled).
      await r.start();
      await stopping;
      expect(r.state).toBe('recording');
      // New take's started callback was honoured (owner intact):
      // stopping it and confirming yields a ready take.
      const stopping2 = r.stop();
      (globalThis as any).__recDone(true, started[started.length - 1], 500);
      const rec = await stopping2;
      expect(rec?.native).toBe(true);
      expect(r.state).toBe('ready');
    } finally {
      delete (globalThis as any).AndroidBridge;
    }
  });
});
