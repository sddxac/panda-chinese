#!/usr/bin/env python3
"""Import stockpiled HSK 1 bonus assets (assets-backlog/, gitignored)
into the shipped app: content JSON + public/audio clips + manifest
entries. Idempotent; safe to re-run. Source assets were synthesized
31 Dec 2026 (Azure S0, Xiaoxiao/Yunxi, -16 LUFS mono 24kHz 40kbps).

Outputs:
  content/bonus-dialogues.json  18 dialogues, 92 lines + full reads
  content/tone-drill.json       77 words, dual voice
  content/word-audio-male.json  dictId -> male audioId for all 300 words
  public/audio/aud-bonus-*.mp3 / aud-drill-*.mp3 / aud-w-*-male.mp3
  manifest entries merged into content/audio/manifest.json and
  public/audio/manifest.json (runtime copy: file + duration only)

Rate / SSML provenance: re-recorded backlog clips may carry their
actual synthesis parameters in the backlog manifest -- per file or per
item "rate" / "ssmlText" (e.g. a slower drill rate, or a phoneme tag
forcing 切 to qiè), or a section-wide generation.rate. The importer
propagates those into the shipped manifest entry and its hash, so a
re-import never rewrites a slower/phoneme-forced clip back to the old
hard-coded rate. Entries without them keep the historical defaults
(dialogue lines/full 0%, drill/words -10%).

The dialogue "full" clips are concatenated multi-voice reads; their
manifest entries are marked concatenated + doNotRegenerate so
tools/gen-audio.py never re-synthesizes the joined transcript in a
single voice (not even with --force/--only).
"""
import hashlib
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKLOG = ROOT / "assets-backlog"
PUBLIC_AUDIO = ROOT / "public" / "audio"
FORMAT = "mp3 mono 40kbps 24kHz loudnorm-16LUFS"
VOICES = {"female": "zh-CN-XiaoxiaoNeural", "male": "zh-CN-YunxiNeural"}
FULL_NOTE = ("Concatenated multi-voice read of the dialogue lines; "
             "text is the joined transcript. Never regenerate as a "
             "single voice -- rebuild via tools/import-hsk1-bonus.py.")


def load(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def dump(p, obj):
    Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def copy_if_changed(src, dest) -> bool:
    """Copy src to dest unless dest already holds identical bytes.

    Byte comparison, not size: a re-recorded clip can coincidentally
    have the same byte length as the clip it replaces.
    """
    src, dest = Path(src), Path(dest)
    if dest.exists() and dest.read_bytes() == src.read_bytes():
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dest)
    return True


def entry_hash(voice, rate, text, ssml_text=None,
               provider="azure-ai-speech") -> str:
    """Same hash gen-audio.py computes: covers ssmlText when present."""
    return hashlib.sha256(
        "|".join([provider, voice, rate, FORMAT,
                  ssml_text or text]).encode("utf-8")
    ).hexdigest()[:20]


MUSE_NOTE = ("Single-char clip: Muse built-in Chinese TTS synthetic "
             "voice; never regenerate via Azure (tone 3 flattening).")


def muse_ship_kwargs(f) -> dict:
    """ship() kwargs for a backlog file re-synthesized with Muse TTS.

    Marked doNotRegenerate so gen-audio.py never overwrites it with an
    Azure clip (same protection as concatenated full reads)."""
    if not isinstance(f, dict) or f.get("source") != "muse-tts":
        return {}
    return {"provider": "muse-tts",
            "rate": f"muse-speed-{f['speed']}",
            "extra": {"source": "muse-tts", "speed": f["speed"],
                      "doNotRegenerate": True, "note": MUSE_NOTE}}


def resolve_rate(default, *sources) -> str:
    """First explicit rate wins: per-file, then per-item/dialogue, then
    the backlog section's generation.rate; else the historical default.
    Sources may be dicts or None."""
    for src in sources:
        if isinstance(src, dict) and src.get("rate"):
            return src["rate"]
    return default


def resolve_ssml_text(*sources):
    """First explicit per-file/per-item ssmlText, else None. (No
    generation-level ssmlText: SSML bodies are per-clip.)"""
    for src in sources:
        if isinstance(src, dict) and src.get("ssmlText"):
            return src["ssmlText"]
    return None


