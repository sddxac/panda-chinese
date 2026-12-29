import { useState } from 'preact/hooks';
import type { Sentence, Settings, Token } from '../data/types';

export const TONE_CLASSES = ['tone-0', 'tone-1', 'tone-2', 'tone-3', 'tone-4'];
export function toneClass(tone: number[] | undefined): string {
  return TONE_CLASSES[tone?.[0] ?? 0] ?? 'tone-0';
}
/** Whether pinyin shows for a token under the current mode. */
export function pinyinVisible(mode: Settings['pinyinMode'], revealed: boolean): boolean {
  return mode === 'always' || (mode === 'tap' && revealed);
}

interface Props {
  sentence: Sentence;
  pinyinMode: Settings['pinyinMode'];
  onWord?: (dictId: string) => void;
  showEnglish?: boolean;
}

/**
 * Pre-tokenized text: each token is one unbreakable block (pinyin over
 * hanzi), blocks wrap as whole words so lines never misalign on narrow
 * screens. Tap targets are >=44px tall for one-handed use.
 */
export function TokenText({ sentence, pinyinMode, onWord, showEnglish = true }: Props) {
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const tap = (tok: Token, i: number) => {
    if (pinyinMode === 'tap' && !revealed.has(i)) {
      setRevealed(new Set(revealed).add(i));
      return;
    }
    if (tok.dictId && onWord) onWord(tok.dictId);
  };
  return (
    <div class="sentence">
      <div class="token-line">
        {sentence.tokens.map((tok, i) => {
          const isPunct = !tok.pinyin;
          const showPy = !isPunct && pinyinVisible(pinyinMode, revealed.has(i));
          return (
            <button
              key={i}
              type="button"
              class={`token ${isPunct ? 'punct' : ''} ${tok.dictId ? 'word' : ''}`}
              onClick={() => tap(tok, i)}
              aria-label={tok.gloss ?? tok.t}
            >
              <span class={`token-py ${toneClass(tok.tone)}`}>
                {showPy ? tok.pinyin : '\u00a0'}
              </span>
              <span class={`token-zh ${toneClass(tok.tone)}`}>{tok.t}</span>
            </button>
          );
        })}
      </div>
      {showEnglish && sentence.en && <div class="sentence-en">{sentence.en}</div>}
    </div>
  );
}
