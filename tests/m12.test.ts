import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { AudioPlayer, clampRate, type AudioDeps } from '../src/engine/audio';
import {
  advanceFromNpc, chooseResponse, finishShadow, initRoleplay, roleplaySummary,
} from '../src/engine/roleplay';
import { recorderTransition } from '../src/engine/recorder';
import { recognize } from '../src/engine/asr';
import { loadBundle } from '../tools/validate-content';

function fakeDeps(manifest: Record<string, { file: string }> = {}) {
  const spoken: any[] = [];
  const elements: any[] = [];
  const deps: AudioDeps = {
    loadManifest: async () => manifest,
    createAudio: (src) => {
      const el: any = {
        src, playbackRate: 1, preservesPitch: false,
        onended: null, onerror: null, paused: false,
        play: async () => {}, pause() { this.paused = true; },
      };
      elements.push(el);
      return el;
    },
    synth: {
      cancel() {}, getVoices: () => [{ lang: 'zh-CN' }],
      speak(u: any) { spoken.push(u); },
    },
    utterance: (t: string) => ({ text: t }),
    bridge: undefined,
    baseUrl: '/',
  };
  return { deps, spoken, elements };
}

describe('AudioPlayer', () => {
  it('temporary voice fallback when no generated file, labelled mode', async () => {
    const { deps, spoken } = fakeDeps();
    const p = new AudioPlayer(deps);
    const r = await p.play({ audioId: 'aud-x', zh: '你好', rate: 1 });
    expect(r.mode).toBe('temporary');
    expect(spoken[0].text).toBe('你好');
    expect(p.state.status).toBe('playing');
  });

  it('file playback with 0.75x pitch-preserving rate, replay, live setRate', async () => {
    const { deps, elements } = fakeDeps({ 'aud-x': { file: 'audio/aud-x.mp3' } });
    const p = new AudioPlayer(deps);
    const r = await p.play({ audioId: 'aud-x', zh: '你好', rate: 0.75 });
    expect(r.mode).toBe('file');
    expect(elements[0].src).toBe('/audio/aud-x.mp3');
    expect(elements[0].playbackRate).toBe(0.75);
    expect(elements[0].preservesPitch).toBe(true);
    await p.setRate(1);
    expect(elements[0].playbackRate).toBe(1);
    await p.replay(0.75);
    expect(elements).toHaveLength(2);
    expect(elements[1].playbackRate).toBe(0.75);
    expect(clampRate(9)).toBe(1.5);
    expect(clampRate(0)).toBe(1);
  });

  it('generation token: stale ended callback cannot stop current clip', async () => {
    const { deps, elements } = fakeDeps({
      'aud-a': { file: 'audio/a.mp3' }, 'aud-b': { file: 'audio/b.mp3' },
    });
    const p = new AudioPlayer(deps);
    await p.play({ audioId: 'aud-a', zh: '一' });
    const staleEnded = elements[0].onended;
    await p.play({ audioId: 'aud-b', zh: '二' });
    // Superseded element's handlers are detached (review8 audit),
    // and even invoking the captured stale handler is inert.
    expect(elements[0].onended).toBeNull();
    staleEnded();
    expect(p.state.status).toBe('playing');
    expect(p.state.audioId).toBe('aud-b');
    elements[1].onended();
    expect(p.state.status).toBe('idle');
    await p.play({ audioId: 'aud-a', zh: '一' });
    p.stop(); // leaving page
    expect(p.state.status).toBe('idle');
    expect(elements[2].paused).toBe(true);
  });
});

describe('roleplay state machine (real L1 block)', () => {
  const bundle = loadBundle();
  const lesson = bundle.lessons.find((l: any) => l.lessonId === 'hsk1-01');
  const block = lesson.blocks.find((b: any) => b.type === 'roleplay');

  it('npc -> wrong choice feedback+retry -> correct -> shadow -> ... -> done', () => {
    let s = initRoleplay(block);
    expect(s.phase).toBe('npc');
    s = advanceFromNpc(block, s);
    expect(s.phase).toBe('choose');
    const wrong = block.nodes.find((n: any) => n.id === s.nodeId)
      .choices.find((c: any) => !c.correct);
    const out = chooseResponse(block, s, wrong.id);
    expect(out.correct).toBe(false);
    expect(out.state.phase).toBe('choose'); // retry same node
    expect(out.state.feedbackEn).toBeTruthy();
    s = out.state;
    const right = block.nodes.find((n: any) => n.id === s.nodeId)
      .choices.find((c: any) => c.correct);
    s = chooseResponse(block, s, right.id).state;
    expect(s.phase).toBe('shadow');
    s = finishShadow(block, s, true);
    expect(s.phase).toBe('npc');
    expect(s.recorded).toHaveLength(1);
    // second turn, skip shadow
    s = advanceFromNpc(block, s);
    const right2 = block.nodes.find((n: any) => n.id === s.nodeId)
      .choices.find((c: any) => c.correct);
    s = chooseResponse(block, s, right2.id).state;
    s = finishShadow(block, s, false);
    expect(s.phase).toBe('done');
    expect(s.skipped).toHaveLength(1);
    expect(roleplaySummary(block, s)).toContain('2 turns');
    // state is JSON-serializable for IndexedDB resume
    expect(JSON.parse(JSON.stringify(s)).phase).toBe('done');
  });
});

describe('recording degradation + ASR', () => {
  it('denied/unavailable are explicit states, reset recovers', () => {
    expect(recorderTransition('idle', 'denied')).toBe('denied');
    expect(recorderTransition('idle', 'unavailable')).toBe('unavailable');
    expect(recorderTransition('denied', 'reset')).toBe('idle');
    expect(recorderTransition('recording', 'stopped')).toBe('ready');
    expect(recorderTransition('idle', 'stopped')).toBe('idle');
  });
  it('ASR returns unavailable (no fake score) without native bridge', async () => {
    const r = await recognize();
    expect(r.status).toBe('unavailable');
  });
});

describe('gen-audio.py dry-run', () => {
  it('reports 1554 entries (990 course/mock + 564 bonus/drill/male), dual voices, no API', () => {
    const out = execFileSync('python3', ['tools/gen-audio.py', '--dry-run'],
      { cwd: process.cwd(), encoding: 'utf-8' });
    expect(out).toContain('entries: 1554');
    expect(out).toContain('zh-CN-XiaoxiaoNeural');
    expect(out).toContain('zh-CN-YunxiNeural');
    expect(out).toContain('hsk1 lessons 1-30');
    expect(out).toContain('TOTAL (actual planned entries)');
    expect(out).toContain('dry-run: no API called');
  });
});
