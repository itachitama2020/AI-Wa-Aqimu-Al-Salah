"""Offline source index. Symbol references are candidates, never proof of reachability."""
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path

root = Path(__file__).resolve().parents[1]
paths = subprocess.check_output(
    ["git", "ls-files", "-co", "--exclude-standard", "-z", "--",
     "app", "tools", "gradle", "build.gradle", "settings.gradle", "gradle.properties", ".github"],
    cwd=root).decode().strip("\0").split("\0")
patterns = {
    ".kt": r"\bfun\s+(?:<[^>]+>\s*)?(?:[\w?.]+\.)?(\w+)\s*\(",
    ".java": r"^\s*(?:(?:private|public|protected|final|static|synchronized)\s+)+[\w<>\[\],. ]+\s+(\w+)\s*\(",
    ".js": r"(?:\bfunction\s+|\b(?:const|let|var)\s+)(\w+)(?=\s*(?:\(|=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>))",
    ".py": r"^\s*(?:async\s+)?def\s+(\w+)\(",
}
patterns[".cjs"] = patterns[".js"]
files, symbols = {}, []
references = defaultdict(set)
for rel in sorted(set(paths)):
    path = root / rel
    if not path.is_file():
        continue
    files[rel] = {"bytes": path.stat().st_size}
    if path.suffix not in patterns:
        continue
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    files[rel]["lines"] = len(lines)
    found = []
    for n, line in enumerate(lines, 1):
        if line.lstrip().startswith(("//", "/*", "*", "#")) or len(line) > 20000:
            continue
        for name in set(re.findall(r"\b(\w+)\s*\(", line)):
            references[name].add(f"{rel}:{n}")
        for match in re.finditer(patterns[path.suffix], line):
            found.append((n, match[1]))
    for i, (n, name) in enumerate(found):
        end = found[i+1][0]-1 if i+1 < len(found) else len(lines)
        block = "\n".join(lines[n-1:max(end,n)])
        symbols.append(dict(file=rel, line=n, name=name,
            state=sorted(set(re.findall(r"\b(?:state|practiceWords|panel|host|Host|prefs|window)\??\.(\w+)", block))),
            effects=sorted(set(re.findall(r"\b(?:fetch|addEventListener|setTimeout|clearTimeout|launch|cancel|close|catch|finally|release|save|commit|evaluate|runOnUiThread|read|write)\b", block)))))
for item in symbols:
    item["possibleReferences"] = sorted(references[item["name"]] - {f"{item['file']}:{item['line']}"})
out = root / "build/audit/map.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(dict(files=files, symbols=symbols), ensure_ascii=False, indent=2), encoding="utf-8")
for prefix in ["app/", "tools/"]:
    code = [p for p in files if p.startswith(prefix) and "lines" in files[p]]
    print(prefix, len(code), "code files,", sum(x["file"].startswith(prefix) for x in symbols), "named definitions")
print(len(files), "project files indexed in build/audit/map.json")
