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


if __name__ == "__main__":
    unittest.main()
