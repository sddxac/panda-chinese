/**
 * Gentle haptic feedback (M2 spec): ONE very light short tap, only at
 * two moments -- finishing the last stroke of a character, and
 * clearing today's review queue. Native bridge vibrate() inside the
 * APK, navigator.vibrate on Web, silent everywhere else. Gated by the
 * `haptics` setting (default on); callers pass the current setting.
 */
import { getBridge } from './bridge';

/** Very light: 12ms is a tick, not a buzz. */
export const HAPTIC_MS = 12;

export function hapticTap(enabled: boolean, ms: number = HAPTIC_MS): boolean {
  if (!enabled) return false;
  try {
    const bridge = getBridge();
    if (bridge?.vibrate) {
      bridge.vibrate(ms);
      return true;
    }
    const nav = (globalThis as any).navigator;
    if (nav?.vibrate) {
      nav.vibrate(ms);
      return true;
    }
  } catch { /* haptics must never break learning flow */ }
  return false;
}
