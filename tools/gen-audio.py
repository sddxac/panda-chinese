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
- Per-output completion: a hash group is not "done" just because one
  sibling output exists. Missing/stale outputs are filled by copying a
  trusted same-hash sibling output byte-for-byte (no API call); only a
  hash with no cache and no trusted sibling output is synthesized.
- Protected entries: manifest entries marked doNotRegenerate (the
  concatenated multi-voice bonus-dialogue "full" reads, whose text is
  the joined transcript) are never synthesized or overwritten -- not
  even with --force or --only. Rebuild those via
  tools/import-hsk1-bonus.py from the backlog assets; to truly
  regenerate one, remove the marker from the manifest by hand first.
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
        provider = e.get("provider") or PROVIDER
        digest = hashlib.sha256(
            "|".join([provider, voice, rate, FORMAT, ssml_text]).encode("utf-8")
        ).hexdigest()[:20]
        planned.append({
            "audioId": audio_id, "text": e["text"], "ssmlText": ssml_text,
            "spokenPinyin": e.get("spokenPinyin"), "speaker": speaker,
            "voice": voice, "rate": rate, "hash": digest,
            "provider": provider,
            "cacheFile": CACHE_DIR / f"{digest}.mp3",
            "outFile": OUT_DIR / f"{audio_id}.mp3",
            "prevHash": e.get("hash"), "prevStatus": e.get("status"),
            # Concatenated multi-voice reads (bonus "full" clips) must
            # never be re-synthesized as one voice; see plan_work.
            "doNotRegenerate": bool(e.get("doNotRegenerate")
                                    or e.get("concatenated")),
        })
    return planned


def _trusted_output(p: dict, exists) -> bool:
    """Existing output that provably matches the planned hash: it was
    marked generated for exactly this text/voice/rate. Such a file can
    fill same-hash siblings byte-for-byte with no API call."""
    return (p["prevStatus"] == "generated" and p["prevHash"] == p["hash"]
            and exists(p["outFile"]))


