import { DEFAULT_SETTINGS, type Settings } from '../data/types';

/**
 * Settings load/save state machine (review6 #1).
 *
 * The old code swallowed getSettings() failures and rolled failed
 * saves back to a render snapshot:
 *  - a failed initial read showed defaults, and the first edit then
 *    persisted those defaults over the user's real preferences;
 *  - two rapid edits whose saves both failed rolled back to a
 *    snapshot that already contained the first unsaved edit, so the
 *    UI showed e.g. male voice while storage still said female.
 *
 * This controller fixes both:
 *  - editing is refused until a load has succeeded (loadError +
 *    retryLoad() instead of silent defaults);
 *  - saves are serialised, and rollback always targets the last
 *    COMMITTED settings (last snapshot storage confirmed), never an
 *    arbitrary render snapshot. A failure only rolls the UI back
 *    when no newer edit is queued behind it -- the newer snapshot
 *    includes the older edit, so its outcome decides the final UI.
 */
export interface SettingsState {
  settings: Settings;
  /** True only after a successful load; edits are refused before. */
  loaded: boolean;
  loadError: string;
  saveError: string;
}

export class SettingsController {
  private committed: Settings = DEFAULT_SETTINGS;
  private desired: Settings = DEFAULT_SETTINGS;
  private loaded = false;
  private loadError = '';
  private saveError = '';
  private seq = 0;
  private chain: Promise<void> = Promise.resolve();
  private listeners = new Set<(s: SettingsState) => void>();

  constructor(
    private loadFn: () => Promise<Settings>,
    private saveFn: (s: Settings) => Promise<void>,
  ) {}

  get state(): SettingsState {
    return {
      settings: this.desired,
      loaded: this.loaded,
      loadError: this.loadError,
      saveError: this.saveError,
    };
  }

  subscribe(fn: (s: SettingsState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    const s = this.state;
    for (const fn of this.listeners) fn(s);
  }

  /** Initial load and post-import reload share this path. A failed
   *  (re)load marks settings not-loaded so edits cannot persist
   *  stale/default values over what storage actually holds. */
  async load(): Promise<boolean> {
    try {
      // Wait for any in-flight saves to settle first so a reload
      // cannot resurrect a snapshot a queued save is about to
      // overwrite (post-import reload has no queued saves in
      // practice, but ordering keeps the invariant simple).
      await this.chain;
      const s = await this.loadFn();
      this.committed = s;
      this.desired = s;
      this.loaded = true;
      this.loadError = '';
      this.saveError = '';
      this.emit();
      return true;
    } catch {
      this.loaded = false;
      this.loadError = 'Could not load your settings — storage may be '
        + 'unavailable. Your saved settings are unchanged; tap Retry.';
      this.emit();
      return false;
    }
  }

  /** Apply a patch optimistically; returns false (no-op) when
   *  settings have not loaded successfully yet. */
  update(patch: Partial<Settings>): boolean {
    if (!this.loaded) return false;
    const next = { ...this.desired, ...patch };
    this.desired = next;
    this.saveError = '';
    this.emit();
    const mySeq = ++this.seq;
    this.chain = this.chain.then(async () => {
      try {
        await this.saveFn(next);
        this.committed = next;
      } catch {
        if (mySeq === this.seq) {
          // No newer edit queued: roll back to last committed.
          this.desired = this.committed;
          this.saveError = 'Could not save that setting — storage '
            + 'may be full. Please try again.';
          this.emit();
        }
        // A newer edit is queued; its snapshot includes this one,
        // so its success/failure decides the final UI and error.
      }
    });
    return true;
  }
}
