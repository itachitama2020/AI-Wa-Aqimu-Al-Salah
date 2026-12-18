"""Recompress only Mushaf page assets in this project's Android Gradle APK.

Usage: python tools/optimize-pages.py input.apk unsigned.apk
Output requires zipalign and signing with the existing app certificate.
"""
import argparse
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import struct
import zlib
import zipfile

PAGES = {f"assets/pages/{edition}/{number:03}.svg{suffix}"
         for edition, suffix in (("hafs", ""), ("tajweed", ".bin"))
         for number in range(1, 605)}
SIGNATURE = re.compile(r"META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC)|SIG-[^/]+)", re.I)


def take(stream, size):
    data = stream.read(size)
    if len(data) != size:
        raise ValueError("Truncated ZIP")
    return data


def entries(apk, raw):
    # Classic ZIP headers, single disk, known entry sizes, as emitted by AGP.
    raw.seek(apk.start_dir)
    for item in apk.infolist():
        header = take(raw, 46)
        if (header[:4] != b"PK\x01\x02" or item.flag_bits & ~0x800 or
                item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) or
                struct.unpack_from("<III", header, 16) != (item.CRC, item.compress_size, item.file_size) or
                struct.unpack_from("<I", header, 42)[0] != item.header_offset):
            raise ValueError(f"Unsupported ZIP entry {item.filename}")
        extra = take(raw, sum(struct.unpack_from("<HHH", header, 28)))
        if not SIGNATURE.fullmatch(item.filename):
            yield item, bytearray(header + extra)


def deflate(data):
    return zlib.compress(data, level=9, wbits=-15)


def write_unsigned(apk, source, out):
    with source.open("rb") as raw:
        records = list(entries(apk, raw))
        count = len(records)
        names = {item.filename for item, _ in records}
        if not PAGES <= names or count != len(names) or count >= 65535:
            raise ValueError("Missing pages, duplicate entries or ZIP64")
        # Only copy local entries. This drops signing blocks and stale padding.
        pending = deque()
        central = []
        with ThreadPoolExecutor(max_workers=4) as pool:
            def emit():
                item, directory, header, data, future = pending.popleft()
                if future:
                    candidate = future.result()
                    if len(candidate) < len(data):
                        data = candidate
                        struct.pack_into("<I", header, 18, len(data))
                        struct.pack_into("<I", directory, 20, len(data))
                struct.pack_into("<I", directory, 42, out.tell())
                out.write(header)
                out.write(data)
                central.append(directory)

            for item, directory in records:
                raw.seek(item.header_offset)
                header = bytearray(take(raw, 30))
                if (header[:4] != b"PK\x03\x04" or header[6:10] != directory[8:12] or
                        header[14:26] != directory[16:28]):
                    raise ValueError(f"Unexpected local header {item.filename}")
                header += take(raw, sum(struct.unpack_from("<HH", header, 26)))
                compressed = take(raw, item.compress_size)
                future = None
                if item.filename in PAGES:
                    if item.compress_type != zipfile.ZIP_DEFLATED:
                        raise ValueError(f"Unexpected page compression {item.filename}")
                    future = pool.submit(deflate, apk.read(item))
                pending.append((item, directory, header, compressed, future))
                if len(pending) >= 8:
                    emit()
            while pending:
                emit()
        offset = out.tell()
        out.writelines(central)
        out.write(struct.pack("<4s4H2IH", b"PK\x05\x06", 0, 0, count, count,
                              out.tell() - offset, offset, 0))
        return names


def optimize(source, dest):
    # Never overwrite an existing artifact or the input file.
    with zipfile.ZipFile(source) as apk, dest.open("xb") as out:
        try:
            names = write_unsigned(apk, source, out)
            out.close()
            with zipfile.ZipFile(dest) as optimized:
                if set(optimized.namelist()) != names or len(optimized.infolist()) != len(names):
                    raise ValueError("Output entry list mismatch")
                for item in optimized.infolist():
                    if optimized.read(item) != apk.read(item.filename):
                        raise ValueError(f"Changed contents: {item.filename}")
        except BaseException:
            out.close()
            dest.unlink(missing_ok=True)
            raise
    print(f"{len(names)} entries verified, including {len(PAGES)} pages. "
          f"{source.stat().st_size} -> {dest.stat().st_size} bytes. Unsigned, align and sign.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("unsigned", type=Path)
    args = parser.parse_args()
    optimize(args.input, args.unsigned)