class Importer:
    """Ships backlog clips into public/audio + both manifests."""

    def __init__(self, content_manifest, public_manifest,
                 public_audio=PUBLIC_AUDIO):
        self.content_manifest = content_manifest
        self.public_manifest = public_manifest
        self.public_audio = Path(public_audio)
        self.added = 0

    def ship(self, audio_id, src, text, speaker, gender, rate,
             ssml_text=None, voice=None, extra=None,
             provider="azure-ai-speech"):
        """Copy clip into public/audio and register in both manifests."""
        dest = self.public_audio / f"{audio_id}.mp3"
        copy_if_changed(src, dest)
        voice = voice or VOICES[gender]
        entry = {
            "file": f"audio/{audio_id}.mp3",
            "status": "generated",
            "provider": provider,
            "voice": voice,
            "text": text,
            "format": FORMAT,
            "speaker": speaker,
            "rate": rate,
            "hash": entry_hash(voice, rate, text, ssml_text, provider),
            "durationSec": None,  # filled by caller when known
            "sizeBytes": dest.stat().st_size,
        }
        if ssml_text:
            entry["ssmlText"] = ssml_text
        if extra:
            entry.update(extra)
        if audio_id not in self.content_manifest["entries"]:
            self.added += 1
        self.content_manifest["entries"][audio_id] = entry
        self.public_manifest["entries"][audio_id] = {
            "file": entry["file"], "durationSec": None}
        return entry

    def set_duration(self, audio_id, dur):
        self.content_manifest["entries"][audio_id]["durationSec"] = dur
        self.public_manifest["entries"][audio_id]["durationSec"] = dur


