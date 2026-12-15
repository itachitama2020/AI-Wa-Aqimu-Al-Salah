"""Check printed word groups against Tilawa's one-based ref-v3 inventory."""
from pathlib import Path
import json
import re
import sys
from itertools import groupby

assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
reference = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
assert reference["version"] == "ref-v3"
words = {f"{a['s']}:{a['a']}": len(a["w"]) for a in reference["ayahs"]}
quran = json.loads((assets / "quran.js").read_text(encoding="utf-8").split("=", 1)[1].strip()[:-1])
checked = []
for page in range(1, 605):
    keys = quran["v4"][str(page)]
    assert keys == quran["madinah"][str(page)], page
    art = (assets / "pages/tajweed" / f"{page:03d}.svg").read_text(encoding="utf-8")
    groups = re.findall(r'data-word-verse="([0-9:]+)"', art)
    assert list(dict.fromkeys(groups)) == keys
    for key, tokens in groupby(groups):
        checked.append(key)
        assert len(list(tokens)) - 1 + int(key == "37:130") == words[key], key
    print_art = (assets / "pages/hafs" / f"{page:03d}.svg").read_text(encoding="utf-8")
    assert print_art.count('class="ayah-mark"') == len(keys), page
assert checked == list(words) and len(checked) == 6236
print(f"604 pages, {len(checked)} verses, {sum(words.values())} ref-v3 words")
