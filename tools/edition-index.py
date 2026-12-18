"""Build the two optional edition indices from pinned Quran SVG 1.1.1 metadata."""
from pathlib import Path
import hashlib
import json
import sys

root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1]) if len(sys.argv)>1 else root / ".toolchain/optional088"
out = root / "app/src/main/assets/editions"
out.mkdir(exist_ok=True)
manifest = (src / "manifest.json").read_bytes()
assert hashlib.sha256(manifest).hexdigest() == "37c341e58c865160233916f868b077646817b0aa3d6b9a227205aefaadfe59b2"
files = {x["name"]:x for x in json.loads(manifest)["files"]}
for source in ("warsh-kfqc","qalon-kfqc"):
    rows = []
    size = 0
    for page in range(1,605):
        name = f"{page:03}"
        data = (src / f"{source}-{name}.json").read_bytes()
        assert hashlib.sha256(data).hexdigest() == files[f"{source}/{name}.json"]["sha256"], (source,page)
        first = int(json.loads(data)[0]["surahNumber"])
        assert 1 <= first <= 114
        entry = files[f"{source}/{name}.svg"]
        size += entry["bytes"]
        rows.append(f"{name}\t{entry['bytes']}\t{entry['sha256']}\t{first}\n")
    (out / (source+".tsv")).write_bytes("".join(rows).encode("ascii"))
    print(source, len(rows), size)
