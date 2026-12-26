#!/usr/bin/env python3
"""Download the files the web demo's photo input needs, or check the ones you have.

The Tesseract engine and the language file are several megabytes each, so they
are not in git. They are pinned in web/ocr-assets.json with a sha256, and this
script refuses to write a file that does not match its hash.

    python3 scripts/fetch_ocr_assets.py            # download into web/ocr/
    python3 scripts/fetch_ocr_assets.py --check    # verify what is already there
    python3 scripts/fetch_ocr_assets.py --dest _site --check

.github/workflows/pages.yml runs it with --dest _site before deploying, so the
live demo and a local checkout get the same files the same way.
"""

import argparse
import hashlib
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "web", "ocr-assets.json")
CHUNK = 1 << 16


class AssetError(Exception):
    pass


def load_manifest(path=MANIFEST):
    with open(path, encoding="utf-8") as handle:
        manifest = json.load(handle)
    assets = manifest.get("assets")
    if not isinstance(assets, list) or not assets:
        raise AssetError("%s has no assets" % path)
    return assets


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(CHUNK), b""):
            digest.update(block)
    return digest.hexdigest()


def verify(path, asset):
    """Raise AssetError unless path holds exactly the bytes asset names."""
    if not os.path.isfile(path):
        raise AssetError("missing: %s" % asset["file"])
    size = os.path.getsize(path)
    if size != asset["bytes"]:
        raise AssetError(
            "wrong size: %s is %d bytes, the manifest says %d"
            % (asset["file"], size, asset["bytes"])
        )
    digest = sha256_of(path)
    if digest != asset["sha256"]:
        raise AssetError(
            "wrong sha256: %s is %s, the manifest says %s"
            % (asset["file"], digest, asset["sha256"])
        )


def fetch(asset, dest):
    """Download asset under dest, verifying it before the file is kept."""
    path = os.path.join(dest, asset["file"])
    os.makedirs(os.path.dirname(path), exist_ok=True)
    partial = path + ".part"
    digest = hashlib.sha256()
    written = 0
    try:
        with urllib.request.urlopen(asset["url"]) as response, open(partial, "wb") as out:
            for block in iter(lambda: response.read(CHUNK), b""):
                written += len(block)
                digest.update(block)
                out.write(block)
    except Exception as error:  # noqa: BLE001 - the message is the point
        if os.path.exists(partial):
            os.remove(partial)
        raise AssetError("download failed: %s (%s)" % (asset["file"], error)) from error
    if written != asset["bytes"] or digest.hexdigest() != asset["sha256"]:
        os.remove(partial)
        raise AssetError(
            "download does not match the manifest: %s is %d bytes with sha256 %s, "
            "the manifest says %d bytes with sha256 %s"
            % (asset["file"], written, digest.hexdigest(), asset["bytes"], asset["sha256"])
        )
    os.replace(partial, path)
    return path


def run(dest, check, manifest=MANIFEST, quiet=False):
    """Download or verify every asset. Returns the number of files handled."""
    assets = load_manifest(manifest)
    for asset in assets:
        path = os.path.join(dest, asset["file"])
        if check:
            verify(path, asset)
            if not quiet:
                print("ok   %s" % asset["file"])
            continue
        try:
            verify(path, asset)
            if not quiet:
                print("have %s" % asset["file"])
            continue
        except AssetError:
            pass
        fetch(asset, dest)
        if not quiet:
            print("got  %s" % asset["file"])
    return len(assets)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--dest",
        default=os.path.join(ROOT, "web"),
        help="directory the manifest's paths are relative to (default: web/)",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="verify the files already there instead of downloading",
    )
    parser.add_argument("--manifest", default=MANIFEST, help="manifest to read")
    parser.add_argument("--quiet", action="store_true", help="print nothing on success")
    args = parser.parse_args(argv)

    try:
        count = run(args.dest, args.check, args.manifest, args.quiet)
    except AssetError as error:
        print("error: %s" % error, file=sys.stderr)
        return 1
    if not args.quiet:
        print("%d file%s %s" % (count, "" if count == 1 else "s", "checked" if args.check else "ready"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
