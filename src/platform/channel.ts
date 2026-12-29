/**
 * Distribution channel, injected at build time via VITE_PANDA_CHANNEL
 * (tools/build-apk.sh sets it; plain Web builds default to "web").
 *
 * - direct: sideload APK; in-app dual-source update check allowed.
 * - play:   Google Play (.aab); NO in-app self-update and no
 *           REQUEST_INSTALL_PACKAGES -- updates come from Play.
 * - web:    browser PWA; no native update check.
 */
export type Channel = 'direct' | 'play' | 'web';

export function normalizeChannel(raw: unknown): Channel {
  return raw === 'play' || raw === 'direct' ? raw : 'web';
}

export const CHANNEL: Channel = normalizeChannel(
  (import.meta as any).env?.VITE_PANDA_CHANNEL,
);

export const IS_PLAY = CHANNEL === 'play';

/** Only the direct channel may offer in-app update checks. */
export function updateCheckAllowed(channel: Channel = CHANNEL): boolean {
  return channel === 'direct';
}
