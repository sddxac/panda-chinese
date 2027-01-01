"""Unit tests for gen-audio.py planning logic (no network, no key).
Run: python3 -m unittest tools/test_gen_audio.py  (from project root)
"""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "gen_audio", Path(__file__).parent / "gen-audio.py")
ga = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ga)


def fake_manifest():
    return {"entries": {
        "aud-w-nihao": {"text": "你好", "spokenPinyin": "ní hǎo"},
        "aud-hsk1-01-dlg-01": {"text": "你好！我叫Anna。", "speaker": "Anna"},
        "aud-hsk1-01-dlg-02": {"text": "你好，我叫李明。", "speaker": "李明"},
        "aud-hsk1-01-ls-01": {"text": "你好", "speaker": "Anna"},
    }}


class PlanTest(unittest.TestCase):
    def test_dual_voices_and_word_default(self):
        planned = {p["audioId"]: p for p in ga.plan_entries(fake_manifest())}
        self.assertEqual(planned["aud-w-nihao"]["voice"], ga.VOICE_FEMALE)
        self.assertEqual(planned["aud-w-nihao"]["rate"], "-10%")
        self.assertEqual(planned["aud-hsk1-01-dlg-01"]["voice"], ga.VOICE_FEMALE)
        self.assertEqual(planned["aud-hsk1-01-dlg-02"]["voice"], ga.VOICE_MALE)

    def test_hash_cache_key(self):
        a = ga.plan_entries(fake_manifest())
        b = ga.plan_entries(fake_manifest())
        self.assertEqual([p["hash"] for p in a], [p["hash"] for p in b])
        # Same text+voice+rate dedupes to one API call; word rate differs.
        by_id = {p["audioId"]: p for p in a}
        self.assertNotEqual(by_id["aud-w-nihao"]["hash"],
                            by_id["aud-hsk1-01-ls-01"]["hash"])  # -10% vs 0%
        changed = fake_manifest()
        changed["entries"]["aud-w-nihao"]["text"] = "您好"
        c = {p["audioId"]: p for p in ga.plan_entries(changed)}
        self.assertNotEqual(c["aud-w-nihao"]["hash"], by_id["aud-w-nihao"]["hash"])
        self.assertEqual(c["aud-hsk1-01-dlg-02"]["hash"],
                         by_id["aud-hsk1-01-dlg-02"]["hash"])  # untouched stays cached

    def test_ssml_escapes_and_voice(self):
        p = {x["audioId"]: x for x in ga.plan_entries(fake_manifest())}["aud-hsk1-01-dlg-02"]
        ssml = ga.build_ssml(p)
        self.assertIn(ga.VOICE_MALE, ssml)
        self.assertIn("李明", ssml)

    def test_estimates_positive(self):
        self.assertGreater(ga.est_seconds("你好"), 0.5)
        self.assertGreater(ga.est_bytes(2.0), 9000)



def planned_entry(audio_id, digest="h1", text="你好", cache=False,
                  out=False, prev_hash="h1", prev_status="generated",
                  protected=False):
    """One planned entry + the set of paths that 'exist' for it."""
    p = {"audioId": audio_id, "text": text, "hash": digest,
         "cacheFile": f"/cache/{digest}.mp3",
         "outFile": f"/out/{audio_id}.mp3",
         "prevHash": prev_hash, "prevStatus": prev_status,
         "doNotRegenerate": protected}
    existing = set()
    if cache:
        existing.add(p["cacheFile"])
    if out:
        existing.add(p["outFile"])
    return p, existing


def work_for(entries, force=False):
    planned, existing = [], set()
    for p, ex in entries:
        planned.append(p)
        existing |= ex
    return ga.plan_work(planned, force=force,
                        exists=lambda path: path in existing)


