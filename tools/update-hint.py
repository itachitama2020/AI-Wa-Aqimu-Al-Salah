"""Print an optional GitHub release body hint for the final signed APK."""
import hashlib
import sys
from zipfile import ZipFile

def marker(path):
    with ZipFile(path) as apk, open(path, "rb") as source:
        records = sorted(apk.infolist(), key=lambda item: item.header_offset)
        pages = [i for i,item in enumerate(records) if item.filename.startswith("assets/pages/")]
        if len(pages)!=1208 or pages[-1]-pages[0]!=1207 or pages[-1]+1>=len(records):
            raise ValueError("Expected 1208 contiguous page assets")
        start = records[pages[0]].header_offset + 30
        end = records[pages[-1]+1].header_offset
        name = b"assets/pages/hafs/001.svg"
        source.seek(start)
        if source.read(len(name)) != name or start > 64*1024*1024:
            raise ValueError("Unsupported page layout")
        source.seek(start)
        remaining = end - start
        sha = hashlib.sha256()
        while remaining:
            data = source.read(min(1048576,remaining))
            if not data:
                raise ValueError("Truncated pages")
            sha.update(data)
            remaining -= len(data)
        return f"<!-- wartil-pages-v1 {start} {end-start} {sha.hexdigest()} -->"

if __name__ == "__main__":
    print(marker(sys.argv[1]))
