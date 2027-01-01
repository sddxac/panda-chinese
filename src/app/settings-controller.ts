import { DEFAULT_SETTINGS, type Settings } from '../data/types';

/**
 * Settings load/save/import state machine (review6 #1, review7 #2).
 *
 * Every state transition -- initial load, retry, post-import
 * reload, backup-import suspension, and each save -- runs on ONE
 * serial chain, and editing is refused whenever settings are not
 * in the loaded state:
 *
 *  - initial load / retry: `loaded` is false until a load succeeds,
 *    so defaults can never be persisted over real preferences;
 *  - reload (post-import): `loaded` drops to false SYNCHRONOUSLY
 *    when load() is called, not when it finishes. The old code left
 *    it true during the reload, so an edit built from pre-import
 *    settings could overwrite the imported preferences and leave
 *    UI and storage disagreeing;
 *  - backup import: suspendForReplace() drops `loaded` and drains
 *    queued saves BEFORE the caller replaces storage, and editing
 *    stays refused until loadAfterReplace() completes (or the
 *    import fails and the caller reloads the same way). A plain
 *    load() during suspension is refused: it cannot be told apart
 *    from a stray Retry tap, and either would read pre-import
 *    storage and re-enable editing mid-replace (review8 #1);
 *  - every load/suspend bumps an epoch synchronously; a load that
 *    completes after a newer load/suspend superseded it is stale
 *    and must not touch desired/committed/loaded/errors at all.
 *    The serial chain alone did not prevent that: an older queued
 *    load ran BEFORE the suspend task and set loaded=true, undoing
 *    the suspension (review8 #1);
 *  - saves are serialised, and rollback always targets the last
 *    COMMITTED settings, never a render snapshot. A failure only
 *    rolls the UI back when no newer edit is queued behind it.
 */
export interface SettingsState {
  settings: Settings;
  /** True only in the loaded state; edits are refused otherwise
   *  (initial load, reload, import suspension, load failure). */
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
  /** Identity of the latest load/suspend intent (review8 #1). */
  private epoch = 0;
  /** True between suspendForReplace() and loadAfterReplace(). */
  private suspended = false;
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

  /** Append a task to the single serial chain; the chain itself
   *  never rejects, each caller still sees its own outcome. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.chain.then(task, task);
    this.chain = result.then(() => {}, () => {});
    return result;
  }

  /**
   * Load / reload settings from storage. Editing is disabled from
   * the moment this is called until it succeeds; queued saves drain
   * first (chain order), so a reload can neither resurrect a
   * snapshot a queued save is about to overwrite nor be overwritten
   * by an edit made from pre-reload values.
   */
  load(): Promise<boolean> {
    // Refused while an import suspension is active (review8 #1):
    // only loadAfterReplace() may lift it, once storage has
    // actually been replaced (or the import failed).
    if (this.suspended) return Promise.resolve(false);
    return this.doLoad();
  }

  /** Post-import reload: the ONLY way out of suspendForReplace().
   *  Editing stays refused until it succeeds. */
  loadAfterReplace(): Promise<boolean> {
    this.suspended = false;
    return this.doLoad();
  }

  private doLoad(): Promise<boolean> {
    const epoch = ++this.epoch;
    this.loaded = false;
    this.emit();
    return this.enqueue(async () => {
      try {
        const s = await this.loadFn();
        // Stale completion (review8 #1): a newer load/suspend was
        // requested while this one was queued/running. It owns
        // the state now; applying this result would re-enable
        // editing or resurrect pre-import values.
        if (epoch !== this.epoch) return false;
        this.committed = s;
        this.desired = s;
        this.loaded = true;
        this.loadError = '';
        this.saveError = '';
        this.emit();
        return true;
      } catch {
        if (epoch !== this.epoch) return false;
        this.loaded = false;
        this.loadError = 'Could not load your settings — storage may be '
          + 'unavailable. Your saved settings are unchanged; tap Retry.';
        this.emit();
        return false;
      }
    });
  }

  /**
   * Suspend editing ahead of an external storage replace (backup
   * import): refuse edits immediately, drain every queued save so
   * none can land after the replace and overwrite it, and stay
   * suspended until the caller finishes with loadAfterReplace()
   * -- after a successful import AND after a failed one (reload
   * either way, so UI always re-syncs to storage truth). Bumping
   * the epoch invalidates any load still queued/running, so its
   * completion cannot undo this suspension (review8 #1).
   */
  suspendForReplace(): Promise<void> {
    this.epoch++;
    this.suspended = true;
    this.loaded = false;
    this.emit();
    return this.enqueue(async () => {});
  }

  /** Apply a patch optimistically; returns false (no-op) unless
   *  settings are in the loaded state. */
  update(patch: Partial<Settings>): boolean {
    if (!this.loaded) return false;
    const next = { ...this.desired, ...patch };
    this.desired = next;
    this.saveError = '';
    this.emit();
    const mySeq = ++this.seq;
    const epoch = this.epoch;
    void this.enqueue(async () => {
      try {
        await this.saveFn(next);
        // A load/suspend requested after this edit re-syncs
        // committed from storage; do not stamp it here.
        if (epoch === this.epoch) this.committed = next;
      } catch {
        if (mySeq === this.seq && epoch === this.epoch && this.loaded) {
          // No newer edit queued and no reload/import intervened:
          // roll back to last committed. If a reload is queued or
          // running, it re-syncs desired from storage anyway.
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
