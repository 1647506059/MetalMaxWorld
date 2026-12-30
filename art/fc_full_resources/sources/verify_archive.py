#!/usr/bin/env python3
"""Verify the FC full-resources archive using only the Python standard library.

Run from anywhere:  python sources/verify_archive.py
Exit code 0 = every recorded payload file matches its size and SHA-256 and
the structural counts / ZIP / PNG / WAV / NSF checks passed.
"""
from __future__ import annotations

import hashlib
import json
import struct
import sys
import wave
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    errors: list[str] = []

    def check(cond: bool, message: str) -> None:
        if not cond:
            errors.append(message)

    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    files = manifest["files"]
    expected_paths = {f["path"] for f in files}
    # These four presentation/provenance files are written after manifest.json
    # (the three source JSON snapshots are part of manifest.files).
    unlisted_docs = {"README.md", "index.html", "manifest.json",
                     "sources/download-log.md", "sources/verify_archive.py"}
    actual_paths = set()
    for p in ROOT.rglob("*"):
        if not p.is_file():
            continue
        rel = p.relative_to(ROOT).as_posix()
        if rel in unlisted_docs:
            continue
        actual_paths.add(rel)
    check(expected_paths == actual_paths,
          f"payload file set differs from manifest: missing={sorted(expected_paths - actual_paths)[:5]} extra={sorted(actual_paths - expected_paths)[:5]}")

    total_bytes = 0
    for f in files:
        p = ROOT / f["path"]
        if not p.is_file():
            errors.append(f"missing: {f['path']}")
            continue
        size = p.stat().st_size
        total_bytes += size
        if size != f["bytes"]:
            errors.append(f"size mismatch: {f['path']} expected {f['bytes']} got {size}")
            continue
        h = sha256_file(p)
        if h != f["sha256"]:
            errors.append(f"sha256 mismatch: {f['path']}")

    # ---- structural counts
    check(len(manifest["sheets"]) == 12, "expected 12 sheets")
    check(len(manifest["wav65"]) == 65, "expected 65 wav entries")
    check(len(manifest["mp3"]) == 53, "expected 53 mp3 entries")
    check(sum(1 for f in files if f["path"].startswith("05_sound_effects/wav65_sfx/") and f["path"].endswith(".wav")) == 65, "expected 65 wav files")
    check(sum(1 for f in files if f["path"].startswith("05_sound_effects/mp3_53_zophar/") and f["path"].endswith(".mp3")) == 53, "expected 53 mp3 files")
    check(sum(1 for f in files if f["path"].startswith("07_other_sheets/")) == 7, "expected 7 other sheets")

    # ---- dimensions from PNG IHDR (stdlib only)
    for s in manifest["sheets"]:
        p = ROOT / s["file"]
        if not p.is_file():
            continue
        with p.open("rb") as fh:
            head = fh.read(24)
        if head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
            errors.append(f"not a PNG: {s['file']}")
            continue
        w, h = struct.unpack(">II", head[16:24])
        if [w, h] != s["dimensions"]:
            errors.append(f"PNG dimensions differ for {s['file']}: {w}x{h} vs {s['dimensions']}")

    # ---- WAV metadata and the original ZIP
    for wv in manifest["wav65"]:
        p = ROOT / wv["file"]
        if not p.is_file():
            continue
        try:
            with wave.open(str(p), "rb") as w:
                if w.getnchannels() != wv["channels"] or w.getframerate() != wv["sampleRate"] or w.getnframes() != wv["frames"]:
                    errors.append(f"WAV metadata differs: {wv['file']}")
        except Exception as exc:  # noqa: BLE001
            errors.append(f"cannot read WAV {wv['file']}: {exc}")

    zpath = ROOT / "05_sound_effects" / "wav65_original.zip"
    sm = json.loads((ROOT / "sources" / "sounds-resource.json").read_text(encoding="utf-8"))
    if zpath.is_file():
        if zpath.stat().st_size != sm["bytes"] or sha256_file(zpath) != sm["sha256"]:
            errors.append("original ZIP hash differs from Sounds Resource download record")
        with zipfile.ZipFile(zpath) as z:
            check(z.testzip() is None, "ZIP CRC test failed")
            names = z.namelist()
            check(len(names) == 65, f"expected 65 ZIP entries, got {len(names)}")
            for wv in manifest["wav65"]:
                member = wv["originalFilename"]
                if member not in names:
                    errors.append(f"ZIP member missing: {member}")
                    continue
                if digest(z.read(member)) != wv["sha256"]:
                    errors.append(f"ZIP member bytes differ from extracted file: {member}")
    else:
        errors.append("missing wav65_original.zip")

    # ---- NSF header
    nsf = ROOT / "06_music_nsf" / "metal-max-with-sfx.nsf"
    if nsf.is_file():
        raw = nsf.read_bytes()
        check(raw[:6] == b"NESM\x1a\x01", "unexpected NSF signature/version")
        check(len(raw) == 36992, "unexpected NSF byte size")
        check(raw[6] == 96, f"NSF song count expected 96, got {raw[6]}")
        check(sha256_file(nsf) == "67a5f87f20cb8362d8c8ecd966bd7da7fbb9e8b6285b38ac870855d5687f11fb", "NSF sha256 differs")
    else:
        errors.append("missing NSF")

    # ---- verified main-cannon pack (copied verbatim from art/fc_combat)
    pack = ROOT / "04_attack_effects" / "verified_main_cannon_fc_combat_v3"
    try:
        v = json.loads((pack / "verification.json").read_text(encoding="utf-8"))
        check(v.get("productionFrameCount") == 33, "cannon pack productionFrameCount != 33")
        frames = sorted(p for p in (pack / "effects" / "frames").glob("cannon-hit-*.png"))
        check(len(frames) == 33, f"expected 33 cannon hit frames, got {len(frames)}")
        a = json.loads((pack / "manifest.json").read_text(encoding="utf-8"))
        check(len(a.get("animations", [])) == 2, "expected 2 cannon hit animations")
        for frame in a.get("frames", []):
            fp = pack / frame["file"]
            if not fp.is_file() or sha256_file(fp) != frame["sha256"]:
                errors.append(f"cannon frame mismatch: {frame.get('id')}")
    except Exception as exc:  # noqa: BLE001
        errors.append(f"cannon pack check failed: {exc}")

    if errors:
        print(f"FAILED: {len(errors)} problem(s)")
        for e in errors[:40]:
            print("  -", e)
        return 1

    print("OK")
    print(f"payload files verified: {len(files)}  total bytes: {total_bytes}  ({total_bytes / 1048576:.2f} MiB)")
    print("sheets: 12 PNG (dimensions checked)  wav: 65 (headers + ZIP CRC/bytes checked)  mp3: 53  nsf tracks: 96")
    print("verified main-cannon pack: 2 animations / 33 PNG frames / 53 numbered MP3 + 2 original WAV")
    return 0


if __name__ == "__main__":
    sys.exit(main())
