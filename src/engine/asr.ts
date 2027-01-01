/**
 * ASR protocol (M1.2): reserved interface only. V1 has no speech
 * recognition -- recognize() returns {status:'unavailable'} and the UI
 * degrades to recording playback + self-rating. No fake scores, ever.
 * When a native recognizer lands (system SpeechRecognizer or an
 * offline model), only the bridge side changes.
 */
import { bridgeCapabilities, getBridge, nextRequestId, type BridgeCallbacks } from '../platform/bridge';

export type AsrResult =
  | { status: 'unavailable'; reason: string }
  | { status: 'ok'; transcript: string; confidence: number }
  | { status: 'error'; reason: string };

export async function recognize(
  lang = 'zh-CN', timeoutMs = 8000,
): Promise<AsrResult> {
  const bridge = getBridge();
  if (!bridge?.recognizeSpeech || !bridgeCapabilities().asr) {
    return { status: 'unavailable', reason: 'Speech recognition is not available in this version — compare your recording and rate yourself.' };
  }
  const requestId = nextRequestId('asr');
  installAsrDispatchers();
  return new Promise<AsrResult>((resolve) => {
    const timer = setTimeout(() => {
      asrPending.delete(requestId);
      resolve({ status: 'error', reason: 'timeout' });
    }, timeoutMs);
    asrPending.set(requestId, (r) => { clearTimeout(timer); resolve(r); });
    bridge.recognizeSpeech!(requestId, lang, timeoutMs);
  });
}

/** Route native ASR callbacks by requestId through ONE dispatcher
 *  (review8 audit): overwriting the globals per call orphaned a
 *  concurrent first caller until its timeout, and its late result
 *  could then surface in the wrong place. */
const asrPending = new Map<string, (r: AsrResult) => void>();
let asrDispatchersInstalled = false;
function installAsrDispatchers() {
  if (asrDispatchersInstalled) return;
  asrDispatchersInstalled = true;
  const w = globalThis as BridgeCallbacks;
  w.__asrResult = (id, transcript, confidence) => {
    const done = asrPending.get(id);
    asrPending.delete(id);
    done?.({ status: 'ok', transcript, confidence });
  };
  w.__asrError = (id, reason) => {
    const done = asrPending.get(id);
    asrPending.delete(id);
    done?.(reason === 'unavailable'
      ? { status: 'unavailable', reason }
      : { status: 'error', reason });
  };
}
