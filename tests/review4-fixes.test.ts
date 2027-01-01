import { afterEach, describe, expect, it, vi } from 'vitest';
import { Recorder } from '../src/engine/recorder';

afterEach(() => {
  delete (globalThis as any).AndroidBridge;
  vi.useRealTimers();
});

describe('review4 recorder: permission-query catch generation guard', () => {
  it('stale query rejection does not deny a restarted recording', async () => {
    const realNavigator = (globalThis as any).navigator;
    let rejectQuery: (e: any) => void = () => {};
    let gumCalls = 0;
    const track = { stop: vi.fn() };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: () => {
            gumCalls++;
            if (gumCalls === 1) {
              const e: any = new Error('denied');
              e.name = 'NotAllowedError';
              return Promise.reject(e);
            }
            return Promise.resolve({ getTracks: () => [track] });
          },
        },
        permissions: {
          query: () => new Promise((_res, rej) => { rejectQuery = rej; }),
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
      const a = new Recorder('web:s1');
      const first = a.start(); // denied, then parks in permissions.query
      // Let the first start reach the pending query.
      await vi.waitFor(() => expect(gumCalls).toBe(1));
      await Promise.resolve();
      const second = a.start(); // restart same recorder/request
      await second;
      expect(a.state).toBe('recording');
      rejectQuery(new Error('permissions API failed')); // stale catch
      await first;
      // Old failure must not mark the live recording denied,
      // release ownership, or stop its stream.
      expect(a.state).toBe('recording');
      expect(track.stop).not.toHaveBeenCalled();
      const take = await a.stop();
      expect(a.state).toBe('ready');
      expect(take?.recordingId).toBe('web:s1');
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true, value: realNavigator,
      });
      delete (globalThis as any).MediaRecorder;
    }
  });
});

describe('review4 recorder: background cancel during stop', () => {
  function fakeBridge() {
    const calls: any[] = [];
    (globalThis as any).AndroidBridge = {
      startRecord: (requestId: string, recordingId?: string) =>
        calls.push(['start', requestId, recordingId]),
      stopRecord: (requestId: string) => calls.push(['stop', requestId]),
      // note: native never replies __recDone in these tests
      cancelRecord: (requestId?: string) => calls.push(['cancel', requestId]),
      playRecording: (rate: number, requestId: string, recordingId?: string) =>
        calls.push(['play', recordingId]),
    };
    return calls;
  }

  it('stop then __recStopped cancel -> idle, timeout never marks ready', async () => {
    vi.useFakeTimers();
    const calls = fakeBridge();
    const a = new Recorder('hsk1-01:s1');
    await a.start();
    const reqA = calls.find((c) => c[0] === 'start')[1];
    (globalThis as any).__recStarted(reqA);
    expect(a.state).toBe('recording');

    const stopPromise = a.stop(); // native stop in flight
    // User backgrounds the app immediately: lifecycle cancel for
    // the SAME request arrives during the stop.
    (globalThis as any).__recStopped('paused', reqA);
    await expect(stopPromise).resolves.toBeNull();
    expect(a.state).toBe('idle');
    expect(a.recording).toBeNull();

    await vi.advanceTimersByTimeAsync(2500); // old 2s timeout window
    expect(a.state).toBe('idle'); // not resurrected to 'ready'
    expect(a.recording).toBeNull();
  });

  it('legacy __recStopped without id during stop also cancels', async () => {
    vi.useFakeTimers();
    const calls = fakeBridge();
    const a = new Recorder('hsk1-01:s1');
    await a.start();
    const reqA = calls.find((c) => c[0] === 'start')[1];
    (globalThis as any).__recStarted(reqA);
    const stopPromise = a.stop();
    (globalThis as any).__recStopped('stopped'); // owner path, no id
    await expect(stopPromise).resolves.toBeNull();
    expect(a.state).toBe('idle');
    await vi.advanceTimersByTimeAsync(2500);
    expect(a.state).toBe('idle');
  });

  it('stale __recStopped for an old request does not cancel a newer stop', async () => {
    vi.useFakeTimers();
    const calls = fakeBridge();
    const a = new Recorder('hsk1-01:s1');
    await a.start();
    const reqOld = calls.filter((c) => c[0] === 'start')[0][1];
    (globalThis as any).__recStarted(reqOld);
    a.dispose();

    await a.start();
    const reqNew = calls.filter((c) => c[0] === 'start').at(-1)[1];
    (globalThis as any).__recStarted(reqNew);
    expect(a.state).toBe('recording');
    const stopPromise = a.stop();
    (globalThis as any).__recStopped('paused', reqOld); // stale id
    // New stop still completes normally when native confirms it
    // (review5 #9: timeout alone no longer counts as success).
    (globalThis as any).__recDone(true, reqNew, 900);
    await vi.advanceTimersByTimeAsync(2100);
    const take = await stopPromise;
    expect(a.state).toBe('ready');
    expect(take?.recordingId).toBe('hsk1-01:s1');
  });
});
