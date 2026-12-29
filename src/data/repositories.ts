import { getDb } from './db';
import { DEFAULT_SETTINGS, type DictEntry, type FsrsCard, type Settings } from './types';

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await (await getDb()).get('meta', key);
  return row?.value as T | undefined;
}
export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await getDb()).put('meta', { key, value });
}

export async function getSettings(): Promise<Settings> {
  const row = await (await getDb()).get('settings', 'app');
  return { ...DEFAULT_SETTINGS, ...(row?.value ?? {}) };
}
export async function saveSettings(s: Settings): Promise<void> {
  await (await getDb()).put('settings', { key: 'app', value: s });
}

/** Replace read-only dictionary content (contentVersion upgrade path). */
export async function replaceDictionary(entries: DictEntry[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('dictionary', 'readwrite');
  await tx.store.clear();
  for (const e of entries) await tx.store.put(e);
  await tx.done;
}
export async function getDictEntry(dictId: string): Promise<DictEntry | undefined> {
  return (await getDb()).get('dictionary', dictId);
}
export async function searchDictionary(query: string): Promise<DictEntry[]> {
  const db = await getDb();
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const all = (await db.getAll('dictionary')) as DictEntry[];
  return all.filter((e) =>
    e.hanzi.includes(query.trim()) ||
    e.pinyinPlain.startsWith(q.replace(/[^a-z]/g, '')) ||
    e.senses.some((s) => s.toLowerCase().includes(q)),
  ).slice(0, 50);
}

export async function putCard(card: FsrsCard): Promise<void> {
  await (await getDb()).put('cards', card);
}
export async function getCard(cardId: string): Promise<FsrsCard | undefined> {
  return (await getDb()).get('cards', cardId);
}
export async function getDueCards(nowIso: string): Promise<FsrsCard[]> {
  const db = await getDb();
  return db.getAllFromIndex('cards', 'due', IDBKeyRange.upperBound(nowIso));
}
export async function getNewCards(): Promise<FsrsCard[]> {
  const db = await getDb();
  return db.getAllFromIndex('cards', 'state', 0);
}
export async function logReview(entry: Record<string, unknown>): Promise<void> {
  await (await getDb()).add('reviewLog', entry);
}

export async function getProgress(lessonId: string) {
  return (await getDb()).get('progress', lessonId);
}
export async function putProgress(progress: Record<string, unknown>): Promise<void> {
  await (await getDb()).put('progress', progress);
}
export async function putMistake(mistake: Record<string, unknown>): Promise<void> {
  await (await getDb()).put('mistakes', mistake);
}
export async function getOpenMistakes() {
  const db = await getDb();
  const all = await db.getAll('mistakes');
  return all.filter((m: any) => !m.resolved);
}

export async function replaceCharacters(entries: unknown[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('characters', 'readwrite');
  await tx.store.clear();
  for (const e of entries as any[]) await tx.store.put(e);
  await tx.done;
}
export async function getCharacter(char: string) {
  return (await getDb()).get('characters', char);
}
export async function putLesson(lesson: Record<string, unknown>): Promise<void> {
  await (await getDb()).put('lessons', lesson);
}
export async function getLesson(lessonId: string) {
  return (await getDb()).get('lessons', lessonId);
}
export async function getAllProgress() {
  return (await getDb()).getAll('progress');
}
export async function getAllCards(): Promise<FsrsCard[]> {
  return (await getDb()).getAll('cards');
}
export async function getCardsForWord(dictId: string): Promise<FsrsCard[]> {
  return (await getDb()).getAllFromIndex('cards', 'dictId', dictId);
}

export async function putRecording(rec: Record<string, unknown>): Promise<void> {
  await (await getDb()).put('recordings', rec);
}

// ---- M1.3: mistakes / review log / recordings / strokes ----
export async function getAllMistakes() {
  return (await getDb()).getAll('mistakes');
}
export async function getMistakesByDict(dictId: string) {
  return (await getDb()).getAllFromIndex('mistakes', 'dictId', dictId);
}
export async function getAllReviewLog() {
  return (await getDb()).getAll('reviewLog');
}
export async function getAllRecordings() {
  return (await getDb()).getAll('recordings');
}
/** Merge stroke graphics into character rows (content data, replaceable). */
export async function putCharacterStrokes(rows: { char: string; strokes: string[]; medians: number[][][] }[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('characters', 'readwrite');
  for (const r of rows) {
    const existing = await tx.store.get(r.char);
    await tx.store.put({ ...(existing ?? { char: r.char }), strokes: r.strokes, medians: r.medians });
  }
  await tx.done;
}
