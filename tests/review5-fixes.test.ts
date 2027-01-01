import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { AudioPlayer, type AudioDeps } from '../src/engine/audio';
import { Recorder } from '../src/engine/recorder';
import { MAX_BACKUP_BYTES, backupTooLarge } from '../src/data/backup';
// @ts-ignore -- plain .mjs build helper
import { renderServiceWorker } from '../tools/precache.mjs';

afterEach(() => {
  delete (globalThis as any).AndroidBridge;
  vi.useRealTimers();
});

function nativeDeps(bridge: any): AudioDeps {
  return {
    loadManifest: async () => ({ 'aud-x': { file: 'audio/aud-x.mp3' } }),
    createAudio: () => ({
      src: '', playbackRate: 1, preservesPitch: false,
      play: async () => {}, pause: () => {}, onended: null, onerror: null,
    }),
    synth: { cancel() {}, speak() {}, getVoices: () => [] },
    utterance: (t: string) => ({ text: t }),
    bridge,
    baseUrl: '/',
  };
}

describe('review5 #4 native live rate change', () => {
  it('setRate retunes the live native clip for its generation', async () => {
    const calls: any[] = [];
    const bridge = {
      playClip: (path: string, rate: number, id: string) => calls.push(['play', path, rate, id]),
      setClipRate: (rate: number, id: string) => calls.push(['rate', rate, id]),
      stopAudio: () => {},
    };
    const p = new AudioPlayer(nativeDeps(bridge));
    const r = await p.play({ audioId: 'aud-x', zh: '你好', rate: 1 });
    expect(r.mode).toBe('native');
    await p.setRate(0.75);
    expect(calls).toContainEqual(['rate', 0.75, `clip-${r.generation}`]);
    expect(p.state.rate).toBe(0.75);
    expect(p.state.status).toBe('playing');
  });

  it('without setClipRate bridge, setRate replays at the new rate', async () => {
    const calls: any[] = [];
    const bridge = {
      playClip: (path: string, rate: number, id: string) => calls.push([path, rate, id]),
      stopAudio: () => {},
    };
    const p = new AudioPlayer(nativeDeps(bridge));
    await p.play({ audioId: 'aud-x', zh: '你好', rate: 1 });
    await p.setRate(0.75);
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toBe(0.75);
  });
});

describe('review5 #5/#8 stop ownership + lifecycle callback', () => {
  // Ownership is by generation since review6 #5 (stopIf by audioId
  // could stop a newer same-clip playback; see review6 tests).
  it('stopGeneration only stops the caller\'s own clip', async () => {
    const p = new AudioPlayer(nativeDeps({
      playClip: () => {}, stopAudio: () => {},
    }));
    const r = await p.play({ audioId: 'aud-x', zh: '你好' });
    expect(p.stopGeneration(r.generation + 99)).toBe(false);
    expect(p.state.status).toBe('playing'); // other clip untouched
    expect(p.stopGeneration(r.generation)).toBe(true);
    expect(p.state.status).toBe('idle');
  });

  it('native lifecycle __clipDone(false, id) idles only the matching generation', async () => {
    const p = new AudioPlayer(nativeDeps({
      playClip: () => {}, stopAudio: () => {},
    }));
    const r = await p.play({ audioId: 'aud-x', zh: '你好' });
    (globalThis as any).__clipDone(false, 'clip-9999'); // stale
    expect(p.state.status).toBe('playing');
    (globalThis as any).__clipDone(false, `clip-${r.generation}`); // background stop
    expect(p.state.status).toBe('idle');
  });
});

describe('review5 #9 recording stop failure / timeout', () => {
  function nativeBridge() {
    const bridge: any = {
      startRecord: (id: string) => {
        bridge.lastId = id;
        queueMicrotask(() => (globalThis as any).__recStarted(id));
      },
      stopRecord: () => {},
      cancelRecord: () => {},
    };
    (globalThis as any).AndroidBridge = bridge;
    return bridge;
  }

  it('__recDone(false) enters error, never ready', async () => {
    const bridge = nativeBridge();
    const rec = new Recorder('s1');
    await rec.start();
    await vi.waitFor(() => expect(rec.state).toBe('recording'));
    const stopping = rec.stop();
    (globalThis as any).__recDone(false, bridge.lastId, 0);
    expect(await stopping).toBeNull();
    expect(rec.state).toBe('error');
    expect(rec.recording).toBeNull();
  });

  it('stop timeout (no native reply) enters error, never ready', async () => {
    vi.useFakeTimers();
    nativeBridge();
    const rec = new Recorder('s2');
    await rec.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(rec.state).toBe('recording');
    const stopping = rec.stop();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await stopping).toBeNull();
    expect(rec.state).toBe('error');
    expect(rec.recording).toBeNull();
  });

  it('__recDone(true) still becomes ready', async () => {
    const bridge = nativeBridge();
    const rec = new Recorder('s3');
    await rec.start();
    await vi.waitFor(() => expect(rec.state).toBe('recording'));
    const stopping = rec.stop();
    (globalThis as any).__recDone(true, bridge.lastId, 1200);
    const take = await stopping;
    expect(rec.state).toBe('ready');
    expect(take?.durationMs).toBe(1200);
  });
});

