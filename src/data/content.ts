import courseJson from '../../content/course.json';
import dictJson from '../../content/dict/hsk1-dict.json';
import charsJson from '../../content/dict/characters.json';
import bonusJson from '../../content/bonus-dialogues.json';
import drillJson from '../../content/tone-drill.json';
import maleJson from '../../content/word-audio-male.json';
import type { DictEntry, Lesson, StrokeData } from './types';
import { getMeta, setMeta, replaceDictionary, replaceCharacters, getLesson, putLesson, putCharacterStrokes, getCharacter } from './repositories';

export const course = courseJson as any;
export const CONTENT_VERSION: string = course.contentVersion;
export const dictEntries = (dictJson as any).entries as DictEntry[];
export const dictById = new Map(dictEntries.map((e) => [e.dictId, e]));
export const characterEntries = (charsJson as any).characters as any[];
export const charByChar = new Map(characterEntries.map((c) => [c.char, c]));

/** v0.3.0 bonus content: 18 life dialogues + tone drill (outside FSRS). */
export const bonusDialogues = (bonusJson as any).dialogues as any[];
export const toneDrillItems = (drillJson as any).items as any[];
const maleAudioByDictId = (maleJson as any).entries as Record<string, string>;

/** Word clip for the chosen dictionary voice (female = entry.audioId). */
export function wordAudioId(entry: DictEntry, voice: 'female' | 'male'): string | null {
  if (voice === 'male') return maleAudioByDictId[entry.dictId] ?? entry.audioId ?? null;
  return entry.audioId ?? null;
}

// Lesson JSON is lazy-loaded per lesson (code-split by Vite glob).
const lessonModules = import.meta.glob('../../content/lessons/*.json');

export function authoredLessons(): { lessonId: string; titleEn: string; titleZh?: string; canDoEn?: string; stage: string }[] {
  const out: any[] = [];
  for (const s of course.stages) {
    for (const l of s.lessons) if (l.file) out.push({ ...l, stage: s.stage });
  }
  return out;
}

/** Seed dictionary + characters into IndexedDB on first run / content upgrade.
 *  Concurrent callers share ONE run (review8 audit); a failure
 *  clears the memo so a later call can retry. */
let seededPromise: Promise<void> | null = null;
export function ensureSeeded(): Promise<void> {
  if (!seededPromise) {
    seededPromise = (async () => {
      const seeded = await getMeta<string>('contentVersion');
      if (seeded === CONTENT_VERSION) return;
      await replaceDictionary(dictEntries);
      await replaceCharacters(characterEntries);
      await setMeta('contentVersion', CONTENT_VERSION);
    })().catch((e) => { seededPromise = null; throw e; });
  }
  return seededPromise;
}

/**
 * Stroke graphics (246 chars, ~486 KiB raw) are a lazy chunk: only loaded
 * when a writing block / writing card first opens, then seeded into the
 * IndexedDB characters store so later opens are local. Keys are ASCII
 * Unicode hex (u597d) — see tools/build-strokes.mjs.
 */
let strokeCache: Map<string, StrokeData> | null = null;
let strokePromise: Promise<Map<string, StrokeData>> | null = null;
export function loadStrokeData(): Promise<Map<string, StrokeData>> {
  if (strokeCache) return Promise.resolve(strokeCache);
  if (!strokePromise) {
    strokePromise = loadStrokeDataOnce()
      .catch((e) => { strokePromise = null; throw e; });
  }
  return strokePromise;
}
async function loadStrokeDataOnce(): Promise<Map<string, StrokeData>> {
  const mod: any = await import('../../content/strokes/hsk1-strokes.json');
  const data = mod.default ?? mod;
  const map = new Map<string, StrokeData>();
  for (const c of characterEntries) {
    const key = `u${c.char.codePointAt(0).toString(16).padStart(4, '0')}`;
    if (data.entries[key]) map.set(c.char, data.entries[key]);
  }
  strokeCache = map;
  // Seed IndexedDB characters layer (content data; user data untouched).
  try {
    if ((await getMeta<string>('strokesVersion')) !== CONTENT_VERSION) {
      await putCharacterStrokes([...map.entries()].map(([char, s]) => ({ char, ...s })));
      await setMeta('strokesVersion', CONTENT_VERSION);
    }
  } catch { /* in-memory map still serves this session */ }
  return map;
}

export async function getStrokeData(char: string): Promise<StrokeData | undefined> {
  const row: any = await getCharacter(char).catch(() => undefined);
  if (row?.strokes && row?.medians) return { strokes: row.strokes, medians: row.medians };
  return (await loadStrokeData()).get(char);
}

/** Load a lesson: IndexedDB cache first, else lazy import + cache.
 *  Cache is invalidated when the lesson's contentVersion differs. */
export async function loadLesson(lessonId: string): Promise<Lesson> {
  const cached = await getLesson(lessonId);
  if (cached && cached.contentVersion === CONTENT_VERSION) return cached as Lesson;
  const path = `../../content/lessons/${lessonId}.json`;
  const loader = lessonModules[path];
  if (!loader) throw new Error(`lesson not found: ${lessonId}`);
  const mod: any = await loader();
  const lesson = (mod.default ?? mod) as Lesson;
  await putLesson(lesson as unknown as Record<string, unknown>);
  return lesson;
}
