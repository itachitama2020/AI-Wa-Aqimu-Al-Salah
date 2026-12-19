"""Print an optional GitHub release body hint for the final signed APK."""
import hashlib
import sys
from zipfile import ZipFile

def marker(path):
    with ZipFile(path) as apk, open(path, "rb") as source:
        records = sorted(apk.infolist(), key=lambda item: item.header_offset)
        indexes = [i for i,item in enumerate(records) if item.filename.startswith("lib/")]
        kind, name = "libs", b"lib/arm64-v8a/libonnxruntime.so"
        if not indexes or records[indexes[0]].filename != name.decode():
            indexes = [i for i,item in enumerate(records) if item.filename.startswith("assets/pages/")]
            kind, name = "pages", b"assets/pages/hafs/001.svg"
        if not indexes or indexes[-1]-indexes[0]+1 != len(indexes) or indexes[-1]+1 >= len(records):
            raise ValueError("Expected contiguous reusable APK records")
        start = records[indexes[0]].header_offset + 30
        end = records[indexes[-1]+1].header_offset
        source.seek(start)
        if source.read(len(name)) != name or start > 64*1024*1024:
            raise ValueError("Unsupported APK layout")
        source.seek(start)
        remaining = end - start
        sha = hashlib.sha256()
        while remaining:
            data = source.read(min(1048576,remaining))
            if not data:
                raise ValueError("Truncated APK")
            sha.update(data)
            remaining -= len(data)
        return f"<!-- wartil-{kind}-v1 {start} {end-start} {sha.hexdigest()} -->"

if __name__ == "__main__":
    print(marker(sys.argv[1]))
