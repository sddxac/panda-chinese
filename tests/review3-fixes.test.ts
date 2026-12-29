import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FsrsCard } from '../src/data/types';
import { buildReviewQueue } from '../src/engine/fsrs-queue';
import {
  applyRating, earliestKnownStudy, newCard, queueFromCards,
} from '../src/engine/fsrs';
import { Recorder } from '../src/engine/recorder';

const DEC28 = new Date('2026-12-28T09:00:00Z');
const DEC29 = new Date('2026-12-29T09:00:00Z');

afterEach(() => {
  delete (globalThis as any).AndroidBridge;
  vi.useRealTimers();
});

describe('review3 FSRS: backfill excludes createdAt', () => {
  it('card created Dec 28, first studied Dec 29 counts as today\'s new word', () => {
    // Legacy shape: created yesterday, never reviewed, no stamp.
    const legacy: FsrsCard = {
      ...newCard('w-nihao', 'meaning', 'lesson', 'hsk1-01', DEC28),
      firstReviewedAt: null,
    };
    expect(legacy.createdAt).toBe(DEC28.toISOString());
    // createdAt alone is NOT study evidence.
    expect(earliestKnownStudy(legacy)).toBeNull();
    const studied = applyRating(legacy, 3, DEC29, earliestKnownStudy(legacy));
    expect(studied.firstReviewedAt).toBe(DEC29.toISOString());
    // And it consumes one of today's 6 new-word slots.
    const q = queueFromCards([studied], DEC29, 6);
    expect(q.newAllowance).toBe(5);
  });

  it('real past study still backfills from lastReview, not createdAt', () => {
    const studied = applyRating(
      newCard('w-wo', 'meaning', 'lesson', 'hsk1-01', DEC28), 3, DEC28);
    const legacy: FsrsCard = { ...studied, firstReviewedAt: null };
    expect(earliestKnownStudy(legacy)).toBe(DEC28.toISOString());
    expect(applyRating(legacy, 3, DEC29).firstReviewedAt)
      .toBe(DEC28.toISOString());
  });
});

describe('review3 queue: separator chosen by current remaining count', () => {
  it('due A x3 + new B x1, C x3 -> A C A C A B C, no same-word adjacency', () => {
    const dueCard = (s: any): FsrsCard => ({
      ...newCard('w-a', s, 'lesson', 'hsk1-01', DEC28),
      state: 2, reps: 2, lastReview: DEC28.toISOString(),
      firstReviewedAt: DEC28.toISOString(), due: DEC28.toISOString(),
    });
    const due = (['meaning', 'listening', 'pinyin-tone'] as const).map(dueCard);
    // B deliberately first in the fresh list: a pre-buried head pick
    // would separate with B and strand C siblings together.
    const fresh = [
      newCard('w-b', 'meaning', 'lesson', 'hsk1-01', DEC29),
      ...(['meaning', 'listening', 'pinyin-tone'] as const)
        .map((s) => newCard('w-c', s, 'lesson', 'hsk1-01', DEC29)),
    ];
    const queue = buildReviewQueue(due, fresh, 6);
    expect(queue.map((c) => c.dictId)).toEqual(
      ['w-a', 'w-c', 'w-a', 'w-c', 'w-a', 'w-b', 'w-c']);
    for (let i = 1; i < queue.length; i++) {
      expect(queue[i].dictId).not.toBe(queue[i - 1].dictId);
    }
  });
});

describe('review3 recorder: ownership release + generation guards', () => {
  function fakeBridge(stopReplies = true) {
    const calls: any[] = [];
    (globalThis as any).AndroidBridge = {
      startRecord: (requestId: string, recordingId?: string) =>
        calls.push(['start', requestId, recordingId]),
      stopRecord: (requestId: string) => {
        calls.push(['stop', requestId]);
        if (stopReplies) (globalThis as any).__recDone?.(true, requestId, 900);
      },
      cancelRecord: (requestId?: string) => calls.push(['cancel', requestId]),
      playRecording: (rate: number, requestId: string, recordingId?: string) =>
        calls.push(['play', recordingId]),
    };
    return calls;
  }
  const starts = (calls: any[]) => calls.filter((c) => c[0] === 'start');

  it('completed take A stays playable after recording B (owner released on ready)', async () => {
    const calls = fakeBridge();
    const a = new Recorder('hsk1-01:s1');
    const b = new Recorder('hsk1-01:s2');
    await a.start();
    (globalThis as any).__recStarted(starts(calls)[0][1]);
    const takeA = await a.stop();
    expect(a.state).toBe('ready');
    expect(takeA?.recordingId).toBe('hsk1-01:s1');

    await b.start(); // takeover must NOT clear A's completed take
    expect(a.state).toBe('ready');
    expect(a.recording?.recordingId).toBe('hsk1-01:s1');
    expect(a.playMine()).toBe(true);
    expect(calls).toContainEqual(['play', 'hsk1-01:s1']);

    (globalThis as any).__recStarted(starts(calls).at(-1)[1]);
    await b.stop();
    expect(b.state).toBe('ready');
    expect(a.state).toBe('ready');
    expect(a.playMine()).toBe(true);
  });

  it('stale stop timeout does not overwrite a newer takeover state', async () => {
    vi.useFakeTimers();
    const calls = fakeBridge(false); // native never replies to stop
    const a = new Recorder('hsk1-01:s1');
    const b = new Recorder('hsk1-01:s2');
    await a.start();
    (globalThis as any).__recStarted(starts(calls)[0][1]);
    expect(a.state).toBe('recording');
    const stopPromise = a.stop(); // waits on the 2s timeout
    await b.start(); // takeover cancels A's in-flight operation
    expect(a.state).toBe('idle');
    (globalThis as any).__recStarted(starts(calls).at(-1)[1]);
    expect(b.state).toBe('recording');
    await vi.advanceTimersByTimeAsync(2100); // old timeout fires
    await expect(stopPromise).resolves.toBeNull();
    expect(a.state).toBe('idle'); // not resurrected to 'ready'
    expect(a.recording).toBeNull();
    expect(b.state).toBe('recording'); // newer state untouched
  });

  it('cancel is bound to the cancelling requestId', async () => {
    const calls = fakeBridge();
    const a = new Recorder('hsk1-01:s1');
    await a.start();
    const reqA = starts(calls)[0][1];
    a.dispose();
    expect(calls).toContainEqual(['cancel', reqA]);
  });

  it('stale web getUserMedia resolution never starts recording', async () => {
    const resolvers: Array<(s: any) => void> = [];
    const tracks: any[] = [];
    const mkStream = () => {
      const track = { stop: vi.fn() };
      tracks.push(track);
      return { getTracks: () => [track] };
    };
    const realNavigator = (globalThis as any).navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: () => new Promise((res) => resolvers.push(res)),
        },
      },
    });
    (globalThis as any).MediaRecorder = class {
      ondataavailable: any = null;
      onstop: any = null;
      mimeType = 'audio/webm';
      start() {}
      stop() { this.onstop?.(); }
    };
    try {
      const a = new Recorder('web:s1');
      const b = new Recorder('web:s2');
      const startA = a.start();
      const startB = b.start(); // takeover while A awaits permission
      expect(a.state).toBe('idle');
      resolvers[0](mkStream()); // A's permission resolves late
      await startA;
      expect(a.state).toBe('idle'); // stale generation: no recording
      expect(tracks[0].stop).toHaveBeenCalled(); // stream released
      resolvers[1](mkStream());
      await startB;
      expect(b.state).toBe('recording');
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true, value: realNavigator,
      });
      delete (globalThis as any).MediaRecorder;
    }
  });
});