class PlanWorkTest(unittest.TestCase):
    """Per-output completion: missing siblings copy-fill, protected
    concatenated reads never synthesize (review findings 3 + 6)."""

    def test_missing_sibling_copy_fills_without_synthesis(self):
        # The 26 drill-reused male words: one output exists, its
        # same-hash sibling is missing, no raw cache (imported clips).
        work = work_for([
            planned_entry("aud-drill-x-male", out=True),
            planned_entry("aud-w-x-male", out=False),
        ])
        self.assertEqual(work["synth"], [])
        self.assertEqual(work["billable_chars"], 0)
        self.assertEqual([(s["audioId"], d["audioId"]) for s, d in work["copy"]],
                         [("aud-drill-x-male", "aud-w-x-male")])
        self.assertEqual(work["post"], [])

    def test_stale_sibling_is_copy_overwritten(self):
        work = work_for([
            planned_entry("a", out=True),
            planned_entry("b", out=True, prev_hash="old-hash"),
        ])
        self.assertEqual(work["synth"], [])
        self.assertEqual([d["audioId"] for _, d in work["copy"]], ["b"])

    def test_no_cache_no_trusted_sibling_synthesizes_once_per_hash(self):
        work = work_for([
            planned_entry("a", out=False),
            planned_entry("b", out=True, prev_hash="old-hash"),
        ])
        self.assertEqual(len(work["synth"]), 1)  # deduped by hash
        self.assertEqual(work["billable_chars"], len("你好"))  # billed once
        self.assertEqual({p["audioId"] for p in work["post"]}, {"a", "b"})
        self.assertEqual(work["copy"], [])

    def test_cache_posts_only_missing_or_stale_outputs(self):
        work = work_for([
            planned_entry("a", cache=True, out=True),
            planned_entry("b", cache=True, out=False),
        ])
        self.assertEqual(work["synth"], [])
        self.assertEqual([p["audioId"] for p in work["post"]], ["b"])

    def test_imported_trusted_output_is_done_no_rebill(self):
        work = work_for([planned_entry("aud-drill-x-female", out=True)])
        self.assertEqual(work["synth"], [])
        self.assertEqual(work["copy"], [])
        self.assertEqual(work["post"], [])

    def test_force_resynthesizes_normal_entries(self):
        work = work_for([planned_entry("a", cache=True, out=True)], force=True)
        self.assertEqual([p["audioId"] for p in work["synth"]], ["a"])
        self.assertEqual([p["audioId"] for p in work["post"]], ["a"])

    def test_protected_never_synthesizes_even_with_force(self):
        work = work_for([
            planned_entry("aud-bonus-d01-full", digest="full", out=True,
                          protected=True),
            planned_entry("aud-bonus-d01-s01", digest="line", out=True),
        ], force=True)
        self.assertEqual([p["audioId"] for p in work["synth"]],
                         ["aud-bonus-d01-s01"])
        self.assertEqual([p["audioId"] for p in work["post"]],
                         ["aud-bonus-d01-s01"])
        self.assertEqual([p["audioId"] for p in work["protected"]],
                         ["aud-bonus-d01-full"])
        self.assertEqual(work["protected_missing"], [])

    def test_protected_missing_is_reported_not_synthesized(self):
        for force in (False, True):
            work = work_for([
                planned_entry("aud-bonus-d01-full", out=False,
                              protected=True)], force=force)
            self.assertEqual(work["synth"], [])
            self.assertEqual([p["audioId"] for p in work["protected_missing"]],
                             ["aud-bonus-d01-full"])

    def test_protected_missing_copy_fills_from_trusted_sibling(self):
        work = work_for([
            planned_entry("sibling", out=True),
            planned_entry("aud-bonus-d01-full", out=False, protected=True),
        ])
        self.assertEqual(work["synth"], [])
        self.assertEqual([(s["audioId"], d["audioId"]) for s, d in work["copy"]],
                         [("sibling", "aud-bonus-d01-full")])

    def test_protected_present_file_never_overwritten(self):
        # Hash drifted and a trusted same-hash sibling exists: the
        # concatenated file still stays authoritative.
        work = work_for([
            planned_entry("sibling", out=True),
            planned_entry("aud-bonus-d01-full", out=True,
                          prev_hash="old-hash", protected=True),
        ])
        self.assertEqual(work["copy"], [])
        self.assertEqual([p["audioId"] for p in work["protected"]],
                         ["aud-bonus-d01-full"])


