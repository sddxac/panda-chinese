"""Unit tests for import-hsk1-bonus.py helpers (no backlog needed).
Run: python3 -m unittest tools/test_import_bonus.py  (from project root)
Importing the module must not run the import (main guard)."""
import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "import_bonus", Path(__file__).parent / "import-hsk1-bonus.py")
ib = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ib)

spec_ga = importlib.util.spec_from_file_location(
    "gen_audio", Path(__file__).parent / "gen-audio.py")
ga = importlib.util.module_from_spec(spec_ga)
spec_ga.loader.exec_module(ga)


class CopyIfChangedTest(unittest.TestCase):
    def test_same_size_different_bytes_is_copied(self):
        with tempfile.TemporaryDirectory() as td:
            src, dest = Path(td) / "src.mp3", Path(td) / "dest.mp3"
            src.write_bytes(b"NEW!")   # re-recorded clip…
            dest.write_bytes(b"old!")  # …same byte length as before
            self.assertTrue(ib.copy_if_changed(src, dest))
            self.assertEqual(dest.read_bytes(), b"NEW!")

    def test_identical_bytes_not_copied_and_missing_dest_copied(self):
        with tempfile.TemporaryDirectory() as td:
            src, dest = Path(td) / "src.mp3", Path(td) / "sub" / "dest.mp3"
            src.write_bytes(b"same")
            self.assertTrue(ib.copy_if_changed(src, dest))
            mtime = dest.stat().st_mtime_ns
            self.assertFalse(ib.copy_if_changed(src, dest))
            self.assertEqual(dest.stat().st_mtime_ns, mtime)


class ResolveTest(unittest.TestCase):
    def test_rate_precedence_file_item_generation_default(self):
        gen = {"rate": "-20%"}
        self.assertEqual(ib.resolve_rate("-10%", {"rate": "-30%"},
                                         {"rate": "-25%"}, gen), "-30%")
        self.assertEqual(ib.resolve_rate("-10%", {}, {"rate": "-25%"}, gen),
                         "-25%")
        self.assertEqual(ib.resolve_rate("-10%", {}, None, gen), "-20%")
        # Old backlog shape (no rate anywhere) keeps historical default.
        self.assertEqual(ib.resolve_rate("-10%", {"file": "x.mp3"}, {}, {}),
                         "-10%")
        self.assertEqual(ib.resolve_rate("0%", None, None, None), "0%")

    def test_ssml_text_precedence_and_absence(self):
        self.assertEqual(
            ib.resolve_ssml_text({"ssmlText": "<phoneme/>"},
                                 {"ssmlText": "item"}), "<phoneme/>")
        self.assertEqual(ib.resolve_ssml_text({}, {"ssmlText": "item"}),
                         "item")
        self.assertIsNone(ib.resolve_ssml_text({}, None, {"rate": "-20%"}))


class ShipTest(unittest.TestCase):
    def make_importer(self, td):
        return ib.Importer({"entries": {}}, {"entries": {}},
                           public_audio=Path(td) / "audio")

    def test_ship_same_size_rerecord_replaces_and_records_rate_ssml(self):
        with tempfile.TemporaryDirectory() as td:
            src = Path(td) / "qie4-female.mp3"
            imp = self.make_importer(td)
            src.write_bytes(b"old!")
            imp.ship("aud-drill-qie4-female", src, "切", None, "female",
                     "-10%")
            # Re-recorded slower + phoneme-forced, same byte length.
            src.write_bytes(b"NEW!")
            ssml = '<phoneme alphabet="sapi" ph="qie 4">切</phoneme>'
            entry = imp.ship("aud-drill-qie4-female", src, "切", None,
                             "female", "-25%", ssml_text=ssml)
            dest = Path(td) / "audio" / "aud-drill-qie4-female.mp3"
            self.assertEqual(dest.read_bytes(), b"NEW!")
            self.assertEqual(entry["rate"], "-25%")
            self.assertEqual(entry["ssmlText"], ssml)
            # Hash must match what gen-audio.py will plan for this entry,
            # or the next gen-audio run would think the clip is stale.
            planned = ga.plan_entries({"entries": {
                "aud-drill-qie4-female": dict(entry)}})[0]
            self.assertEqual(entry["hash"], planned["hash"])
            self.assertEqual(planned["rate"], "-25%")
            self.assertEqual(imp.added, 1)  # re-ship is not a new entry
            self.assertIn("aud-drill-qie4-female",
                          imp.public_manifest["entries"])

    def test_ship_full_read_marker_survives_into_gen_audio_plan(self):
        with tempfile.TemporaryDirectory() as td:
            src = Path(td) / "d01-full.mp3"
            src.write_bytes(b"concat")
            imp = self.make_importer(td)
            entry = imp.ship(
                "aud-bonus-d01-full", src, "你好。谢谢。", None, "female",
                "0%", extra={"concatenated": True,
                             "doNotRegenerate": True, "note": ib.FULL_NOTE})
            self.assertTrue(entry["concatenated"])
            self.assertTrue(entry["doNotRegenerate"])
            planned = ga.plan_entries({"entries": {
                "aud-bonus-d01-full": dict(entry)}})[0]
            self.assertTrue(planned["doNotRegenerate"])


    def test_ship_muse_single_char_is_protected_in_gen_audio_plan(self):
        with tempfile.TemporaryDirectory() as td:
            src = Path(td) / "ma3-female.mp3"
            src.write_bytes(b"muse")
            imp = self.make_importer(td)
            f = {"file": "ma3-female.mp3", "source": "muse-tts",
                 "voice": "avocado_v2:MAI_01_zh_cn_2dcea7d1", "speed": 75}
            mk = ib.muse_ship_kwargs(f)
            entry = imp.ship("aud-drill-ma3-female", src, "马", None,
                             "female", mk.pop("rate"),
                             voice=f["voice"], **mk)
            self.assertEqual(entry["provider"], "muse-tts")
            self.assertEqual(entry["source"], "muse-tts")
            self.assertTrue(entry["doNotRegenerate"])
            planned = ga.plan_entries({"entries": {
                "aud-drill-ma3-female": dict(entry)}})[0]
            self.assertEqual(entry["hash"], planned["hash"])
            self.assertTrue(planned["doNotRegenerate"])
            work = ga.plan_work([planned], force=True,
                                exists=lambda path: True)
            self.assertEqual(work["synth"], [])
            self.assertEqual(len(work["protected"]), 1)
            # Enrich must not rewrite the Muse provenance back to Azure.
            manifest = {"entries": {"aud-drill-ma3-female": dict(entry)}}
            ga.enrich_manifest(manifest, ga.plan_entries(manifest))
            self.assertEqual(
                manifest["entries"]["aud-drill-ma3-female"]["provider"],
                "muse-tts")


if __name__ == "__main__":
    unittest.main()