describe('review5 #10 web Blob URL lifecycle', () => {
  it('re-record and sentence switch revoke the previous URL', async () => {
    const revoked: string[] = [];
    let n = 0;
    const realURL = (globalThis as any).URL;
    (globalThis as any).URL = {
      ...realURL,
      createObjectURL: () => `blob:take-${++n}`,
      revokeObjectURL: (u: string) => revoked.push(u),
    };
    const realNavigator = (globalThis as any).navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
        },
      },
    });
    (globalThis as any).MediaRecorder = class {
      ondataavailable: any = null;
      onstop: any = null;
      mimeType = 'audio/webm';
      start() { this.ondataavailable?.({ data: new Blob(['x']) }); }
      stop() { this.onstop?.(); }
    };
    try {
      const rec = new Recorder('web:a');
      await rec.start();
      await rec.stop();
      expect(rec.state).toBe('ready');
      expect(rec.recording?.url).toBe('blob:take-1');
      await rec.start(); // re-record same sentence
      expect(revoked).toContain('blob:take-1');
      await rec.stop();
      expect(rec.recording?.url).toBe('blob:take-2');
      rec.setRecordingId('web:b'); // switch sentence
      expect(revoked).toContain('blob:take-2');
      expect(rec.recording).toBeNull();
    } finally {
      (globalThis as any).URL = realURL;
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true, value: realNavigator,
      });
      delete (globalThis as any).MediaRecorder;
    }
  });
});

describe('review5 #2 backup size policy', () => {
  it('one 64 MiB cap, measured in UTF-8 bytes', () => {
    expect(MAX_BACKUP_BYTES).toBe(64 * 1024 * 1024);
    expect(backupTooLarge('{"a":1}')).toBe(false);
    expect(backupTooLarge('x'.repeat(MAX_BACKUP_BYTES + 1))).toBe(true);
    // Multibyte text counts bytes, not characters.
    expect(backupTooLarge('你'.repeat(Math.floor(MAX_BACKUP_BYTES / 3) + 1))).toBe(true);
  });

  it('native cap mirrors the frontend cap', () => {
    const java = readFileSync(
      'android/app/src/main/java/com/pandachinese/app/MainActivity.java', 'utf8');
    expect(java).toContain('MAX_BACKUP_BYTES = 64L * 1024 * 1024');
  });
});

describe('review5 #7 SW activate cache scope', () => {
  it('deletes only this app\'s superseded caches', () => {
    const sw: string = renderServiceWorker(['./', './index.html'], 'v5test');
    expect(sw).toContain("k.startsWith('panda-chinese-shell-') && k !== CACHE");
    expect(sw).not.toContain('keys.filter((k) => k !== CACHE)');
  });
});

describe('review5 #0/#1/#3 source guards', () => {
  const app = readFileSync('src/app/App.tsx', 'utf8');
  const lesson = readFileSync('src/engine/LessonPlayer.tsx', 'utf8');
  const review = readFileSync('src/engine/ReviewPage.tsx', 'utf8');
  const dataCard = readFileSync('src/app/DataCard.tsx', 'utf8');
  const java = readFileSync(
    'android/app/src/main/java/com/pandachinese/app/MainActivity.java', 'utf8');

  it('header uses the duo icon image, no single-panda emoji logo', () => {
    expect(app).toContain('src="icons/icon-192.png"');
    expect(app).not.toContain('🐼');
  });

  it('storage failures are surfaced, not swallowed', () => {
    // Rollback lives in SettingsController since review6 #1
    // (last-committed, serialised); App must route through it and
    // never swallow a settings load failure again.
    expect(app).toContain('SettingsController');
    expect(app).not.toContain('getSettings().then(setSettings).catch(() => {})');
    const ctl = readFileSync('src/app/settings-controller.ts', 'utf8');
    expect(ctl).toContain('Could not save that setting');
    expect(lesson).toContain('Retry save');
    expect(lesson).not.toContain('putProgress(p as unknown as Record<string, unknown>).catch(() => {})');
    expect(review).toContain('Could not load your review queue');
    expect(review).not.toContain('load().catch(() => setQueue([]))');
  });

  it('share result is awaited via requestId callback', () => {
    expect(dataCard).toContain('__backupShared');
    expect(dataCard).toContain('Share sheet opened');
    expect(dataCard).not.toContain('Backup ready');
    expect(java).toContain('__backupShared');
    expect(java).toContain('setClipRate');
    expect(java).toContain('currentClipRequestId');
  });
});
