"""Build m152.idx from local original 001.mp3..114.mp3 and 1.json..114.json.
Recordings https://cdn.mp3quran.net/audio/yasser-salama/r1/
Timing https://www.mp3quran.net/api/v3/ayat_timing?surah=N&read=152
Run from the repository root. The mobile app never scans a whole recording.
"""
import hashlib
import json
from pathlib import Path
import struct
import sys


def chapter(source, number, count):
    raw = (source / f"{number:03}.mp3").read_bytes()
    rows = json.loads((source / f"{number}.json").read_text(encoding="utf8"))
    verses = [r for r in rows if r["ayah"] > 0]
    assert [r["ayah"] for r in verses] == list(range(1, count + 1))
    assert all(a["end_time"] <= b["start_time"] for a, b in zip(verses, verses[1:]))
    # MPEG-1 Layer III, 44.1 kHz, 1152 samples per frame. VBR 42 and 48
    # require a full frame walk, not a time * mean bitrate estimate.
    pos = 0
    if raw[:3] == b"ID3":
        pos = 10 + sum((b & 127) << (7*(3-j)) for j, b in enumerate(raw[6:10]))
    offsets = []
    while raw[pos:pos+2] == b"\xff\xfb":
        flags = raw[pos+2]
        assert flags & 12 == 0
        bitrate = (0,32,40,48,56,64,80,96,112,128,160,192,224,256,320)[flags >> 4]
        assert bitrate > 0
        if offsets or raw[pos+36:pos+40] not in (b"Xing", b"Info"):
            offsets.append(pos)
        pos += 144000 * bitrate // 44100 + ((flags >> 1) & 1)
    assert -800 < len(raw)-pos < 1024
    offsets.append(min(pos, len(raw)))
    result = bytearray(struct.pack(">ii", len(raw), count))
    opening = dict(verses[0], start_time=0)
    for row in [opening, *verses]:
        start, end = (offsets[round(row[key]*44100/1152000)] for key in ("start_time","end_time"))
        assert 256 <= end-start <= 8*1024*1024
        result += struct.pack(">ii", start, end) + hashlib.sha256(raw[start:end]).digest()[:16]
    return result


if __name__ == "__main__":
    directory = Path("app/src/main/assets/reciters")
    counts = {}
    for row in (directory / "salama.tsv").read_text().splitlines():
        counts[int(row[:3])] = int(row[3:6])
    assert sum(counts.values()) == 6236 and len(counts) == 114
    index = bytearray(4*114)
    for n in range(1, 115):
        struct.pack_into(">i", index, (n-1)*4, len(index))
        index += chapter(Path(sys.argv[1]), n, counts[n])
    (directory / "m152.idx").write_bytes(index)
