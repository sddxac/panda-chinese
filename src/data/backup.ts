/**
 * User-data backup export/import (M1.4).
 *
 * Exports ONLY user data -- cards, reviewLog, progress, mistakes,
 * settings, meta -- as one JSON document matching
 * schema/backup.schema.json (backupVersion 1). Dictionary/course/stroke
 * content and recording blobs are regenerable / device-local and are
 * deliberately excluded.
 *
 * Import is two-step: parseBackup() validates + summarises without
 * touching the database; applyBackup() replaces user data in a single
 * transaction only after the user confirms the summary. Content-seeding
 * meta keys (contentVersion / strokesVersion) are never overwritten by
 * an import, so restoring an old backup cannot un-seed current content.
 */
import { getDb } from './db';

export interface Backup {
  backupVersion: 1;
  exportedAt: string;
  cards: Record<string, unknown>[];
  reviewLog: Record<string, unknown>[];
  progress: Record<string, unknown>[];
  mistakes: Record<string, unknown>[];
  settings: { key: string; value: unknown }[];
  meta: { key: string; value: unknown }[];
}

export interface BackupSummary {
  exportedAt: string;
  cards: number;
  reviewLog: number;
  progress: number;
  mistakes: number;
  settings: number;
  meta: number;
}

export class BackupError extends Error {}

const SKILLS = ['meaning', 'listening', 'pinyin-tone', 'writing'];
const SOURCES = ['lesson', 'favorite', 'mistake'];
/** Meta keys owned by content seeding; imports must not clobber them. */
export const PROTECTED_META_KEYS = ['contentVersion', 'strokesVersion'];

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown) => typeof v === 'string';

function requireArray(root: Record<string, unknown>, key: string): unknown[] {
  const v = root[key];
  if (!Array.isArray(v)) throw new BackupError(`Backup is missing the "${key}" list.`);
  if (v.length > 200_000) throw new BackupError(`Backup "${key}" list is implausibly large.`);
  return v;
}

/**
 * Validate an unknown parsed JSON value against the backup schema
 * (hand-rolled mirror of schema/backup.schema.json; ajv stays a
 * dev-only dependency so it is not shipped in the app bundle).
 * Throws BackupError with a user-readable reason on any mismatch.
 */
export function validateBackup(raw: unknown): Backup {
  if (!isObj(raw)) throw new BackupError('This file is not a PandaChinese backup (not a JSON object).');
  if (raw.backupVersion !== 1) {
    throw new BackupError(`Unsupported backup version: ${String(raw.backupVersion)} (expected 1).`);
  }
  if (!isStr(raw.exportedAt) || Number.isNaN(Date.parse(raw.exportedAt as string))) {
    throw new BackupError('Backup has no valid exportedAt timestamp.');
  }
  const cards = requireArray(raw, 'cards');
  for (const [i, c] of cards.entries()) {
    if (!isObj(c)) throw new BackupError(`Card #${i + 1} is not an object.`);
    for (const k of ['cardId', 'dictId', 'due']) {
      if (!isStr(c[k])) throw new BackupError(`Card #${i + 1} is missing "${k}".`);
    }
    if (!SKILLS.includes(c.skill as string)) throw new BackupError(`Card #${i + 1} has unknown skill "${String(c.skill)}".`);
    if (!SOURCES.includes(c.source as string)) throw new BackupError(`Card #${i + 1} has unknown source "${String(c.source)}".`);
    for (const k of ['stability', 'difficulty', 'reps', 'lapses']) {
      if (!isNum(c[k])) throw new BackupError(`Card #${i + 1} has invalid "${k}".`);
    }
    if (!Number.isInteger(c.state) || (c.state as number) < 0 || (c.state as number) > 3) {
      throw new BackupError(`Card #${i + 1} has invalid FSRS state.`);
    }
  }
  const reviewLog = requireArray(raw, 'reviewLog');
  for (const [i, r] of reviewLog.entries()) {
    if (!isObj(r) || !isStr(r.cardId) || !isStr(r.reviewedAt)) {
      throw new BackupError(`Review log entry #${i + 1} is malformed.`);
    }
  }
  const progress = requireArray(raw, 'progress');
  for (const [i, p] of progress.entries()) {
    if (!isObj(p) || !isStr(p.lessonId)) throw new BackupError(`Progress entry #${i + 1} has no lessonId.`);
  }
  const mistakes = requireArray(raw, 'mistakes');
  for (const [i, m] of mistakes.entries()) {
    if (!isObj(m) || !isStr(m.mistakeId) || !isStr(m.dictId)) {
      throw new BackupError(`Mistake entry #${i + 1} is malformed.`);
    }
  }
  const kv = (key: 'settings' | 'meta') => {
    const rows = requireArray(raw, key);
    for (const [i, r] of rows.entries()) {
      if (!isObj(r) || !isStr(r.key) || !('value' in r)) {
        throw new BackupError(`${key} entry #${i + 1} is not a key/value row.`);
      }
    }
    return rows as { key: string; value: unknown }[];
  };
  return {
    backupVersion: 1,
    exportedAt: raw.exportedAt as string,
    cards: cards as Record<string, unknown>[],
    reviewLog: reviewLog as Record<string, unknown>[],
    progress: progress as Record<string, unknown>[],
    mistakes: mistakes as Record<string, unknown>[],
    settings: kv('settings'),
    meta: kv('meta'),
  };
}

