/**
 * Android WebView bridge contract (implemented natively in M1.4 shell,
 * reusing the Little Panda AndroidBridge + window.__* callback pattern).
 * Every async callback carries a requestId so stale callbacks from a
 * previous clip/recording can be ignored (generation token).
 * On Web none of this exists and callers degrade gracefully.
 */
export interface AndroidBridge {
  isNative?: () => boolean;
  version?: () => string;
  getCapabilities?: () => string; // JSON {asr, recorder, filePicker, ...}
  /** Play a bundled asset clip, e.g. "audio/aud-hsk1-01-dlg-01.mp3". */
  playClip?: (path: string, rate: number, requestId: string) => void;
  stopAudio?: () => void;
  startRecord?: (requestId: string) => void;
  stopRecord?: (requestId: string) => void;
  playRecording?: (rate: number, requestId: string) => void;
  /** Reserved ASR: V1 native side returns unavailable via __asrError. */
  recognizeSpeech?: (requestId: string, lang: string, timeoutMs: number) => void;
  /** Open an https URL in the system browser. Native side enforces a
   *  host allowlist; arbitrary URLs are refused. */
  openUrl?: (url: string) => void;
  exitApp?: () => void;
  /** Share a backup JSON document via the system share sheet. */
  shareBackup?: (json: string, filename: string) => void;
  /** Pick a backup file; result via __backupPicked(ok, requestId, text). */
  pickBackupFile?: (requestId: string) => void;
  /** Dual-source (GitHub+Gitee) update check; result via
   *  __updateResult(requestId, json). Returns not-configured until the
   *  release repositories exist -- no fabricated links. */
  checkUpdate?: (requestId: string) => void;
}

export interface BridgeCallbacks {
  __clipDone?: (ok: boolean, requestId: string) => void;
  __recDone?: (ok: boolean, requestId: string, durationMs?: number) => void;
  __recError?: (requestId: string, reason: string) => void;
  __asrResult?: (requestId: string, transcript: string, confidence: number) => void;
  __asrError?: (requestId: string, reason: string) => void;
  __backupPicked?: (ok: boolean, requestId: string, text: string) => void;
  __updateResult?: (requestId: string, json: string) => void;
  /** Android back button: return true when handled in-app. */
  __back?: () => boolean;
}

export function getBridge(): AndroidBridge | undefined {
  return (globalThis as any).AndroidBridge as AndroidBridge | undefined;
}

export function bridgeCapabilities(): {
  asr: boolean; recorder: boolean; nativeAudio: boolean;
  filePicker: boolean; share: boolean; updateCheck: boolean;
} {
  const b = getBridge();
  let parsed: any = {};
  try { parsed = b?.getCapabilities ? JSON.parse(b.getCapabilities()) : {}; } catch { /* ignore */ }
  return {
    asr: !!parsed.asr,
    recorder: !!parsed.recorder || !!b?.startRecord,
    nativeAudio: !!b?.playClip,
    filePicker: !!parsed.filePicker || !!b?.pickBackupFile,
    share: !!parsed.share || !!b?.shareBackup,
    updateCheck: !!parsed.updateCheck || !!b?.checkUpdate,
  };
}

export function isNativeApp(): boolean {
  const b = getBridge();
  try { return !!b?.isNative?.(); } catch { return !!b; }
}

/** Open an external https link (credits etc.): native allowlisted
 *  bridge inside the APK, a new tab on Web. */
export function openExternal(url: string): void {
  const full = /^https?:\/\//.test(url) ? url : `https://${url}`;
  const b = getBridge();
  if (b?.openUrl) b.openUrl(full);
  else (globalThis as any).open?.(full, '_blank', 'noopener');
}

let seq = 0;
export function nextRequestId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now()}-${seq}`;
}
