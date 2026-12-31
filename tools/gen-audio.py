#!/usr/bin/env python3
"""PandaChinese TTS audio pipeline (M1.2).

Generates one MP3 per audioId in content/audio/manifest.json using the
Azure AI Speech *paid* tier (Standard S0) prebuilt neural voices, whose
output the Microsoft Product Terms allow customers to use "including for
commercial purposes" (see docs/01-architecture.md, Azure licence check).
Free tier F0 does NOT carry that grant -- never generate shipping audio
on F0.

Design:
- Hash cache: sha256(provider|voice|rate|format|ssml-text). Raw Azure
  output is cached under content/audio/.cache/<hash>.mp3, so re-runs,
  resumed runs and local text edits only call the API for entries whose
  text/voice/params actually changed. Identical text+voice entries
  (e.g. a word and a listening item) share one API call.
- Dual voices: dialogue/roleplay speakers map to two voices
  (speaker A female / speaker B male); single dictionary words and
  narration use the clear female voice. All configurable below / CLI.
- Post: ffmpeg loudnorm to -16 LUFS, mono 24 kHz, ~40 kbps MP3,
  written to public/audio/<audioId>.mp3 (ASCII names only) plus a
  runtime manifest public/audio/manifest.json the player lazy-loads.
- Secrets: the Azure S0 subscription key lives in the Muse Secure Vault
  (connection custom.azure-speech, region uksouth) and is injected by the
  custom-connector surrogate channel inside the helper
  ~/workspace/custom-connectors/custom.azure-speech/bin/tts.py. This
  script never sees a real key; no key in env/code/logs.

Usage:
  python3 tools/gen-audio.py --dry-run          # no API, no cost
  python3 tools/gen-audio.py --write-manifest   # enrich manifest fields only
  python3 tools/gen-audio.py                    # generate missing/stale
  python3 tools/gen-audio.py --only aud-hsk1-01-dlg-01 --force
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import xml.sax.saxutils as sax
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / "content/audio/manifest.json"
LESSONS = ROOT / "content/lessons"
MOCK_EXAMS = ROOT / "content/mock-exams.json"
CACHE_DIR = ROOT / "content/audio/.cache"
OUT_DIR = ROOT / "public/audio"

# --- Voice configuration (Azure prebuilt neural voice names) -----------
# Speaker A (Anna / learner lines / narration / dictionary words):
VOICE_FEMALE = os.environ.get("PANDA_VOICE_FEMALE", "zh-CN-XiaoxiaoNeural")
# Speaker B (Li Ming / NPC male lines). Alternative deeper adult male:
# zh-CN-YunyangNeural -- switch here or via env, cache re-keys itself.
VOICE_MALE = os.environ.get("PANDA_VOICE_MALE", "zh-CN-YunxiNeural")
SPEAKER_VOICE = {
    "Anna": VOICE_FEMALE, "A": VOICE_FEMALE, "learner": VOICE_FEMALE,
    "李明": VOICE_MALE, "B": VOICE_MALE, "npc": VOICE_MALE,
}
PROVIDER = "azure-ai-speech"
FORMAT = "mp3 mono 40kbps 24kHz loudnorm-16LUFS"
AZURE_OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3"  # pre-ffmpeg source
RATE_SENTENCE = "0%"     # SSML prosody rate for sentences
RATE_WORD = "-10%"       # single words slightly slower/clearer


def load_manifest() -> dict:
    return json.loads(MANIFEST.read_text(encoding="utf-8"))


def speaker_map() -> dict[str, str]:
    """audioId -> speaker name, from authored lesson JSON."""
    out: dict[str, str] = {}
    files = sorted(LESSONS.glob("*.json"))
    if MOCK_EXAMS.exists():
        files.append(MOCK_EXAMS)
    for f in files:
        def walk(o):
            if isinstance(o, dict):
                if o.get("audioId") and o.get("speaker"):
                    out[o["audioId"]] = o["speaker"]
                for v in o.values():
                    walk(v)
            elif isinstance(o, list):
                for v in o:
                    walk(v)
        walk(json.loads(f.read_text(encoding="utf-8")))
    return out


def is_word(audio_id: str) -> bool:
    return audio_id.startswith("aud-w-")


def plan_entries(manifest: dict) -> list[dict]:
    """Resolve voice/rate/hash for every manifest entry (pure, testable)."""
    speakers = speaker_map()
    planned = []
    for audio_id, e in sorted(manifest["entries"].items()):
        speaker = e.get("speaker") or speakers.get(audio_id)
        voice = e.get("voice") or (SPEAKER_VOICE.get(speaker, VOICE_FEMALE) if speaker else VOICE_FEMALE)
        rate = e.get("rate") or (RATE_WORD if is_word(audio_id) else RATE_SENTENCE)
        # Optional per-entry SSML override (e.g. force 一 -> yao in phone
        # numbers) lives in the manifest as ssmlText; hash covers it.
        ssml_text = e.get("ssmlText") or e["text"]
        digest = hashlib.sha256(
            "|".join([PROVIDER, voice, rate, FORMAT, ssml_text]).encode("utf-8")
        ).hexdigest()[:20]
        planned.append({
            "audioId": audio_id, "text": e["text"], "ssmlText": ssml_text,
            "spokenPinyin": e.get("spokenPinyin"), "speaker": speaker,
            "voice": voice, "rate": rate, "hash": digest,
            "cacheFile": CACHE_DIR / f"{digest}.mp3",
            "outFile": OUT_DIR / f"{audio_id}.mp3",
            "prevHash": e.get("hash"), "prevStatus": e.get("status"),
        })
    return planned


def est_seconds(text: str) -> float:
    """Rough Mandarin TTS duration: ~3.6 CJK chars/s + padding."""
    cjk = len(re.findall(r"[一-鿿]", text))
    latin = len(re.findall(r"[A-Za-z]+", text))
    return max(0.7, 0.35 + cjk / 3.6 + latin * 0.35)


def est_bytes(seconds: float) -> int:
    return int(seconds * 40000 / 8) + 600  # 40 kbps + header slack


def summarize(planned: list[dict]) -> dict:
    # Lesson group label reflects the lessons actually present (M2: 1-30);
    # totals are the actual planned entries, no extrapolation.
    lesson_nums = sorted({int(m.group(1)) for p in planned
                          if (m := re.match(r"aud-hsk1-(\d+)-", p["audioId"]))})
    lesson_key = (f"hsk1 lessons {lesson_nums[0]}-{lesson_nums[-1]}"
                  if lesson_nums else "hsk1 lessons")
    groups: dict[str, list[dict]] = {}
    for p in planned:
        key = ("dictionary words" if is_word(p["audioId"])
               else "stage0" if "-stage0-" in p["audioId"]
               else "mock exams" if p["audioId"].startswith("aud-mock-")
               else lesson_key)
        groups.setdefault(key, []).append(p)
    out = {}
    for key, items in groups.items():
        secs = sum(est_seconds(p["text"]) for p in items)
        out[key] = {"clips": len(items),
                    "chars": sum(len(p["text"]) for p in items),
                    "estSeconds": round(secs, 1),
                    "estMB": round(sum(est_bytes(est_seconds(p["text"])) for p in items) / 1e6, 2)}
    total_secs = sum(s["estSeconds"] for s in out.values())
    out["TOTAL (actual planned entries)"] = {
        "clips": sum(s["clips"] for s in out.values()),
        "chars": sum(s["chars"] for s in out.values()),
        "estSeconds": round(total_secs),
        "estMinutes": round(total_secs / 60, 1),
        "estMB": round(sum(s["estMB"] for s in out.values()), 1)}
    return out


def enrich_manifest(manifest: dict, planned: list[dict]) -> dict:
    by_id = {p["audioId"]: p for p in planned}
    for audio_id, e in manifest["entries"].items():
        p = by_id[audio_id]
        e.update({"provider": PROVIDER, "voice": p["voice"],
                  "speaker": p["speaker"], "rate": p["rate"],
                  "format": FORMAT, "hash": p["hash"]})
        if e.get("status") != "generated" or p["prevHash"] != p["hash"]:
            e["status"] = "planned"
            e["file"] = None
    manifest["spec"] = (
        "Azure AI Speech paid tier (S0) prebuilt neural voices; output use "
        "incl. commercial/bundled distribution per Microsoft Product Terms "
        "(paid tier only, F0 excluded; disclose synthetic voice in credits). "
        "Dual voices: A/female zh-CN-XiaoxiaoNeural, B/male "
        "zh-CN-YunxiNeural (configurable in tools/gen-audio.py); dictionary "
        "words female at -10%. One MP3 per audioId, mono 40kbps 24kHz, "
        "-16 LUFS. Hash = sha256(provider|voice|rate|format|text); raw "
        "cache in content/audio/.cache/. Generate: python3 "
        "tools/gen-audio.py --dry-run first.")
    return manifest


def write_manifest(manifest: dict) -> None:
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n",
                        encoding="utf-8")


def build_ssml(p: dict) -> str:
    body = p["ssmlText"]
    if "<" not in body:  # plain text -> escape; ssmlText may carry phoneme tags
        body = sax.escape(body)
    return (f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" '
            f'xml:lang="zh-CN"><voice name="{p["voice"]}">'
            f'<prosody rate="{p["rate"]}">{body}</prosody></voice></speak>')


TTS_HELPER = (Path.home() / "workspace/custom-connectors"
              / "custom.azure-speech/bin/tts.py")


def azure_synthesize(p: dict) -> bytes:
    """Synthesize via the custom-connector helper (surrogate-injected key).

    SSML goes over stdin; audio comes back via a temp file so binary data
    never mixes with helper log output. Raises RuntimeError with the
    helper's stderr (HTTP status etc., never the key) on failure.
    """
    tmp = p["cacheFile"].with_suffix(".part.mp3")
    tmp.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(
        [sys.executable, str(TTS_HELPER), "--out", str(tmp),
         "--output-format", AZURE_OUTPUT_FORMAT],
        input=build_ssml(p).encode("utf-8"),
        capture_output=True, timeout=120)
    if r.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(
            f"tts helper exit {r.returncode}: "
            f"{r.stderr.decode('utf-8', 'replace').strip()[:300]}")
    data = tmp.read_bytes()
    tmp.unlink(missing_ok=True)
    if not data:
        raise RuntimeError("tts helper returned empty audio")
    return data


def post_process(raw: Path, out: Path) -> None:
    """ffmpeg loudnorm (-16 LUFS) + mono 24kHz ~40kbps MP3. Two-pass."""
    measure = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(raw), "-af",
         "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
        capture_output=True, text=True)
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", measure.stderr, re.S)
    af = "loudnorm=I=-16:TP=-1.5:LRA=11"
    if m:
        s = json.loads(m.group(0))
        af = (f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={s['input_i']}"
              f":measured_TP={s['input_tp']}:measured_LRA={s['input_lra']}"
              f":measured_thresh={s['input_thresh']}:offset={s['target_offset']}:linear=true")
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(raw), "-af", af, "-ac", "1", "-ar", "24000",
                    "-codec:a", "libmp3lame", "-b:a", "40k", str(out)],
                   check=True)


def probe_seconds(path: Path) -> float | None:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "format=duration", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True)
    try:
        return round(float(r.stdout.strip()), 2)
    except ValueError:
        return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true",
                    help="list what would generate; no key/API/cost, no writes")
    ap.add_argument("--write-manifest", action="store_true",
                    help="only enrich manifest voice/speaker/hash fields")
    ap.add_argument("--only", action="append", default=[],
                    help="limit to audioId (repeatable)")
    ap.add_argument("--force", action="store_true",
                    help="ignore cache/output and regenerate selected")
    ap.add_argument("--jobs", type=int, default=8,
                    help="parallel synthesis/post-process workers")
    args = ap.parse_args()

    manifest = load_manifest()
    planned = plan_entries(manifest)
    if args.only:
        planned = [p for p in planned if p["audioId"] in set(args.only)]
        if not planned:
            print("no matching audioId"); return 2

    cache_hits = [p for p in planned if p["cacheFile"].exists() and not args.force]
    unique_hashes = {p["hash"] for p in planned}
    cached_hashes = {p["hash"] for p in cache_hits}
    # Imported clips (bonus/drill/male, tools/import-hsk1-bonus.py) have
    # no raw cache file but ship as generated outputs with a matching
    # hash: count them done so a rerun never re-bills Azure for them.
    done_hashes = {p["hash"] for p in planned
                   if p["prevStatus"] == "generated"
                   and p["prevHash"] == p["hash"] and p["outFile"].exists()}
    todo_hashes = unique_hashes - cached_hashes - (done_hashes if not args.force else set())
    todo = [p for p in planned if p["hash"] in todo_hashes]
    # Azure bills submitted characters; dedupe identical text+voice.
    billable_chars = sum(len(p["text"]) for p in
                         {p["hash"]: p for p in todo}.values())

    print(f"entries: {len(planned)}  unique(text+voice): {len(unique_hashes)}  "
          f"cache hits: {len(cache_hits)} entries / {len(cached_hashes)} unique")
    print(f"to synthesize: {len(todo_hashes)} unique clips, "
          f"~{billable_chars} billable characters")
    voices: dict[str, int] = {}
    for p in planned:
        voices[p["voice"]] = voices.get(p["voice"], 0) + 1
    print("voices:", ", ".join(f"{v} x{n}" for v, n in sorted(voices.items())))
    for key, s in summarize(plan_entries(manifest)).items():
        print(f"  {key}: {s}")

    if args.dry_run:
        for p in todo[:15]:
            print(f"  would generate {p['audioId']} [{p['voice']} {p['rate']}] {p['text']}")
        if len(todo) > 15:
            print(f"  ... and {len(todo) - 15} more entries")
        print("dry-run: no API called, nothing written.")
        return 0
    if args.write_manifest:
        write_manifest(enrich_manifest(manifest, plan_entries(manifest)))
        print(f"manifest enriched: {MANIFEST}")
        return 0

    if not TTS_HELPER.exists():
        print(f"ERROR: TTS helper not found at {TTS_HELPER} "
              "(custom.azure-speech connector, paid S0, region uksouth).",
              file=sys.stderr)
        return 2

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    failures = []
    # Resumable + deduped: synthesize each missing unique hash once,
    # in parallel; cache + existing outputs are skipped on rerun.
    from concurrent.futures import ThreadPoolExecutor, as_completed
    synth_todo = {p["hash"]: p for p in planned
                  if p["hash"] in todo_hashes}

    def do_synth(p):
        p["cacheFile"].write_bytes(azure_synthesize(p))
        return p["audioId"]

    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futs = {pool.submit(do_synth, p): p for p in synth_todo.values()}
        for fut in as_completed(futs):
            p = futs[fut]
            try:
                print(f"synthesized {fut.result()}", flush=True)
            except Exception as exc:  # keep going; rerun resumes
                failures.append((p["audioId"], str(exc)[:200]))
                print(f"FAILED {p['audioId']}: {str(exc)[:200]}",
                      file=sys.stderr, flush=True)

    def do_post(p):
        if args.force or not p["outFile"].exists() or p["prevHash"] != p["hash"]:
            post_process(p["cacheFile"], p["outFile"])
        return p["audioId"]

    post_todo = [p for p in planned if p["cacheFile"].exists()]
    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futs = {pool.submit(do_post, p): p for p in post_todo}
        for fut in as_completed(futs):
            p = futs[fut]
            try:
                fut.result()
                e = manifest["entries"][p["audioId"]]
                e.update({"status": "generated",
                          "file": f"audio/{p['audioId']}.mp3",
                          "durationSec": probe_seconds(p["outFile"]),
                          "sizeBytes": p["outFile"].stat().st_size})
            except Exception as exc:
                failures.append((p["audioId"], str(exc)[:200]))
                print(f"FAILED {p['audioId']}: {str(exc)[:200]}",
                      file=sys.stderr, flush=True)

    full_plan = plan_entries(manifest)
    enrich_manifest(manifest, full_plan)
    # enrich resets non-generated; restore generated marks from disk truth
    # (full plan, so a partial --only run never un-marks other entries)
    for audio_id, e in manifest["entries"].items():
        f = OUT_DIR / f"{audio_id}.mp3"
        if f.exists() and e.get("hash") == by_hash(full_plan, audio_id):
            e["status"] = "generated"; e["file"] = f"audio/{audio_id}.mp3"
            e["sizeBytes"] = f.stat().st_size
            e["durationSec"] = probe_seconds(f)
    import datetime
    manifest["generation"] = {
        "generatedAt": datetime.datetime.now(datetime.timezone.utc)
        .strftime("%Y-%m-%dT%H:%M:%SZ"),
        "provider": "Microsoft Azure AI Speech (prebuilt neural voices)",
        "tier": "Standard S0 (paid)",
        "region": "uksouth",
        "voices": {"female/A/dictionary": VOICE_FEMALE,
                   "male/B/npc": VOICE_MALE},
        "licenceBasis": (
            "Microsoft Product Terms (Azure services, version fetched "
            "2026-12-22): paid-tier TTS customers may use prebuilt neural "
            "voice audio output including for commercial purposes; F0 "
            "excluded. Synthetic-voice disclosure in app credits. "
            "https://www.microsoft.com/licensing/terms/product/"
            "MicrosoftAzureServices/all"),
        "spotCheck": ("ni hao sandhi / phone-number yao / dual voices: "
                      "synthesis OK, pending user listening check on device"),
    }
    write_manifest(manifest)
    runtime = {aid: {"file": e["file"], "durationSec": e.get("durationSec")}
               for aid, e in manifest["entries"].items() if e.get("status") == "generated"}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "manifest.json").write_text(
        json.dumps({"schemaVersion": 1, "entries": runtime}, indent=1) + "\n",
        encoding="utf-8")
    print(f"done: {len(runtime)} generated files in {OUT_DIR}, "
          f"{len(failures)} failures (rerun to resume)")
    return 1 if failures else 0


def by_hash(planned: list[dict], audio_id: str) -> str | None:
    for p in planned:
        if p["audioId"] == audio_id:
            return p["hash"]
    return None


if __name__ == "__main__":
    raise SystemExit(main())
