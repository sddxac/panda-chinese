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
import { dictById } from './content';
import { MOCK_HISTORY_KEY, parseMockHistory } from '../engine/mock-exam';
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

/** One size policy for export AND import, web and native
 *  (review5 #2): a backup the app exports must be importable.
 *  Mirrored as MAX_BACKUP_BYTES in MainActivity.java. 64 MiB is far
 *  beyond years of review log, while still bounding the in-memory
 *  JSON string/parse on import. */
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

export function backupByteLength(json: string): number {
  return new TextEncoder().encode(json).length;
}

export function backupTooLarge(json: string): boolean {
  return backupByteLength(json) > MAX_BACKUP_BYTES;
}

/** Per-table row cap, enforced identically on import (requireArray)
 *  and export (assertBackupExportable) -- review6 #3: a backup with
 *  >200,000 review-log rows used to export fine (under 64 MiB) yet
 *  be refused on import, stranding the user's own backup. */
export const MAX_BACKUP_ROWS = 200_000;

const BACKUP_TABLES = ['cards', 'reviewLog', 'progress', 'mistakes', 'settings', 'meta'] as const;

/**
 * Refuse to hand out a backup this app would refuse to read back:
 * same byte cap and same per-table row cap as import. Throws
 * BackupError with a user-readable reason; never truncates.
 * `json` is the serialised form when the caller already has it.
 */
export function assertBackupExportable(b: Backup, json?: string): void {
  for (const key of BACKUP_TABLES) {
    if (b[key].length > MAX_BACKUP_ROWS) {
      throw new BackupError(
        `This backup has ${b[key].length.toLocaleString('en-GB')} "${key}" entries, `
        + `more than the ${MAX_BACKUP_ROWS.toLocaleString('en-GB')} this app can import. `
        + 'Nothing was exported — please contact support before deleting any data.');
    }
  }
  if (json !== undefined && backupTooLarge(json)) {
    throw new BackupError(
      'This backup is larger than 64 MB, the largest this app can import. '
      + 'Nothing was exported — please contact support before deleting any data.');
  }
}

const SKILLS = ['meaning', 'listening', 'pinyin-tone', 'writing'];
const SOURCES = ['lesson', 'favorite', 'mistake'];
const PROGRESS_STATUS = ['not-started', 'in-progress', 'completed'];
const REVIEW_SOURCES = ['review', 'quiz', 'listening'];
/** Meta keys owned by content seeding; imports must not clobber them. */
export const PROTECTED_META_KEYS = ['contentVersion', 'strokesVersion'];

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown) => typeof v === 'string' && v.length > 0;
const isIntIn = (v: unknown, lo: number, hi: number) =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isNumIn = (v: unknown, lo: number, hi: number) =>
  isNum(v) && (v as number) >= lo && (v as number) <= hi;
/** Strict ISO date-time: rejects "not-a-date" and loose Date.parse input. */
const ISO_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
export const isIsoDateTime = (v: unknown): v is string =>
  typeof v === 'string' && ISO_DT.test(v) && !Number.isNaN(Date.parse(v));

function requireArray(root: Record<string, unknown>, key: string): unknown[] {
  const v = root[key];
  if (!Array.isArray(v)) throw new BackupError(`Backup is missing the "${key}" list.`);
  if (v.length > MAX_BACKUP_ROWS) throw new BackupError(`Backup "${key}" list is implausibly large.`);
  return v;
}

function requireUnique(rows: Record<string, unknown>[], key: string, label: string) {
  const seen = new Set<string>();
  for (const r of rows) {
    const id = r[key] as string;
    if (seen.has(id)) {
      throw new BackupError(`Backup has duplicate ${label} "${id}" — refusing to silently overwrite.`);
    }
    seen.add(id);
  }
}

/** Tables every backup (any supported version) must carry. */
const REQUIRED_TABLES = ['cards', 'reviewLog', 'progress', 'mistakes', 'settings', 'meta'];