def plan_work(planned: list[dict], force: bool = False,
              exists=lambda path: Path(path).exists()) -> dict:
    """Decide, per output file, what a run must do (pure, testable).

    Returns:
      synth:       representative entries to synthesize (one per hash;
                   Azure bills these characters, deduped by hash)
      copy:        (source entry, dest entry) pairs filling a missing
                   or stale output from a trusted same-hash sibling
      post:        entries to post-process from the raw cache
      protected:   doNotRegenerate entries present with their file
                   (skipped even under force/only)
      protected_missing: doNotRegenerate entries whose file is missing
                   and cannot be copy-filled -- never synthesized;
                   restore via the importer instead
      billable_chars: characters the synth set would bill

    Rules: --force re-synthesizes and re-posts every non-protected
    hash. Otherwise a hash is synthesized only when it has neither a
    raw cache file nor a trusted sibling output; with a cache file,
    missing/stale outputs post from cache; with only a trusted
    sibling, missing/stale outputs copy from it. A protected entry is
    never synthesized or post-processed over, but a missing protected
    output may still be copy-filled from a trusted same-hash sibling.
    """
    by_hash: dict[str, list[dict]] = {}
    for p in planned:
        by_hash.setdefault(p["hash"], []).append(p)

    synth: dict[str, dict] = {}
    copy_jobs: list[tuple[dict, dict]] = []
    post: list[dict] = []
    protected: list[dict] = []
    protected_missing: list[dict] = []

    for digest, group in by_hash.items():
        normal = [p for p in group if not p.get("doNotRegenerate")]
        guarded = [p for p in group if p.get("doNotRegenerate")]
        cache_exists = exists(group[0]["cacheFile"])
        trusted = next((p for p in group if _trusted_output(p, exists)),
                       None)

        def stale(p: dict) -> bool:
            return not _trusted_output(p, exists)

        if force:
            if normal:
                synth[digest] = normal[0]
                post.extend(normal)
        elif cache_exists:
            # Post only outputs that are missing or no longer match
            # the planned hash; trusted outputs stay untouched.
            post.extend(p for p in normal if stale(p))
        elif trusted is not None:
            # No cache, but a sibling output is already the exact
            # audio for this hash: fill the rest by copying it.
            copy_jobs.extend((trusted, p) for p in normal if stale(p))
        elif normal:
            synth[digest] = normal[0]
            post.extend(normal)

        for p in guarded:
            if exists(p["outFile"]):
                # Present (even if hash/status drifted): the file is
                # the concatenated read and stays authoritative; never
                # overwrite it, not even from a same-hash sibling.
                protected.append(p)
            elif trusted is not None and trusted is not p:
                copy_jobs.append((trusted, p))
            else:
                protected_missing.append(p)

    return {
        "synth": list(synth.values()),
        "copy": copy_jobs,
        "post": post,
        "protected": protected,
        "protected_missing": protected_missing,
        "billable_chars": sum(len(p["text"]) for p in synth.values()),
    }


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
               else "bonus dialogues" if p["audioId"].startswith("aud-bonus-")
               else "tone drill" if p["audioId"].startswith("aud-drill-")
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
        e.update({"provider": p.get("provider") or PROVIDER,
                  "voice": p["voice"],
                  "speaker": p["speaker"], "rate": p["rate"],
                  "format": FORMAT, "hash": p["hash"]})
        if p.get("doNotRegenerate"):
            # Concatenated read: the shipped file is authoritative even
            # if the descriptive text/hash drifted; never un-mark it.
            if e.get("status") == "generated":
                e["file"] = e.get("file") or f"audio/{audio_id}.mp3"
        elif e.get("status") != "generated" or p["prevHash"] != p["hash"]:
            e["status"] = "planned"
            e["file"] = None
    manifest["spec"] = (
        "Azure AI Speech paid tier (S0) prebuilt neural voices; output use "
        "incl. commercial/bundled distribution per Microsoft Product Terms "
        "(paid tier only, F0 excluded; disclose synthetic voice in credits). "
        "Dual voices: A/female zh-CN-XiaoxiaoNeural, B/male "
        "zh-CN-YunxiNeural (configurable in tools/gen-audio.py); dictionary "
        "words female at -10%. Single-character drill/tone-3 clips are "
        "Muse synthetic voices marked doNotRegenerate (provider "
        "muse-tts), never re-synthesized here. One MP3 per audioId, "
        "mono 40kbps 24kHz, "
        "-16 LUFS. Hash = sha256(provider|voice|rate|format|text); raw "
        "cache in content/audio/.cache/. Generate: python3 "
        "tools/gen-audio.py --dry-run first.")
    return manifest


