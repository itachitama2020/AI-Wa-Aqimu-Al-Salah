"""Extract immutable Mushaf data and an offline page index from release 0.8.7.

python tools/page-packs.py APK [OUTPUT]
Python 3.11+. OUTPUT defaults to .toolchain/page087 (ignored by Git).
The last two TSV columns select raw DEFLATE bytes from mushaf-v1.pack.
Add START to the offset only when fetching from the original APK.
"""
import argparse
from hashlib import file_digest, sha256
from pathlib import Path
import runpy
import struct
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile
import zlib

ROOT = Path(__file__).resolve().parents[1]
SOURCE_SHA256 = "f20be43fa161a9c2e02fc03bfa259ef25c94e684e0db76a62809eddeba745af3"
# Pinned wartil-pages-v1 release descriptor of the signed ARM64 APK.
START, SIZE = 18514626, 165229046
PACK_SHA256 = "75ed25589e34a20c3a0de81add9edaddd7f838da9f92b2690cef8c944ba5a994"
PAGES = runpy.run_path(str(ROOT / "tools" / "optimize-pages.py"))["PAGES"]


def digest(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def extract(source, path):
    with source.open("rb") as raw, path.open("xb") as out:
        raw.seek(START)
        remaining = SIZE
        while remaining:
            block = raw.read(min(remaining, 1048576))
            if not block:
                raise ValueError("Truncated page area")
            out.write(block)
            remaining -= len(block)
    if digest(path) != PACK_SHA256:
        raise ValueError("Pack SHA-256 mismatch")


def build_index(source, path):
    rows = []
    with ZipFile(source) as apk, source.open("rb") as raw, path.open("rb") as pack:
        end = 0
        for name in sorted(PAGES):
            info = apk.getinfo(name)
            raw.seek(info.header_offset)
            header = raw.read(30)
            if header[:4] != b"PK\x03\x04" or info.compress_type != ZIP_DEFLATED:
                raise ValueError(f"Unexpected local record for {name}")
            offset = raw.tell() + sum(struct.unpack_from("<HH", header, 26)) - START
            length = info.compress_size
            if offset < end or length < 1 or offset + length > SIZE:
                raise ValueError(f"Invalid pack range for {name}")
            end = offset + length
            pack.seek(offset)
            # The payload of a tajweed entry must still be decoded by PageData.
            page = apk.read(info)
            inflater = zlib.decompressobj(-15)
            unpacked = inflater.decompress(pack.read(length)) + inflater.flush()
            if not inflater.eof or inflater.unused_data or unpacked != page:
                raise ValueError(f"Wrong data at pack offset {offset} for {name}")
            _, _, edition, filename = name.split("/")
            row = (edition, filename[:3], name, len(page), sha256(page).hexdigest(),
                   path.name, SIZE, PACK_SHA256, offset, length)
            rows.append("\t".join(map(str, row)))
    if len(rows) != 1208 or end != SIZE:
        raise ValueError("Incomplete page inventory")
    return rows


def generate(source, destination):
    if destination.exists():
        raise FileExistsError(destination)
    if digest(source) != SOURCE_SHA256:
        raise ValueError("Use the signed ARM64 APK from the pinned v0.8.7 release")
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Publish only complete verified directories, never overwrite another build.
    with TemporaryDirectory(dir=destination.parent) as work:
        stage = Path(work) / "verified"
        stage.mkdir()
        path = stage / "mushaf-v1.pack"
        extract(source, path)
        rows = build_index(source, path)
        manifest = stage / "page-index.tsv"
        manifest.write_text("\n".join(rows) + "\n", encoding="utf-8", newline="\n")
        index_digest = digest(manifest)
        stage.rename(destination)
        print(f"{len(rows)} pages and raw ranges verified, index SHA-256 {index_digest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("output", type=Path, nargs="?", default=ROOT / ".toolchain/page087")
    args = parser.parse_args()
    generate(args.apk, args.output)
