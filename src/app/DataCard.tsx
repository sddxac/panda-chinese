import { useRef, useState } from 'preact/hooks';
import version from '../../version.json';
import {
  applyBackup, assertBackupExportable, backupFilename, backupTooLarge,
  exportBackup, parseBackup, summarizeBackup, type Backup, type BackupSummary,
} from '../data/backup';
import { getBridge, isNativeApp, nextRequestId, type BridgeCallbacks } from '../platform/bridge';
import { CHANNEL, updateCheckAllowed } from '../platform/channel';

/**
 * Me-page data card (M1.4): backup export/import + version + update check.
 * Export: APK share sheet via bridge, Web file download.
 * Import: APK document picker via bridge, Web file input; the file is
 * validated and summarised first, and only replaces user data after an
 * explicit confirm tap.
 */
export function DataCard({ onImported, onImportStart, onImportFailed }: {
  onImported?: () => void;
  /** Awaited before storage is replaced (review7 #2): the settings
   *  controller suspends editing and drains queued saves so no
   *  pre-import edit can land after the import and overwrite it. */
  onImportStart?: () => Promise<void>;
  /** Import failed: caller reloads settings to re-sync UI/storage
   *  and lift the suspension. */
  onImportFailed?: () => void;
}) {
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState<{ backup: Backup; summary: BackupSummary } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Operation identity (review8 audit): every async completion
  // (share/pick/update/file-read/import) may only write UI state
  // while it is still the latest operation. A late callback from
  // a superseded/timed-out operation must not overwrite the
  // message or pending backup of a newer one.
  const opSeq = useRef(0);
  const nextOp = () => ++opSeq.current;
  const isCurrentOp = (op: number) => op === opSeq.current;

  const doExport = async () => {
    if (busy) return;
    const op = nextOp();
    setBusy(true); setMsg('');
    try {
      const backup = await exportBackup();
      const json = JSON.stringify(backup, null, 1);
      const name = backupFilename();
      // Same caps as import (review5 #2, review6 #3): byte size AND
      // per-table row counts -- never hand out a backup this app
      // would refuse to read back. Throws BackupError, shown below.
      assertBackupExportable(backup, json);
      const bridge = getBridge();
      if (bridge?.shareBackup) {
        // Wait for the native result (review5 #3): only claim the
        // share sheet opened when it actually did; never claim the
        // user saved the file.
        const requestId = nextRequestId('share');
        const w = globalThis as BridgeCallbacks;
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = (text: string) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (isCurrentOp(op)) setMsg(text);
            resolve();
          };
          const timer = setTimeout(() => {
            finish('Could not open the share sheet. Please try exporting again.');
          }, 15000);
          w.__backupShared = (ok, id, message) => {
            if (id !== requestId) return;
            finish(ok
              ? 'Share sheet opened — choose where to save or send the backup.'
              : `Export failed: ${message || 'the share sheet could not be opened.'}`);
          };
          bridge.shareBackup!(json, name, requestId);
        });
      } else {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        if (isCurrentOp(op)) setMsg(`Backup downloaded: ${name}`);
      }
    } catch (e: any) {
      if (isCurrentOp(op)) setMsg(`Export failed: ${e?.message ?? e}`);
    } finally { if (isCurrentOp(op)) setBusy(false); }
  };

  const acceptText = (text: string) => {
    if (backupTooLarge(text)) {
      setPending(null);
      setMsg('That file is larger than 64 MB, the largest backup this app can import.');
      return;
    }
    try {
      const backup = parseBackup(text);
      setPending({ backup, summary: summarizeBackup(backup) });
      setMsg('');
    } catch (e: any) {
      setPending(null);
      setMsg(e?.message ?? 'That file could not be read as a backup.');
    }
  };

  const doImportPick = () => {
    if (busy) return;
    const op = nextOp();
    setMsg('');
    const bridge = getBridge();
    if (bridge?.pickBackupFile) {
      const requestId = nextRequestId('backup');
      const w = globalThis as BridgeCallbacks;
      let consumed = false;
      w.__backupPicked = (ok, id, text) => {
        if (id !== requestId || consumed || !isCurrentOp(op)) return;
        consumed = true; // one pick, one result: duplicates ignored
        if (ok) acceptText(text);
        else if (text !== 'cancelled') setMsg(`Could not read that file (${text}).`);
      };
      bridge.pickBackupFile(requestId);
    } else {
      fileRef.current?.click();
    }
  };

  const confirmImport = async () => {
    if (!pending || busy) return;
    const op = nextOp();
    const chosen = pending;
    setBusy(true);
    try {
      await onImportStart?.();
      const s = await applyBackup(chosen.backup);
      // Only clear the pending slot if it still holds THIS backup.
      setPending((cur) => (cur === chosen ? null : cur));
      if (isCurrentOp(op)) {
        setMsg(`Backup restored: ${s.cards} review cards, ${s.progress} lessons of progress, ${s.mistakes} mistakes.`);
      }
      onImported?.();
    } catch (e: any) {
      onImportFailed?.();
      if (isCurrentOp(op)) {
        setMsg(`Import failed, nothing was changed: ${e?.message ?? e}`);
      }
    } finally { if (isCurrentOp(op)) setBusy(false); }
  };

  const doCheckUpdate = () => {
    if (busy) return;
    const op = nextOp();
    const bridge = getBridge();
    if (!bridge?.checkUpdate) {
      setMsg('Update check is not configured yet (no release repository). You are on the latest build you installed.');
      return;
    }
    const requestId = nextRequestId('update');
    const w = globalThis as BridgeCallbacks;
    setMsg('Checking for updates…');
    let consumed = false;
    w.__updateResult = (id, json) => {
      if (id !== requestId || consumed || !isCurrentOp(op)) return;
      consumed = true;
      try {
        const r = JSON.parse(json);
        if (r.status === 'not-configured') {
          setMsg('Update check is not configured yet (no release repository).');
        } else if (r.status === 'up-to-date') {
          setMsg(`You are up to date (version ${version.versionName}).`);
        } else if (r.status === 'update-available') {
          setMsg(`A newer version is available: ${r.versionName ?? ''}. Ask for the new APK to install over this one — your data stays.`);
        } else {
          setMsg(`Update check failed (${r.message ?? r.status}). Your offline learning is unaffected.`);
        }
      } catch {
        setMsg('Update check returned an unreadable result.');
      }
    };
    bridge.checkUpdate(requestId);
  };

  const s = pending?.summary;
  return (
    <div class="card">
      <h2>Your data · 数据</h2>
      <p class="muted small">
        Everything is stored on this device only — no account. Export a backup
        before changing phones; importing replaces cards, progress, mistakes
        and settings on this device.
      </p>
      <div class="data-actions">
        <button class="primary-btn" disabled={busy} onClick={doExport}>Export backup</button>
        <button class="ghost-btn" disabled={busy} onClick={doImportPick}>Import backup</button>
      </div>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden
        onChange={async (e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          (e.target as HTMLInputElement).value = '';
          if (!f) return;
          const op = nextOp();
          const text = await f.text();
          // A newer pick/operation superseded this read.
          if (isCurrentOp(op)) acceptText(text);
        }} />
      {pending && s && (
        <div class="backup-confirm" role="alertdialog" aria-label="Confirm backup import">
          <p>
            <strong>Restore this backup?</strong><br />
            Exported {new Date(s.exportedAt).toLocaleString()} · {s.cards} review cards ·{' '}
            {s.reviewLog} review entries · {s.progress} lessons · {s.mistakes} mistakes.
            <br />This replaces the learning data currently on this device.
          </p>
          <div class="data-actions">
            <button class="primary-btn" disabled={busy} onClick={confirmImport}>Replace my data</button>
            <button class="ghost-btn" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p class="muted" role="status">{msg}</p>}
      <div class="row">
        <span>Version {version.versionName}{isNativeApp() ? ' (Android app)' : ' (Web)'}</span>
        {updateCheckAllowed() ? (
          <button class="chip-btn" onClick={doCheckUpdate}>Check for updates</button>
        ) : CHANNEL === 'play' ? (
          <span class="muted small">Updates via Google Play</span>
        ) : null}
      </div>
    </div>
  );
}
