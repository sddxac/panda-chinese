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


def load(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def dump(p, obj):
    Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


content_manifest = load(ROOT / "content/audio/manifest.json")
public_manifest = load(PUBLIC_AUDIO / "manifest.json")
added = 0


def ship(audio_id, src, text, speaker, gender, rate):
    """Copy clip into public/audio and register in both manifests."""
    global added
    dest = PUBLIC_AUDIO / f"{audio_id}.mp3"
    if not dest.exists() or dest.stat().st_size != Path(src).stat().st_size:
        shutil.copyfile(src, dest)
    entry = {
        "file": f"audio/{audio_id}.mp3",
        "status": "generated",
        "provider": "azure-ai-speech",
        "voice": VOICES[gender],
        "text": text,
        "format": FORMAT,
        "speaker": speaker,
        "rate": rate,
        "hash": hashlib.sha256(
            "|".join(["azure-ai-speech", VOICES[gender], rate, FORMAT, text]).encode("utf-8")
        ).hexdigest()[:20],
        "durationSec": None,  # filled by caller when known
        "sizeBytes": dest.stat().st_size,
    }
    if audio_id not in content_manifest["entries"]:
        added += 1
    content_manifest["entries"][audio_id] = entry
    public_manifest["entries"][audio_id] = {"file": entry["file"], "durationSec": None}
    return entry


def set_duration(audio_id, dur):
    content_manifest["entries"][audio_id]["durationSec"] = dur
    public_manifest["entries"][audio_id]["durationSec"] = dur


# ---- 1. Bonus dialogues ----
dlg_src = load(BACKLOG / "hsk1-dialogues/manifest.json")
dialogues = []
for d in dlg_src["dialogues"]:
    short = d["id"].split("-")[0]  # d01
    lines = []
    for ln in d["lines"]:
        audio_id = f"aud-bonus-{short}-s{ln['index']:02d}"
        ship(audio_id, BACKLOG / "hsk1-dialogues" / ln["file"],
             ln["zh"], ln["role"], ln["gender"], "0%")
        set_duration(audio_id, ln.get("durationSec"))
        lines.append({
            "role": ln["role"], "gender": ln["gender"], "zh": ln["zh"],
            "pinyin": ln["pinyin"], "en": ln["en"], "audioId": audio_id,
        })
    full_id = f"aud-bonus-{short}-full"
    full_text = "".join(ln["zh"] for ln in d["lines"])
    ship(full_id, BACKLOG / "hsk1-dialogues" / d["fullFile"],
         full_text, None, "female", "0%")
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
items = []
for it in drill_src["items"]:
    ids = {}
    for gender in ("female", "male"):
        f = it["files"][gender]
        audio_id = "aud-drill-" + f["file"].removesuffix(".mp3")
        ship(audio_id, BACKLOG / "pinyin-drill" / f["file"],
             it["hanzi"], None, gender, "-10%")
        set_duration(audio_id, f.get("durationSec"))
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
            "Audio: Azure S0 synthetic voices Xiaoxiao/Yunxi.",
    "items": items,
})

# ---- 3. Male voice for all 300 HSK 1 dictionary words ----
dict_entries = load(ROOT / "content/dict/hsk1-dict.json")["entries"]
by_syllabus = {e["syllabusNo"]: e for e in dict_entries}
male_map = {}

male_src = load(BACKLOG / "hsk1-words-male/manifest.json")
for w in male_src["words"]:
    no = int(w["id"].removeprefix("w-hsk1-"))
    entry = by_syllabus[no]
    assert entry["hanzi"] == w["hanzi"], (entry, w)
    audio_id = entry["audioId"] + "-male"
    ship(audio_id, BACKLOG / "hsk1-words-male" / w["file"]["file"],
         w["hanzi"], None, "male", "-10%")
    set_duration(audio_id, w["file"].get("durationSec"))
    male_map[entry["dictId"]] = audio_id
assert len(male_map) == 274, len(male_map)

# Remaining 26 words overlap the tone drill (same hanzi + reading):
# reuse the drill male clip under the word's own audioId.
drill_by_word = {(it["hanzi"], it["pinyin"]): it for it in drill_src["items"]}
overlap = 0
for entry in dict_entries:
    if entry["dictId"] in male_map:
        continue
    it = drill_by_word.get((entry["hanzi"], entry["pinyin"]))
    assert it, f"no male audio source for {entry['dictId']} {entry['hanzi']} {entry['pinyin']}"
    audio_id = entry["audioId"] + "-male"
    f = it["files"]["male"]
    ship(audio_id, BACKLOG / "pinyin-drill" / f["file"],
         entry["hanzi"], None, "male", "-10%")
    set_duration(audio_id, f.get("durationSec"))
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

dump(ROOT / "content/audio/manifest.json", content_manifest)
dump(PUBLIC_AUDIO / "manifest.json", public_manifest)
print(f"dialogues 18/92 lines, drill 77, male words 300 "
      f"(274 new + 26 drill), manifest entries total "
      f"{len(content_manifest['entries'])}, newly added {added}")
