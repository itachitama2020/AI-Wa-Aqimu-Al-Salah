import sys
from pathlib import Path
from zipfile import ZipFile

project = Path(__file__).resolve().parents[1]
assets = project / "app/src/main/assets"
with ZipFile(sys.argv[1]) as apk:
    for edition in ("hafs", "tajweed"):
        target = assets / "pages" / edition
        target.mkdir(parents=True, exist_ok=True)
        for page in range(1, 605):
            name = f"{page:03}.svg"
            data = apk.read(f"assets/pages/{edition}/{name}")
            if b"<svg " not in data or b"</svg>" not in data:
                raise ValueError(f"Invalid page {edition}/{name}")
            (target / name).write_bytes(data)
