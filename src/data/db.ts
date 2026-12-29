import { openDB, type IDBPDatabase } from 'idb';

export const DB_NAME = 'panda-chinese';
export const DB_VERSION = 1;

export const STORES = [
  'meta', 'dictionary', 'characters', 'lessons', 'cards',
  'reviewLog', 'progress', 'mistakes', 'settings', 'recordings',
] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBPDatabase> | null = null;

/**
 * Open (and migrate) the database. Migrations are additive by version;
 * user-data stores (cards/progress/mistakes/reviewLog/settings) are
 * never dropped on upgrade. Content stores (dictionary/characters/
 * lessons) may be replaced wholesale when contentVersion changes.
 */
export function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          db.createObjectStore('meta', { keyPath: 'key' });
          const dict = db.createObjectStore('dictionary', { keyPath: 'dictId' });
          dict.createIndex('hanzi', 'hanzi');
          dict.createIndex('pinyinPlain', 'pinyinPlain');
          db.createObjectStore('characters', { keyPath: 'char' });
          const lessons = db.createObjectStore('lessons', { keyPath: 'lessonId' });
          lessons.createIndex('stage', 'stage');
          lessons.createIndex('order', 'order');
          const cards = db.createObjectStore('cards', { keyPath: 'cardId' });
          cards.createIndex('due', 'due');
          cards.createIndex('dictId', 'dictId');
          cards.createIndex('skill', 'skill');
          cards.createIndex('state', 'state');
          const log = db.createObjectStore('reviewLog', { autoIncrement: true });
          log.createIndex('cardId', 'cardId');
          log.createIndex('reviewedAt', 'reviewedAt');
          db.createObjectStore('progress', { keyPath: 'lessonId' });
          const mistakes = db.createObjectStore('mistakes', { keyPath: 'mistakeId' });
          mistakes.createIndex('dictId', 'dictId');
          mistakes.createIndex('lessonId', 'lessonId');
          mistakes.createIndex('resolved', 'resolved');
          db.createObjectStore('settings', { keyPath: 'key' });
          const rec = db.createObjectStore('recordings', { keyPath: 'recordingId' });
          rec.createIndex('lessonId', 'lessonId');
        }
        // Future migrations: if (oldVersion < 2) { ...additive only... }
      },
    });
  }
  return dbPromise;
}

/** Test helper: forget the cached connection (fake-indexeddb in tests). */
export function resetDbForTests(): void {
  dbPromise = null;
}
