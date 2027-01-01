import { useEffect, useState } from 'preact/hooks';
import { player, AUDIO_NOTE, type PlayerState } from './audio';

/** Play / replay / 0.75x-1x controls for one clip. Compact = dialogue
 *  lines; full = roleplay NPC + speaking shadowing. `label` overrides
 *  the play button's accessible name (e.g. "Play female voice for 马"
 *  where two buttons sit side by side); while playing it becomes the
 *  matching "Stop …" name. Default stays "Play audio" / "Playing". */
export function PlayControls({ audioId, zh, compact = false, label, onPlay, adoptGeneration }: {
  audioId?: string | null; zh: string; compact?: boolean; label?: string;
  /** Reports the playback generation this control started, so a
   *  parent page/popup can stop exactly its own clip on leave
   *  (review6 #5). */
  onPlay?: (generation: number) => void;
  /** Generation started elsewhere FOR this control (roleplay NPC
   *  auto-play, review7 #4): the control adopts it as its own, so
   *  it shows Stop and its slow toggle retunes the ongoing clip. */
  adoptGeneration?: number | null;
}) {
  const [rate, setRate] = useState(1);
  const [ps, setPs] = useState<PlayerState>(player.state);
  useEffect(() => player.subscribe(setPs), []);
  // Ownership is the generation THIS control started, not the
  // audioId (review6 #5): another control playing the same clip
  // must not light this one up or be stopped by it.
  const [ownGen, setOwnGen] = useState<number | null>(null);
  useEffect(() => {
    if (adoptGeneration != null) setOwnGen(adoptGeneration);
  }, [adoptGeneration]);
  const mine = ps.status === 'playing' && ownGen !== null
    && ps.generation === ownGen;
  const temporary = mine && ps.mode === 'temporary';
  // While mine is playing, the player's rate is the truth (a failed
  // native retune rolls it back); local state is the preference
  // for the next play.
  const shownRate = mine ? ps.rate : rate;

  const play = (r = rate) => {
    const { generation } = player.start({ audioId, zh, rate: r });
    setOwnGen(generation);
    onPlay?.(generation);
  };
  const toggleRate = () => {
    const r = shownRate === 1 ? 0.75 : 1;
    setRate(r);
    if (mine) void player.setRate(r, ownGen ?? undefined);
  };

  return (
    <span class="play-wrap">
      <button class="play-btn"
        aria-label={mine
          ? (label ? label.replace(/^Play /, 'Stop ') : 'Playing')
          : (label ?? 'Play audio')}
        onClick={() => (mine ? player.stopGeneration(ownGen) : play())}>{mine ? '■' : '▶'}</button>
      {!compact && (
        <button class="chip-btn" aria-label="Replay" onClick={() => play()}>↺ Replay</button>
      )}
      <button class={`chip-btn ${shownRate === 0.75 ? 'on' : ''}`} aria-label="Toggle slow playback"
        onClick={toggleRate}>{shownRate === 0.75 ? '0.75x ✓' : '0.75x'}</button>
      {temporary && <span class="muted small">{AUDIO_NOTE}</span>}
    </span>
  );
}
