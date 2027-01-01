import { useEffect, useRef, useState } from 'preact/hooks';
import { charByChar, dictById, wordAudioId } from '../data/content';
import { getCardsForWord, getSettings } from '../data/repositories';
import { favouriteWord } from './favorites';
import { PlayControls } from './PlayControls';
import { player } from './audio';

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
  const [note, setNote] = useState('');
  const [fetchedVoice, setFetchedVoice] = useState<'female' | 'male'>('female');
  useEffect(() => {
    if (wordVoice) return;
    let alive = true;
    getSettings()
      .then((s) => { if (alive) setFetchedVoice(s.wordVoice); })
      .catch(() => { if (alive) setNote('Could not load your voice setting — using the female voice.'); });
    return () => { alive = false; };
  }, [wordVoice]);
  const voice = wordVoice ?? fetchedVoice;
  // Generation this popup started (review6 #5): close/unmount
  // stops exactly that clip. A clip the page underneath was
  // playing -- or a newer same-word clip from elsewhere -- keeps
  // playing; resource-id matching could not tell them apart.
  const ownGen = useRef<number | null>(null);
  const dictIdRef = useRef(dictId);
  dictIdRef.current = dictId;
  const stopOwnAudio = () => { player.stopGeneration(ownGen.current); };
  const close = () => { stopOwnAudio(); onClose(); };
  useEffect(() => () => stopOwnAudio(), []);
  useEffect(() => {
    // Identity guard (review8 audit): a slow lookup for the
    // previous word must not set saved-state for this one.
    let alive = true;
    setSaved(null);
    getCardsForWord(dictId)
      .then((c) => { if (alive) setSaved(c.length > 0); })
      .catch(() => { if (alive) setNote('Could not check your review queue — storage may be unavailable.'); });
    return () => { alive = false; };
  }, [dictId]);
  if (!entry) return null;
  const save = async () => {
    if (busy) return;
    const forDictId = dictId;
    setBusy(true);
    try {
      await favouriteWord(forDictId);
      if (dictIdRef.current === forDictId) { setSaved(true); setNote(''); }
    } catch {
      if (dictIdRef.current === forDictId) {
        setNote('Could not save to your review queue — storage may be full. Tap Save to retry.');
      }
    } finally {
      if (dictIdRef.current === forDictId) setBusy(false);
    }
  };
  return (
    <div class="sheet-backdrop" onClick={close}>
      <div class="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={entry.hanzi}>
        <button class="sheet-close" onClick={close} aria-label="Close">✕</button>
        <div class="dict-head">
          <span class="dict-hanzi">{entry.hanzi}</span>
          <span class="dict-pinyin">{entry.pinyin}</span>
          <PlayControls audioId={wordAudioId(entry, voice)} zh={entry.hanzi} compact
            onPlay={(g) => { ownGen.current = g; }} />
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
        {note && <p class="feedback bad" role="alert">{note}</p>}
        <div class="sheet-actions">
          <button class="primary-btn" disabled={busy || saved === true} onClick={save}>
            {saved ? '✓ In your review queue' : '★ Save to review'}
          </button>
        </div>
      </div>
    </div>
  );
}
