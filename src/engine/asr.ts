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
  return new Promise<AsrResult>((resolve) => {
    const w = globalThis as BridgeCallbacks;
    const timer = setTimeout(() => resolve({ status: 'error', reason: 'timeout' }), timeoutMs);
    w.__asrResult = (id, transcript, confidence) => {
      if (id !== requestId) return;
      clearTimeout(timer);
      resolve({ status: 'ok', transcript, confidence });
    };
    w.__asrError = (id, reason) => {
      if (id !== requestId) return;
      clearTimeout(timer);
      resolve(reason === 'unavailable'
        ? { status: 'unavailable', reason }
        : { status: 'error', reason });
    };
    bridge.recognizeSpeech!(requestId, lang, timeoutMs);
  });
}
