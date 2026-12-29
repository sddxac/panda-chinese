import { ensureCardsForWord } from './fsrs';

/**
 * Favourite a word into FSRS review: create meaning/listening/pinyin-tone
 * cards (writing only if writing reinforcement is on or a character was
 * traced). Existing cards are never reset. Returns created card ids.
 */
export async function favouriteWord(
  dictId: string,
  opts: { tracedChars?: ReadonlySet<string>; now?: Date } = {},
): Promise<string[]> {
  return ensureCardsForWord(dictId, { source: 'favorite', ...opts });
}