/**
 * Explicit migration of older backup shapes to backupVersion 1, run
 * BEFORE validation (C1). Legacy = pre-versioning exports: no
 * backupVersion (or 0), settings stored as a plain object instead of
 * kv rows, progress rows without completedBlockIds, cards without
 * elapsed/scheduled days. Anything newer than v1 is refused, never
 * guessed at.
 *
 * Second-review hardening: a legacy file is only recognised when it
 * actually carries every required table. Missing tables are NEVER
 * filled with empty arrays -- that would let an arbitrary JSON file
 * (e.g. {"exportedAt": "..."}) validate as an empty backup and wipe
 * the database on apply. Migration only fills per-record structural
 * defaults; every value is still fully validated afterwards.
 */
export function migrateBackup(raw: unknown): Record<string, unknown> {
  if (!isObj(raw)) throw new BackupError('This file is not a PandaDuo backup (not a JSON object).');
  const version = raw.backupVersion;
  if (version === 1) return raw;
  if (version !== undefined && version !== 0) {
    throw new BackupError(`Unsupported backup version: ${String(version)} (expected 1).`);
  }
  for (const k of REQUIRED_TABLES) {
    const v = raw[k];
    const ok = k === 'settings' ? (Array.isArray(v) || isObj(v)) : Array.isArray(v);
    if (!ok) {
      throw new BackupError(
        `This file is not a PandaDuo backup (missing the "${k}" table).`);
    }
  }
  const out: Record<string, unknown> = { ...raw, backupVersion: 1 };
  if (isObj(raw.settings)) {
    out.settings = [{ key: 'app', value: raw.settings }];
  }
  if (Array.isArray(raw.progress)) {
    out.progress = raw.progress.map((p) => (isObj(p)
      ? { completedBlockIds: [], currentBlockIndex: 0, status: 'in-progress', ...p }
      : p));
  }
  if (Array.isArray(raw.cards)) {
    out.cards = raw.cards.map((c) => (isObj(c)
      ? { elapsedDays: 0, scheduledDays: 0, learningSteps: 0, suspended: false, lastReview: null, ...c }
      : c));
  }
  if (Array.isArray(raw.mistakes)) {
    out.mistakes = raw.mistakes.map((m) => (isObj(m)
      ? { correctStreak: 0, resolved: false, resolvedAt: null, lessonId: null, ...m }
      : m));
  }
  return out;
}

/** Dictionary reference must resolve and cardId must be dictId:skill. */
function checkDictRef(at: string, dictId: unknown) {
  if (!isStr(dictId) || !dictById.has(dictId as string)) {
    throw new BackupError(`${at} references unknown dictionary word "${String(dictId)}".`);
  }
}

/** Nested per-block roleplay state (progress.roleplay) structure. */
function validateRoleplayState(at: string, roleplay: unknown) {
  if (!isObj(roleplay)) throw new BackupError(`${at} has invalid roleplay state.`);
  for (const [blockId, s] of Object.entries(roleplay)) {
    const where = `${at} roleplay "${blockId}"`;
    if (!isObj(s)) throw new BackupError(`${where} is not an object.`);
    if (!isStr(s.blockId) || !isStr(s.nodeId)) {
      throw new BackupError(`${where} is missing blockId/nodeId.`);
    }
    if (!['npc', 'choose', 'shadow', 'done'].includes(s.phase as string)) {
      throw new BackupError(`${where} has invalid phase "${String(s.phase)}".`);
    }
    if (!isObj(s.chosen)
      || !Object.values(s.chosen).every((v) => isStr(v))) {
      throw new BackupError(`${where} has invalid chosen choices.`);
    }
    if (!isIntIn(s.attempts, 0, 1_000_000)
      || !isIntIn(s.wrongAttempts, 0, 1_000_000)) {
      throw new BackupError(`${where} has invalid attempt counts.`);
    }
    for (const k of ['recorded', 'skipped']) {
      if (!Array.isArray(s[k]) || !(s[k] as unknown[]).every((x) => isStr(x))) {
        throw new BackupError(`${where} has invalid "${k}" list.`);
      }
    }
    for (const k of ['feedbackEn', 'lastWrongChoiceId']) {
      if (s[k] !== null && s[k] !== undefined && typeof s[k] !== 'string') {
        throw new BackupError(`${where} has invalid "${k}".`);
      }
    }
    if (s.completedAt !== undefined && s.completedAt !== null
      && !isIsoDateTime(s.completedAt)) {
      throw new BackupError(`${where} has invalid "completedAt" date.`);
    }
  }
}

