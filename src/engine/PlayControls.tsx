import { useEffect, useState } from 'preact/hooks';
import { player, AUDIO_NOTE, type PlayerState } from './audio';

/** Play / replay / 0.75x-1x controls for one clip. Compact = dialogue
 *  lines; full = roleplay NPC + speaking shadowing. `label` overrides
 *  the play button's accessible name (e.g. "Play female voice for 马"
 *  where two buttons sit side by side); while playing it becomes the
 *  matching "Stop …" name. Default stays "Play audio" / "Playing". */
export function PlayControls({ audioId, zh, compact = false, label }: {
  audioId?: string | null; zh: string; compact?: boolean; label?: string;
}) {
  const [rate, setRate] = useState(1);
  const [ps, setPs] = useState<PlayerState>(player.state);
  useEffect(() => player.subscribe(setPs), []);
  const mine = ps.status === 'playing'
    && (audioId ? ps.audioId === audioId : ps.zh === zh);
  const temporary = mine && ps.mode === 'temporary';

  const play = (r = rate) => { void player.play({ audioId, zh, rate: r }); };
  const toggleRate = () => {
    const r = rate === 1 ? 0.75 : 1;
    setRate(r);
    if (mine) void player.setRate(r);
  };

  return (
    <span class="play-wrap">
      <button class="play-btn"
        aria-label={mine
          ? (label ? label.replace(/^Play /, 'Stop ') : 'Playing')
          : (label ?? 'Play audio')}
        onClick={() => (mine ? player.stop() : play())}>{mine ? '■' : '▶'}</button>
      {!compact && (
        <button class="chip-btn" aria-label="Replay" onClick={() => play()}>↺ Replay</button>
      )}
      <button class={`chip-btn ${rate === 0.75 ? 'on' : ''}`} aria-label="Toggle slow playback"
        onClick={toggleRate}>{rate === 0.75 ? '0.75x ✓' : '0.75x'}</button>
      {temporary && <span class="muted small">{AUDIO_NOTE}</span>}
    </span>
  );
}