def main() -> None:
    imp = Importer(load(ROOT / "content/audio/manifest.json"),
                   load(PUBLIC_AUDIO / "manifest.json"))

    # ---- 1. Bonus dialogues ----
    dlg_src = load(BACKLOG / "hsk1-dialogues/manifest.json")
    dlg_gen = dlg_src.get("generation") or {}
    dialogues = []
    for d in dlg_src["dialogues"]:
        short = d["id"].split("-")[0]  # d01
        lines = []
        for ln in d["lines"]:
            audio_id = f"aud-bonus-{short}-s{ln['index']:02d}"
            imp.ship(audio_id, BACKLOG / "hsk1-dialogues" / ln["file"],
                     ln["zh"], ln["role"], ln["gender"],
                     resolve_rate("0%", ln, d, dlg_gen),
                     ssml_text=resolve_ssml_text(ln),
                     voice=ln.get("voice"))
            imp.set_duration(audio_id, ln.get("durationSec"))
            lines.append({
                "role": ln["role"], "gender": ln["gender"], "zh": ln["zh"],
                "pinyin": ln["pinyin"], "en": ln["en"], "audioId": audio_id,
            })
        full_id = f"aud-bonus-{short}-full"
        full_text = "".join(ln["zh"] for ln in d["lines"])
        # Concatenated multi-voice read: mark it so gen-audio never
        # re-synthesizes the joined transcript in the female voice.
        imp.ship(full_id, BACKLOG / "hsk1-dialogues" / d["fullFile"],
                 full_text, None, "female",
                 resolve_rate("0%", d.get("full") or {}, d, dlg_gen),
                 ssml_text=resolve_ssml_text(d.get("full") or {}),
                 extra={"concatenated": True, "doNotRegenerate": True,
                        "note": FULL_NOTE})
        dialogues.append({
            "id": d["id"], "titleZh": d["titleZh"], "titleEn": d["titleEn"],
            "fullAudioId": full_id, "lines": lines,
        })
    assert len(dialogues) == 18 and sum(len(d["lines"]) for d in dialogues) == 92
    dump(ROOT / "content/bonus-dialogues.json", {
        "schemaVersion": 1,
        "note": "HSK 1 bonus life dialogues (original content, bonus colloquial "
                "words allowed; outside the 300-word list and FSRS). Audio: "
                "Azure S0 synthetic voices Xiaoxiao/Yunxi.",
        "dialogues": dialogues,
    })

    # ---- 2. Tone drill ----
    drill_src = load(BACKLOG / "pinyin-drill/manifest.json")
    drill_gen = drill_src.get("generation") or {}
    items = []
    for it in drill_src["items"]:
        ids = {}
        for gender in ("female", "male"):
            f = it["files"][gender]
            audio_id = "aud-drill-" + f["file"].removesuffix(".mp3")
            mk = muse_ship_kwargs(f)
            imp.ship(audio_id, BACKLOG / "pinyin-drill" / f["file"],
                     it["hanzi"], None, gender,
                     mk.pop("rate", None) or
                     resolve_rate("-10%", f, it, drill_gen),
                     ssml_text=resolve_ssml_text(f, it),
                     voice=f.get("voice"), **mk)
            imp.set_duration(audio_id, f.get("durationSec"))
            ids[gender] = audio_id
        items.append({
            "group": it["group"], "set": it["set"], "hanzi": it["hanzi"],
            "pinyin": it["pinyin"], "en": it["en"],
            "audioFemale": ids["female"], "audioMale": ids["male"],
        })
    assert len(items) == 77
    dump(ROOT / "content/tone-drill.json", {
        "schemaVersion": 1,
        "note": "Tone and easily-confused-initial minimal pairs, dual voice. "
                "Audio: single-char synthetic voices generated with Muse "
                "(切 qie4 kept Azure phoneme-forced).",
        "items": items,
    })

    # ---- 3. Male voice for all 300 HSK 1 dictionary words ----
    dict_entries = load(ROOT / "content/dict/hsk1-dict.json")["entries"]
    by_syllabus = {e["syllabusNo"]: e for e in dict_entries}
    male_map = {}

    male_src = load(BACKLOG / "hsk1-words-male/manifest.json")
    male_gen = male_src.get("generation") or {}
    for w in male_src["words"]:
        no = int(w["id"].removeprefix("w-hsk1-"))
        entry = by_syllabus[no]
        assert entry["hanzi"] == w["hanzi"], (entry, w)
        audio_id = entry["audioId"] + "-male"
        mk = muse_ship_kwargs(w["file"])
        imp.ship(audio_id, BACKLOG / "hsk1-words-male" / w["file"]["file"],
                 w["hanzi"], None, "male",
                 mk.pop("rate", None) or
                 resolve_rate("-10%", w["file"], w, male_gen),
                 ssml_text=resolve_ssml_text(w["file"], w),
                 voice=w["file"].get("voice"), **mk)
        imp.set_duration(audio_id, w["file"].get("durationSec"))
        male_map[entry["dictId"]] = audio_id
    assert len(male_map) == 274, len(male_map)

    # Remaining 26 words overlap the tone drill (same hanzi + reading):
    # reuse the drill male clip under the word's own audioId. Rate/SSML
    # follow the drill clip actually reused, not the word defaults.
    drill_by_word = {(it["hanzi"], it["pinyin"]): it for it in drill_src["items"]}
    overlap = 0
    for entry in dict_entries:
        if entry["dictId"] in male_map:
            continue
        it = drill_by_word.get((entry["hanzi"], entry["pinyin"]))
        assert it, f"no male audio source for {entry['dictId']} {entry['hanzi']} {entry['pinyin']}"
        audio_id = entry["audioId"] + "-male"
        f = it["files"]["male"]
        mk = muse_ship_kwargs(f)
        imp.ship(audio_id, BACKLOG / "pinyin-drill" / f["file"],
                 entry["hanzi"], None, "male",
                 mk.pop("rate", None) or
                 resolve_rate("-10%", f, it, drill_gen),
                 ssml_text=resolve_ssml_text(f, it),
                 voice=f.get("voice"), **mk)
        imp.set_duration(audio_id, f.get("durationSec"))
        male_map[entry["dictId"]] = audio_id
        overlap += 1
    assert overlap == 26 and len(male_map) == 300, (overlap, len(male_map))
    dump(ROOT / "content/word-audio-male.json", {
        "schemaVersion": 1,
        "note": "Male-voice (Yunxi) audioId per HSK 1 dictionary word; "
                "female voice is DictEntry.audioId. 274 clips synthesized "
                "for this map, 26 reused from the tone drill (same reading).",
        "entries": dict(sorted(male_map.items())),
    })

    dump(ROOT / "content/audio/manifest.json", imp.content_manifest)
    dump(PUBLIC_AUDIO / "manifest.json", imp.public_manifest)
    print(f"dialogues 18/92 lines, drill 77, male words 300 "
          f"(274 new + 26 drill), manifest entries total "
          f"{len(imp.content_manifest['entries'])}, newly added {imp.added}")


if __name__ == "__main__":
    main()