function validateSettingsValue(value: unknown, label: string) {
  if (!isObj(value)) throw new BackupError(`${label} settings must be an object.`);
  const allowed: Record<string, (v: unknown) => boolean> = {
    dailyNewWords: (v) => isIntIn(v, 1, 50),
    writingReinforcement: (v) => typeof v === 'boolean',
    pinyinMode: (v) => ['always', 'tap', 'hidden'].includes(v as string),
    speechRate: (v) => isNumIn(v, 0.5, 1.5),
    theme: (v) => ['light', 'dark', 'system'].includes(v as string),
    haptics: (v) => typeof v === 'boolean',
    wordVoice: (v) => ['female', 'male'].includes(v as string),
  };
  for (const [k, v] of Object.entries(value)) {
    const check = allowed[k];
    if (!check) throw new BackupError(`${label} settings has unknown key "${k}".`);
    if (!check(v)) throw new BackupError(`${label} settings "${k}" has an invalid value.`);
  }
}

/**
 * Validate an unknown parsed JSON value against the backup schema
 * (hand-rolled mirror of schema/backup.schema.json; ajv stays a
 * dev-only dependency so it is not shipped in the app bundle).
 * C1 hardening: EVERY record's required fields, strict ISO dates,
 * numeric ranges, settings structure and primary-key uniqueness are
 * checked here, before applyBackup() clears any store — a bad file
 * can never destroy existing data. Throws BackupError with a
 * user-readable reason on any mismatch.
 */