class ProtectedManifestTest(unittest.TestCase):
    def manifest_with_full(self):
        return {"entries": {
            "aud-bonus-d01-full": {
                "text": "你好。谢谢。", "voice": ga.VOICE_FEMALE,
                "rate": "0%", "status": "generated",
                "file": "audio/aud-bonus-d01-full.mp3",
                "hash": "stale-hash", "concatenated": True,
                "doNotRegenerate": True},
        }}

    def test_plan_entries_carries_marker(self):
        planned = ga.plan_entries(self.manifest_with_full())
        self.assertTrue(planned[0]["doNotRegenerate"])

    def test_enrich_keeps_protected_generated_despite_hash_drift(self):
        manifest = self.manifest_with_full()
        ga.enrich_manifest(manifest, ga.plan_entries(manifest))
        entry = manifest["entries"]["aud-bonus-d01-full"]
        self.assertEqual(entry["status"], "generated")
        self.assertEqual(entry["file"], "audio/aud-bonus-d01-full.mp3")
        self.assertTrue(entry["doNotRegenerate"])


class FinalizeManifestTest(unittest.TestCase):
    """review5 #6: a failed re-synthesis must not bless the stale mp3."""

    def manifest(self, text="新文本", status="generated", hash_="old-hash"):
        return {"entries": {"aud-x": {
            "text": text, "status": status,
            "file": "audio/aud-x.mp3", "hash": hash_}}}

    def test_failed_synthesis_stays_planned_and_retry_has_work(self):
        manifest = self.manifest()
        plan = ga.plan_entries(manifest)  # new text -> new hash
        self.assertNotEqual(plan[0]["hash"], "old-hash")
        # Old mp3 still on disk, synthesis attempted and failed.
        ga.finalize_manifest(manifest, plan, succeeded=set(),
                             attempted={"aud-x"},
                             exists=lambda _p: True,
                             probe=lambda _p: 1.0)
        entry = manifest["entries"]["aud-x"]
        self.assertEqual(entry["status"], "planned")
        self.assertIsNone(entry["file"])
        # Rerun planning sees real work again (not 0 tasks).
        work = ga.plan_work(ga.plan_entries(manifest),
                            exists=lambda path: str(path).endswith("aud-x.mp3"))
        self.assertEqual(len(work["synth"]), 1)  # retry re-synthesizes

    def test_successful_synthesis_marks_generated(self):
        manifest = self.manifest()
        plan = ga.plan_entries(manifest)
        ga.finalize_manifest(manifest, plan, succeeded={"aud-x"},
                             attempted={"aud-x"},
                             exists=lambda _p: True,
                             probe=lambda _p: 1.0)
        self.assertEqual(manifest["entries"]["aud-x"]["status"], "generated")

    def test_unchanged_trusted_entry_stays_generated(self):
        manifest = self.manifest()
        plan = ga.plan_entries(manifest)
        manifest["entries"]["aud-x"]["hash"] = plan[0]["hash"]
        plan = ga.plan_entries(manifest)  # prevHash == hash, generated
        ga.finalize_manifest(manifest, plan, succeeded=set(),
                             attempted=set(),
                             exists=lambda _p: True,
                             probe=lambda _p: 1.0)
        self.assertEqual(manifest["entries"]["aud-x"]["status"], "generated")

    def test_force_failure_unmarks_even_same_hash(self):
        manifest = self.manifest()
        plan = ga.plan_entries(manifest)
        manifest["entries"]["aud-x"]["hash"] = plan[0]["hash"]
        plan = ga.plan_entries(manifest)
        ga.finalize_manifest(manifest, plan, succeeded=set(),
                             attempted={"aud-x"},
                             exists=lambda _p: True,
                             probe=lambda _p: 1.0)
        self.assertEqual(manifest["entries"]["aud-x"]["status"], "planned")

    def test_protected_entry_stays_generated(self):
        manifest = {"entries": {"aud-bonus-d01-full": {
            "text": "你好。谢谢。", "status": "generated",
            "file": "audio/aud-bonus-d01-full.mp3", "hash": "stale",
            "concatenated": True, "doNotRegenerate": True}}}
        plan = ga.plan_entries(manifest)
        ga.finalize_manifest(manifest, plan, succeeded=set(),
                             attempted=set(),
                             exists=lambda _p: True,
                             probe=lambda _p: 1.0)
        self.assertEqual(
            manifest["entries"]["aud-bonus-d01-full"]["status"], "generated")


if __name__ == "__main__":
    unittest.main()
