"""Refresh the four unnumbered opening words in headings.js from the V4 page.
Run after prepare-editions.py if the source artwork changes. No external fonts.
"""
from pathlib import Path
import json
import re
import xml.etree.ElementTree as ET

assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
data = json.loads((assets / "quran.js").read_text("utf-8").split(" = ", 1)[1].strip().rstrip(";"))
source = assets / "pages/tajweed"
tag = "{http://www.w3.org/2000/svg}g"
opening = ET.parse(source / "001.svg").findall(f"{tag}[@data-word-verse='1:1']")
assert len(opening) == 5  # 4 words and the verse number
words = [[path.attrib["d"] for path in word] for word in opening[:4]]
assert [len(group) for group in words] == [1, 2, 5, 5]
assert all(path.attrib["transform"] == "translate(0 0)" for word in opening[:4] for path in word)
assert all(re.fullmatch(r"[0-9A-Za-z., +\-]+", path) for word in words for path in word)
titles, openings = [], []
for page, keys in data["v4"].items():
    chapters = [int(key[:-2]) for key in keys if key.endswith(":1")]
    svg = ET.parse(source / f"{int(page):03d}.svg")
    art = [g for g in svg.findall(tag) if "data-word-verse" not in g.attrib]
    for chapter in chapters:
        header = art.pop(0)
        assert len(header) == 7 and sum(p.get("fill") == "#000000" for p in header) == 1
        titles.append(chapter)
        if chapter not in (1, 9):
            assert len(art.pop(0)) == 1
            openings.append(chapter)
    assert not art
assert titles == list(range(1, 115)) and len(openings) == 112

script = assets / "headings.js"
text = script.read_text("utf-8")
text, count = re.subn(r"^  const opening = .*;$", "  const opening = " + json.dumps(words, separators=(",", ":")) + ";", text, flags=re.M)
assert count == 1
script.write_text(text, encoding="utf-8", newline="\n")
print("Verified all 114 headers, 112 openings and the four V4 path groups of 1:1.")
