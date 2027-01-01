import { useEffect, useRef } from 'preact/hooks';
import { bonusDialogues, toneDrillItems } from '../data/content';
import { PlayControls } from '../engine/PlayControls';
import { player } from '../engine/audio';

/** v0.3.0 bonus content pages: life dialogues + tone drill.
 *  Outside the 30 lessons and FSRS; bonus colloquial words allowed. */

/** Stop playback on unmount AND whenever `key` changes. The dialogue
 *  list and detail are the same component instance (route prop change,
 *  no unmount), so an unmount-only cleanup left audio playing after
 *  "← All dialogues". Pass the route identity as `key`. */
function useStopOnLeave(key?: string) {
  // Stop only the generation started on this page (review6 #5).
  const ownGen = useRef<number | null>(null);
  useEffect(() => () => { player.stopGeneration(ownGen.current); }, [key]);
  return (g: number) => { ownGen.current = g; };
}

export function BonusDialoguesPage({ dialogueId }: { dialogueId?: string }) {
  const trackPlay = useStopOnLeave(dialogueId);
  const dialogue = dialogueId
    ? bonusDialogues.find((d) => d.id === dialogueId)
    : undefined;

  if (dialogueId && !dialogue) {
    return (
      <div class="card">
        <h2>Bonus Dialogues · 生活对话</h2>
        <p class="muted">Dialogue not found.</p>
        <p><a href="#/bonus">← All dialogues</a></p>
      </div>
    );
  }

  if (!dialogue) {
    return (
      <div class="card">
        <h2>Bonus Dialogues · 生活对话</h2>
        <p class="muted small">{bonusDialogues.length} everyday scenes the way people actually talk —
          ordering, paying, taxis, hotels and more. Listen line by line or
          play the whole conversation.</p>
        {bonusDialogues.map((d) => (
          <a class="lesson-row" key={d.id} href={`#/bonus/${d.id}`}>
            <span class="lesson-main">
              <span class="lesson-title">{d.titleEn}</span>
              <span class="lesson-zh muted small">{d.titleZh}</span>
            </span>
            <span class="lesson-status muted">{d.lines.length} lines</span>
          </a>
        ))}
      </div>
    );
  }

  const fullZh = dialogue.lines.map((l: any) => l.zh).join('');
  return (
    <div class="card">
      <p><a href="#/bonus">← All dialogues</a></p>
      <h2>{dialogue.titleEn} · {dialogue.titleZh}</h2>
      <div class="bonus-full">
        <PlayControls audioId={dialogue.fullAudioId} zh={fullZh} onPlay={trackPlay} />
        <span class="muted small">Play the whole conversation</span>
      </div>
      {dialogue.lines.map((l: any, i: number) => (
        <div class={`bonus-line ${l.gender}`} key={i}>
          <div class="bonus-role muted small">{l.role}</div>
          <div class="bonus-zh">{l.zh}</div>
          <div class="bonus-py">{l.pinyin}</div>
          <div class="muted small">{l.en}</div>
          <PlayControls audioId={l.audioId} zh={l.zh} compact onPlay={trackPlay} />
        </div>
      ))}
    </div>
  );
}

const DRILL_GROUPS: { group: string; title: string; note: string }[] = [
  { group: 'tones', title: 'Four tones · 四声', note: 'Same syllable, four tones — the tone changes the word.' },
  { group: 'initials-jqx', title: 'j / q / x', note: 'Tongue tip down behind the lower teeth, lips spread.' },
  { group: 'initials-zhchsh', title: 'zh / ch / sh', note: 'Tongue curled back — the “retroflex” sounds.' },
  { group: 'initials-zcs', title: 'z / c / s', note: 'Tongue tip behind the upper teeth, flatter than zh/ch/sh.' },
];

export function ToneDrillPage() {
  const trackPlay = useStopOnLeave();
  return (
    <>
      <div class="card">
        <h2>Tone Drill · 声调练习</h2>
        <p class="muted small">Minimal pairs for tones and easily confused
          initials. Tap ♀ or ♂ to hear each word in both voices.</p>
      </div>
      {DRILL_GROUPS.map((g) => (
        <div class="card" key={g.group}>
          <h2>{g.title}</h2>
          <p class="muted small">{g.note}</p>
          {toneDrillItems.filter((it) => it.group === g.group).map((it) => (
            <div class="drill-row" key={it.audioFemale}>
              <span class="drill-hanzi">{it.hanzi}</span>
              <span class="drill-py">{it.pinyin}</span>
              <span class="drill-en muted small">{it.en}</span>
              <span class="drill-voices">
                <span class="drill-voice-label" aria-hidden="true">♀</span>
                <PlayControls audioId={it.audioFemale} zh={it.hanzi} compact onPlay={trackPlay}
                  label={`Play female voice for ${it.hanzi}`} />
                <span class="drill-voice-label" aria-hidden="true">♂</span>
                <PlayControls audioId={it.audioMale} zh={it.hanzi} compact onPlay={trackPlay}
                  label={`Play male voice for ${it.hanzi}`} />
              </span>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