def finalize_manifest(manifest: dict, full_plan: list[dict],
                      succeeded: set[str], attempted: set[str],
                      exists=lambda path: Path(path).exists(),
                      probe=None) -> dict:
    """Mark generated ONLY from proof (review5 #6).

    enrich_manifest writes the NEW hash into every entry, so "file
    exists + hash matches" afterwards proves nothing: a failed
    re-synthesis left the OLD mp3 in place and the old backfill loop
    re-marked it generated for the new text, and every later run
    skipped it forever. An entry is generated here only when:
      - it is protected (doNotRegenerate) and its file exists, or
      - this run actually synthesized/copied/post-processed it
        (audioId in `succeeded`) and the file exists, or
      - it was already trusted for the same hash before this run
        (prevStatus generated + prevHash == hash), was not attempted
        this run, and its file exists.
    Attempted-but-failed entries stay "planned" so a rerun retries.
    """
    if probe is None:
        probe = probe_seconds
    enrich_manifest(manifest, full_plan)
    planned_by_id = {p["audioId"]: p for p in full_plan}
    for audio_id, e in manifest["entries"].items():
        plan = planned_by_id[audio_id]
        f = OUT_DIR / f"{audio_id}.mp3"
        trusted_before = (plan["prevStatus"] == "generated"
                          and plan["prevHash"] == plan["hash"])
        proven = exists(f) and (
            plan.get("doNotRegenerate")
            or audio_id in succeeded
            or (trusted_before and audio_id not in attempted))
        if proven:
            e["status"] = "generated"
            e["file"] = f"audio/{audio_id}.mp3"
            e["sizeBytes"] = f.stat().st_size if isinstance(f, Path) and f.exists() else e.get("sizeBytes")
            e["durationSec"] = probe(f)
        elif not plan.get("doNotRegenerate"):
            e["status"] = "planned"
            e["file"] = None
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
    # Per-output work plan (see plan_work): imported clips with no raw
    # cache count done only for outputs that actually exist and match;
    # missing same-hash siblings copy-fill instead of re-billing, and
    # doNotRegenerate (concatenated full reads) never synthesize.
    work = plan_work(planned, force=args.force)
    todo = work["synth"]

    print(f"entries: {len(planned)}  unique(text+voice): {len(unique_hashes)}  "
          f"cache hits: {len(cache_hits)} entries / {len(cached_hashes)} unique")
    print(f"to synthesize: {len(todo)} unique clips, "
          f"~{work['billable_chars']} billable characters")
    print(f"to copy-fill from same-hash sibling: {len(work['copy'])} outputs; "
          f"to post-process from cache: {len(work['post'])} outputs")
    if work["protected"]:
        print(f"protected (doNotRegenerate, skipped even with --force/--only): "
              f"{len(work['protected'])} entries")
    for p in work["protected_missing"]:
        print(f"WARNING: protected entry {p['audioId']} is missing its file "
              f"and will NOT be synthesized; restore it via "
              f"tools/import-hsk1-bonus.py", file=sys.stderr)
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
            print(f"  ... and {len(todo) - 15} more unique clips")
        for src, dst in work["copy"][:15]:
            print(f"  would copy-fill {dst['audioId']} from {src['audioId']} (no API call)")
        if len(work["copy"]) > 15:
            print(f"  ... and {len(work['copy']) - 15} more copy-fills")
        for p in work["protected"][:15]:
            print(f"  skip protected {p['audioId']} (doNotRegenerate)")
        if len(work["protected"]) > 15:
            print(f"  ... and {len(work['protected']) - 15} more protected entries")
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
    succeeded: set[str] = set()
    attempted: set[str] = set()
    # Resumable + deduped: synthesize each missing unique hash once,
    # in parallel; cache + existing outputs are skipped on rerun.
    from concurrent.futures import ThreadPoolExecutor, as_completed
    synth_todo = {p["hash"]: p for p in work["synth"]}
    failed_hashes: set[str] = set()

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
                failed_hashes.add(p["hash"])
                failures.append((p["audioId"], str(exc)[:200]))
                print(f"FAILED {p['audioId']}: {str(exc)[:200]}",
                      file=sys.stderr, flush=True)

    # Copy-fill missing/stale outputs from a trusted same-hash sibling
    # (byte-identical audio, no API call). Sources are never outputs
    # being overwritten in this run: copy groups have no cache file,
    # so they are disjoint from the post-process set below.
    import shutil
    for src, dst in work["copy"]:
        attempted.add(dst["audioId"])
        try:
            dst["outFile"].parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src["outFile"], dst["outFile"])
            e = manifest["entries"][dst["audioId"]]
            e.update({"status": "generated",
                      "file": f"audio/{dst['audioId']}.mp3",
                      "durationSec": probe_seconds(dst["outFile"]),
                      "sizeBytes": dst["outFile"].stat().st_size})
            succeeded.add(dst["audioId"])
            print(f"copy-filled {dst['audioId']} from {src['audioId']}",
                  flush=True)
        except Exception as exc:
            failures.append((dst["audioId"], str(exc)[:200]))
            print(f"FAILED {dst['audioId']}: {str(exc)[:200]}",
                  file=sys.stderr, flush=True)

    def do_post(p):
        post_process(p["cacheFile"], p["outFile"])
        return p["audioId"]

    # Only outputs the plan selected, whose cache is present and whose
    # synthesis (if any) succeeded -- a failed --force re-synthesis must
    # not silently re-post the stale cache as if it were fresh.
    attempted.update(p["audioId"] for p in work["post"])
    post_todo = [p for p in work["post"]
                 if p["cacheFile"].exists() and p["hash"] not in failed_hashes]
    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futs = {pool.submit(do_post, p): p for p in post_todo}
        for fut in as_completed(futs):
            p = futs[fut]
            try:
                fut.result()
                succeeded.add(p["audioId"])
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
    # Mark generated only from proof (review5 #6): enrich writes the
    # new hash everywhere, so file-exists+hash-match after a failed
    # synthesis would bless the stale mp3 and skip it forever.
    finalize_manifest(manifest, full_plan, succeeded, attempted)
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
