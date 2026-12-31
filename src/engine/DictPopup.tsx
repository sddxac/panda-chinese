import { useEffect, useState } from 'preact/hooks';
import { charByChar, dictById, wordAudioId } from '../data/content';
import { getCardsForWord, getSettings } from '../data/repositories';
import { favouriteWord } from './favorites';
import { PlayControls } from './PlayControls';

interface Props {
  dictId: string; onClose: () => void;
  /** Word voice from App's already-loaded settings; when omitted the
   *  popup reads settings itself (standalone use). */
  wordVoice?: 'female' | 'male';
}

/** Bottom-sheet dictionary popup; favourite button fixed at the bottom
 *  for thumb reach. */
export function DictPopup({ dictId, onClose, wordVoice }: Props) {
  const entry = dictById.get(dictId);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetchedVoice, setFetchedVoice] = useState<'female' | 'male'>('female');
  useEffect(() => {
    if (wordVoice) return;
    getSettings().then((s) => setFetchedVoice(s.wordVoice)).catch(() => {});
  }, [wordVoice]);
  const voice = wordVoice ?? fetchedVoice;
  useEffect(() => {
    getCardsForWord(dictId).then((c) => setSaved(c.length > 0)).catch(() => setSaved(false));
  }, [dictId]);
  if (!entry) return null;
  const save = async () => {
    setBusy(true);
    try { await favouriteWord(dictId); setSaved(true); } finally { setBusy(false); }
  };
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={entry.hanzi}>
        <button class="sheet-close" onClick={onClose} aria-label="Close">✕</button>
        <div class="dict-head">
          <span class="dict-hanzi">{entry.hanzi}</span>
          <span class="dict-pinyin">{entry.pinyin}</span>
          <PlayControls audioId={wordAudioId(entry, voice)} zh={entry.hanzi} compact />
        </div>
        <div class="dict-senses">{entry.senses.join('; ')}</div>
        <div class="muted small">
          {entry.pos ? `${entry.pos} · ` : ''}HSK 1{entry.introducedIn ? ` · lesson ${entry.introducedIn.replace('hsk1-', '')}` : ''}
        </div>
        <div class="dict-chars">
          {entry.characters.map((ch) => {
            const c = charByChar.get(ch);
            return (
              <span class="char-chip" key={ch}>
                <strong>{ch}</strong>
                {c ? <span class="muted"> {c.pinyin[0]}{c.radical ? ` · radical ${c.radical}` : ''}{c.meaningHint ? ` · ${c.meaningHint}` : ''}</span> : null}
              </span>
            );
          })}
        </div>
        <div class="sheet-actions">
          <button class="primary-btn" disabled={busy || saved === true} onClick={save}>
            {saved ? '✓ In your review queue' : '★ Save to review'}
          </button>
        </div>
      </div>
    </div>
  );
}