export function validateBackup(rawInput: unknown): Backup {
  const raw = migrateBackup(rawInput);
  if (!isIsoDateTime(raw.exportedAt)) {
    throw new BackupError('Backup has no valid exportedAt timestamp.');
  }
  const cards = requireArray(raw, 'cards') as Record<string, unknown>[];
  for (const [i, c] of cards.entries()) {
    const at = `Card #${i + 1}`;
    if (!isObj(c)) throw new BackupError(`${at} is not an object.`);
    for (const k of ['cardId', 'dictId', 'due']) {
      if (!isStr(c[k])) throw new BackupError(`${at} is missing "${k}".`);
    }
    if (!isIsoDateTime(c.due)) throw new BackupError(`${at} has invalid "due" date "${String(c.due)}".`);
    checkDictRef(at, c.dictId);
    if (!SKILLS.includes(c.skill as string)) throw new BackupError(`${at} has unknown skill "${String(c.skill)}".`);
    if (c.cardId !== `${c.dictId}:${c.skill}`) {
      throw new BackupError(`${at} cardId "${String(c.cardId)}" does not match its word/skill.`);
    }
    if (!SOURCES.includes(c.source as string)) throw new BackupError(`${at} has unknown source "${String(c.source)}".`);
    if (!isNumIn(c.stability, 0, 100_000)) throw new BackupError(`${at} has invalid "stability".`);
    if (!isNumIn(c.difficulty, 0, 10)) throw new BackupError(`${at} has invalid "difficulty".`);
    if (!isNumIn(c.elapsedDays, 0, 100_000)) throw new BackupError(`${at} has invalid "elapsedDays".`);
    if (!isNumIn(c.scheduledDays, 0, 100_000)) throw new BackupError(`${at} has invalid "scheduledDays".`);
    if (!isIntIn(c.reps, 0, 1_000_000)) throw new BackupError(`${at} has invalid "reps".`);
    if (!isIntIn(c.lapses, 0, 1_000_000)) throw new BackupError(`${at} has invalid "lapses".`);
    if (!isIntIn(c.state, 0, 3)) throw new BackupError(`${at} has invalid FSRS state.`);
    if (c.learningSteps !== undefined && !isIntIn(c.learningSteps, 0, 100)) {
      throw new BackupError(`${at} has invalid "learningSteps".`);
    }
    if (c.suspended !== undefined && typeof c.suspended !== 'boolean') {
      throw new BackupError(`${at} has invalid "suspended".`);
    }
    for (const k of ['lastReview', 'createdAt', 'firstReviewedAt']) {
      if (c[k] !== undefined && c[k] !== null && !isIsoDateTime(c[k])) {
        throw new BackupError(`${at} has invalid "${k}" date "${String(c[k])}".`);
      }
    }
    if (c.introducedIn !== undefined && c.introducedIn !== null && !isStr(c.introducedIn)) {
      throw new BackupError(`${at} has invalid "introducedIn".`);
    }
  }
  requireUnique(cards, 'cardId', 'card');
  const reviewLog = requireArray(raw, 'reviewLog') as Record<string, unknown>[];
  for (const [i, r] of reviewLog.entries()) {
    const at = `Review log entry #${i + 1}`;
    if (!isObj(r) || !isStr(r.cardId) || !isStr(r.dictId)) {
      throw new BackupError(`${at} is malformed.`);
    }
    checkDictRef(at, r.dictId);
    if (r.cardId !== `${r.dictId}:${r.skill}`) {
      throw new BackupError(`${at} cardId does not match its word/skill.`);
    }
    if (!SKILLS.includes(r.skill as string)) throw new BackupError(`${at} has unknown skill "${String(r.skill)}".`);
    if (!isIntIn(r.rating, 1, 4)) throw new BackupError(`${at} has invalid rating.`);
    if (!isIntIn(r.stateBefore, 0, 3)) throw new BackupError(`${at} has invalid stateBefore.`);
    if (!isIsoDateTime(r.reviewedAt)) throw new BackupError(`${at} has invalid "reviewedAt" date "${String(r.reviewedAt)}".`);
    if (!isIsoDateTime(r.dueAfter)) throw new BackupError(`${at} has invalid "dueAfter" date "${String(r.dueAfter)}".`);
    if (r.source !== undefined && !REVIEW_SOURCES.includes(r.source as string)) {
      throw new BackupError(`${at} has unknown source "${String(r.source)}".`);
    }
  }
  const progress = requireArray(raw, 'progress') as Record<string, unknown>[];
  for (const [i, p] of progress.entries()) {
    const at = `Progress entry #${i + 1}`;
    if (!isObj(p) || !isStr(p.lessonId)) throw new BackupError(`${at} has no lessonId.`);
    if (!PROGRESS_STATUS.includes(p.status as string)) {
      throw new BackupError(`${at} has invalid status "${String(p.status)}".`);
    }
    if (!isIntIn(p.currentBlockIndex, 0, 10_000)) {
      throw new BackupError(`${at} has invalid currentBlockIndex.`);
    }
    if (!Array.isArray(p.completedBlockIds)
      || !p.completedBlockIds.every((x) => isStr(x))) {
      throw new BackupError(`${at} is missing a valid "completedBlockIds" list.`);
    }
    if (new Set(p.completedBlockIds).size !== p.completedBlockIds.length) {
      throw new BackupError(`${at} has duplicate completedBlockIds.`);
    }
    if (!isIsoDateTime(p.updatedAt)) throw new BackupError(`${at} has invalid "updatedAt" date "${String(p.updatedAt)}".`);
    if (p.completedAt !== undefined && p.completedAt !== null && !isIsoDateTime(p.completedAt)) {
      throw new BackupError(`${at} has invalid "completedAt" date.`);
    }
    if (p.roleplay !== undefined) validateRoleplayState(at, p.roleplay);
    if (p.speaking !== undefined && (!isObj(p.speaking)
      || !Object.values(p.speaking).every((v) => typeof v === 'string'))) {
      throw new BackupError(`${at} has invalid speaking ratings.`);
    }
    if (p.writing !== undefined) {
      if (!isObj(p.writing)) throw new BackupError(`${at} has invalid writing records.`);
      for (const [ch, w] of Object.entries(p.writing)) {
        if (!isObj(w) || !['trace', 'recall'].includes(w.mode as string)
          || !isIsoDateTime(w.completedAt) || !isIntIn(w.errors, 0, 100_000)) {
          throw new BackupError(`${at} has invalid writing record for "${ch}".`);
        }
      }
    }
  }
  requireUnique(progress, 'lessonId', 'progress entry');
  const mistakes = requireArray(raw, 'mistakes') as Record<string, unknown>[];
  for (const [i, m] of mistakes.entries()) {
    const at = `Mistake entry #${i + 1}`;
    if (!isObj(m) || !isStr(m.mistakeId) || !isStr(m.dictId)) {
      throw new BackupError(`${at} is malformed.`);
    }
    checkDictRef(at, m.dictId);
    if (!isStr(m.kind)) throw new BackupError(`${at} is missing "kind".`);
    if (!isIntIn(m.count, 0, 1_000_000)) throw new BackupError(`${at} has invalid "count".`);
    if (!isIntIn(m.correctStreak, 0, 1_000_000)) throw new BackupError(`${at} has invalid "correctStreak".`);
    if (typeof m.resolved !== 'boolean') throw new BackupError(`${at} has invalid "resolved".`);
    if (!isIsoDateTime(m.lastAt)) throw new BackupError(`${at} has invalid "lastAt" date "${String(m.lastAt)}".`);
    if (m.resolvedAt !== undefined && m.resolvedAt !== null && !isIsoDateTime(m.resolvedAt)) {
      throw new BackupError(`${at} has invalid "resolvedAt" date.`);
    }
    if (m.lessonId !== undefined && m.lessonId !== null && !isStr(m.lessonId)) {
      throw new BackupError(`${at} has invalid "lessonId".`);
    }
    if (m.detailEn !== undefined && typeof m.detailEn !== 'string') {
      throw new BackupError(`${at} has invalid "detailEn".`);
    }
    if (m.lastQuizAttemptId !== undefined && m.lastQuizAttemptId !== null
      && !isStr(m.lastQuizAttemptId)) {
      throw new BackupError(`${at} has invalid "lastQuizAttemptId".`);
    }
  }
  requireUnique(mistakes, 'mistakeId', 'mistake');
  const kv = (key: 'settings' | 'meta') => {
    const rows = requireArray(raw, key) as Record<string, unknown>[];
    for (const [i, r] of rows.entries()) {
      if (!isObj(r) || !isStr(r.key) || !('value' in r)) {
        throw new BackupError(`${key} entry #${i + 1} is not a key/value row.`);
      }
    }
    requireUnique(rows, 'key', `${key} entry`);
    return rows as { key: string; value: unknown }[];
  };
  const settings = kv('settings');
  for (const row of settings) {
    if (row.key === 'app') validateSettingsValue(row.value, 'App');
  }
  const meta = kv('meta');
  for (const row of meta) {
    // Mock-exam history rides in meta (no new store / backup version).
    // If present it must be strictly well-formed; older backups without
    // the key import unchanged (meta merge keeps current history).
    if (row.key === MOCK_HISTORY_KEY && parseMockHistory(row.value) === null) {
      throw new BackupError('Backup mock-exam history is malformed.');
    }
  }
  return {
    backupVersion: 1,
    exportedAt: raw.exportedAt as string,
    cards,
    reviewLog,
    progress,
    mistakes,
    settings,
    meta,
  };
}

/** Parse + validate backup file text. Never touches the database. */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not valid JSON, so it cannot be a PandaDuo backup.');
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
  const backup: Backup = {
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
  // Row caps here; the byte cap is checked by the caller on the
  // serialised JSON via assertBackupExportable(backup, json).
  assertBackupExportable(backup);
  return backup;
}

export function backupFilename(now: Date = new Date()): string {
  return `panda-chinese-backup-${now.toISOString().slice(0, 10)}.json`;
}

/**
 * Replace all user data with the backup's contents, atomically.
 * Call only after parseBackup() + user confirmation of the summary.
 */
export async function applyBackup(input: Backup): Promise<BackupSummary> {
  // C1: full re-validation BEFORE any store is cleared, so even a
  // caller that skipped parseBackup() cannot destroy existing data
  // with a malformed document.
  const b = validateBackup(input);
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
