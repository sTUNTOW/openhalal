"""Tests for scripts/fetch_ocr_assets.py.

The point of the script is the hash check, so the tests are mostly about what it
refuses: a missing file, a file of the wrong size, a file whose bytes changed.
No network is used; the "download" cases point the manifest at a file:// URL.
"""

import hashlib
import io
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import fetch_ocr_assets as fetch  # noqa: E402

PAYLOAD = b"traineddata on disk, pretending to be a model" * 40


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as handle:
        handle.write(data)


def asset_for(path, data, file_name="ocr/lang/eng.traineddata"):
    return {
        "file": file_name,
        "url": "file://" + path,
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }


class ManifestTest(unittest.TestCase):
    def test_the_real_manifest_pins_every_file_it_names(self):
        assets = fetch.load_manifest()
        self.assertGreaterEqual(len(assets), 5)
        for asset in assets:
            self.assertRegex(asset["sha256"], r"^[0-9a-f]{64}$", asset["file"])
            self.assertGreater(asset["bytes"], 0, asset["file"])
            self.assertRegex(asset["url"], r"@\d+\.\d+\.\d+/|/[0-9a-f]{40}/", asset["file"])

    def test_an_empty_manifest_is_an_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "manifest.json")
            with open(path, "w", encoding="utf-8") as handle:
                json.dump({"assets": []}, handle)
            with self.assertRaises(fetch.AssetError):
                fetch.load_manifest(path)


class CheckTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dest = self.tmp.name
        self.target = os.path.join(self.dest, "ocr/lang/eng.traineddata")

    def test_a_matching_file_passes(self):
        write(self.target, PAYLOAD)
        fetch.run(self.dest, check=True, manifest=self._manifest(), quiet=True)

    def test_a_missing_file_fails(self):
        with self.assertRaises(fetch.AssetError) as caught:
            fetch.run(self.dest, check=True, manifest=self._manifest(), quiet=True)
        self.assertIn("missing", str(caught.exception))

    def test_a_tampered_file_fails(self):
        write(self.target, PAYLOAD)
        with open(self.target, "r+b") as handle:
            handle.seek(0)
            handle.write(b"X")
        with self.assertRaises(fetch.AssetError) as caught:
            fetch.run(self.dest, check=True, manifest=self._manifest(), quiet=True)
        self.assertIn("wrong sha256", str(caught.exception))

    def test_a_file_of_the_wrong_size_fails_before_hashing(self):
        write(self.target, PAYLOAD[:-1])
        with self.assertRaises(fetch.AssetError) as caught:
            fetch.run(self.dest, check=True, manifest=self._manifest(), quiet=True)
        self.assertIn("wrong size", str(caught.exception))

    def _manifest(self):
        source = os.path.join(self.dest, "source.bin")
        write(source, PAYLOAD)
        path = os.path.join(self.dest, "manifest.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump({"assets": [asset_for(source, PAYLOAD)]}, handle)
        return path


class DownloadTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dest = os.path.join(self.tmp.name, "web")
        self.source = os.path.join(self.tmp.name, "source.bin")
        write(self.source, PAYLOAD)
        self.manifest = os.path.join(self.tmp.name, "manifest.json")

    def _manifest(self, data=PAYLOAD, url=None):
        asset = asset_for(self.source, data)
        if url:
            asset["url"] = url
        with open(self.manifest, "w", encoding="utf-8") as handle:
            json.dump({"assets": [asset]}, handle)
        return self.manifest

    def test_it_writes_the_file_and_skips_it_next_time(self):
        manifest = self._manifest()
        self.assertEqual(fetch.run(self.dest, False, manifest, quiet=True), 1)
        target = os.path.join(self.dest, "ocr/lang/eng.traineddata")
        with open(target, "rb") as handle:
            self.assertEqual(handle.read(), PAYLOAD)
        os.remove(self.source)
        fetch.run(self.dest, False, manifest, quiet=True)
        self.assertTrue(os.path.isfile(target), "the second run keeps the file it already has")

    def test_it_keeps_nothing_when_the_bytes_do_not_match(self):
        manifest = self._manifest()
        with open(manifest, encoding="utf-8") as handle:
            broken = json.load(handle)
        broken["assets"][0]["sha256"] = "0" * 64
        with open(manifest, "w", encoding="utf-8") as handle:
            json.dump(broken, handle)
        with self.assertRaises(fetch.AssetError) as caught:
            fetch.run(self.dest, False, manifest, quiet=True)
        self.assertIn("does not match", str(caught.exception))
        self.assertFalse(os.path.exists(os.path.join(self.dest, "ocr/lang/eng.traineddata")))
        self.assertFalse(os.path.exists(os.path.join(self.dest, "ocr/lang/eng.traineddata.part")))

    def test_main_returns_one_on_a_bad_download(self):
        manifest = self._manifest()
        with open(manifest, encoding="utf-8") as handle:
            broken = json.load(handle)
        broken["assets"][0]["url"] = "file://" + os.path.join(self.tmp.name, "nowhere.bin")
        with open(manifest, "w", encoding="utf-8") as handle:
            json.dump(broken, handle)
        stderr = io.StringIO()
        original, sys.stderr = sys.stderr, stderr
        try:
            code = fetch.main(["--dest", self.dest, "--manifest", manifest])
        finally:
            sys.stderr = original
        self.assertEqual(code, 1)
        self.assertIn("download failed", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