/** Parse + validate backup file text. Never touches the database. */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not valid JSON, so it cannot be a PandaChinese backup.');
  }
  return validateBackup(raw);
}

export function summarizeBackup(b: Backup): BackupSummary {
  return {
    exportedAt: b.exportedAt,
    cards: b.cards.length,
    reviewLog: b.reviewLog.length,
    progress: b.progress.length,
    mistakes: b.mistakes.length,
    settings: b.settings.length,
    meta: b.meta.length,
  };
}

/** Collect all user data from IndexedDB into a backup document. */
export async function exportBackup(now: Date = new Date()): Promise<Backup> {
  const db = await getDb();
  const [cards, reviewLog, progress, mistakes, settings, meta] = await Promise.all([
    db.getAll('cards'),
    db.getAll('reviewLog'),
    db.getAll('progress'),
    db.getAll('mistakes'),
    db.getAll('settings'),
    db.getAll('meta'),
  ]);
  return {
    backupVersion: 1,
    exportedAt: now.toISOString(),
    cards,
    // Strip the auto-increment id: it is device-local sequencing, and
    // re-importing it would collide with existing keys.
    reviewLog: reviewLog.map(({ id, ...rest }: any) => rest),
    progress,
    mistakes,
    settings,
    meta,
  };
}

export function backupFilename(now: Date = new Date()): string {
  return `panda-chinese-backup-${now.toISOString().slice(0, 10)}.json`;
}

/**
 * Replace all user data with the backup's contents, atomically.
 * Call only after parseBackup() + user confirmation of the summary.
 */
export async function applyBackup(b: Backup): Promise<BackupSummary> {
  const db = await getDb();
  const tx = db.transaction(
    ['cards', 'reviewLog', 'progress', 'mistakes', 'settings', 'meta'],
    'readwrite',
  );
  const replace = async (store: string, rows: Record<string, unknown>[]) => {
    const s = tx.objectStore(store as any);
    await s.clear();
    for (const row of rows) await s.put(row);
  };
  await replace('cards', b.cards);
  const log = tx.objectStore('reviewLog');
  await log.clear();
  for (const row of b.reviewLog) {
    const { id, ...rest } = row as any;
    await log.add(rest);
  }
  await replace('progress', b.progress);
  await replace('mistakes', b.mistakes);
  await replace('settings', b.settings as Record<string, unknown>[]);
  // Meta merges: imported rows win except protected content-seeding keys,
  // which keep this device's current values.
  const metaStore = tx.objectStore('meta');
  for (const row of b.meta) {
    if (PROTECTED_META_KEYS.includes(row.key)) continue;
    await metaStore.put(row);
  }
  await tx.done;
  return summarizeBackup(b);
}
