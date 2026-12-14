import json
import re
import sys
from pathlib import Path

source, tilawa = map(Path, sys.argv[1:])
assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
texts = json.loads((tilawa / "web/frontend/public/quran.json").read_text(encoding="utf-8"))
meta = json.loads((tilawa / "web/frontend/public/mushaf.json").read_text(encoding="utf-8"))
mushaf = source / "mushaf"
index = json.loads((mushaf / "hafs/index.json").read_text(encoding="utf-8"))
juz = json.loads((mushaf / "hafs/juz.json").read_text(encoding="utf-8"))
assert len(texts) == 6236 and len(meta["pages"]) == 604
verses = {f'{v["surah"]}:{v["ayah"]}': v["text_uthmani"] for v in texts}
chapters = {v["surah"]: v["surah_name"] for v in texts if v["ayah"] == 1}
data = {"verses": verses, "chapters": chapters, "madinah": index, "juz": juz, "v4": {}}
for edition in ("hafs", "tajweed"):
    target = assets / "pages" / edition
    target.mkdir(parents=True, exist_ok=True)
    for page in range(1, 605):
        name = f"{page:03d}.svg"
        svg = (mushaf / edition / name).read_text(encoding="utf-8")
        assert "<svg " in svg and "</svg>" in svg
        if edition == "tajweed":
            keys = dict.fromkeys(re.findall(r'data-word-verse="(\d+:\d+)"', svg))
            assert keys and all(key in verses for key in keys)
            data["v4"][page] = list(keys)
        (target / name).write_text(svg, encoding="utf-8")
assert set().union(*(set(keys) for keys in data["v4"].values())) == verses.keys()
(assets / "quran.js").write_text("const Quran = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
