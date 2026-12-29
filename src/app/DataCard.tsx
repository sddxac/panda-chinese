import { useRef, useState } from 'preact/hooks';
import version from '../../version.json';
import {
  applyBackup, backupFilename, exportBackup, parseBackup,
  summarizeBackup, type Backup, type BackupSummary,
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
export function DataCard({ onImported }: { onImported?: () => void }) {
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState<{ backup: Backup; summary: BackupSummary } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    setBusy(true); setMsg('');
    try {
      const backup = await exportBackup();
      const json = JSON.stringify(backup, null, 1);
      const name = backupFilename();
      const bridge = getBridge();
      if (bridge?.shareBackup) {
        bridge.shareBackup(json, name);
        setMsg('Backup ready — choose where to save or send it.');
      } else {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setMsg(`Backup downloaded: ${name}`);
      }
    } catch (e: any) {
      setMsg(`Export failed: ${e?.message ?? e}`);
    } finally { setBusy(false); }
  };

  const acceptText = (text: string) => {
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
    setMsg('');
    const bridge = getBridge();
    if (bridge?.pickBackupFile) {
      const requestId = nextRequestId('backup');
      const w = globalThis as BridgeCallbacks;
      w.__backupPicked = (ok, id, text) => {
        if (id !== requestId) return;
        if (ok) acceptText(text);
        else if (text !== 'cancelled') setMsg(`Could not read that file (${text}).`);
      };
      bridge.pickBackupFile(requestId);
    } else {
      fileRef.current?.click();
    }
  };

  const confirmImport = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const s = await applyBackup(pending.backup);
      setPending(null);
      setMsg(`Backup restored: ${s.cards} review cards, ${s.progress} lessons of progress, ${s.mistakes} mistakes.`);
      onImported?.();
    } catch (e: any) {
      setMsg(`Import failed, nothing was changed: ${e?.message ?? e}`);
    } finally { setBusy(false); }
  };

  const doCheckUpdate = () => {
    const bridge = getBridge();
    if (!bridge?.checkUpdate) {
      setMsg('Update check is not configured yet (no release repository). You are on the latest build you installed.');
      return;
    }
    const requestId = nextRequestId('update');
    const w = globalThis as BridgeCallbacks;
    setMsg('Checking for updates…');
    w.__updateResult = (id, json) => {
      if (id !== requestId) return;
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
          if (f) acceptText(await f.text());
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
