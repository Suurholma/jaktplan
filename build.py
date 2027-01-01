"""Builds the Jaktplan app: puts src/ and data/ together into index.html and sw.js.

    python build.py          build the page
    python build.py --check  change nothing; fail if index.html or sw.js is not what src/ and data/ give

Needs Python 3.9 or newer and nothing else. The encrypted blocks are copied as they are, so no password is needed.
See README.md.
"""
import base64
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# file in data/ -> (id in the page, the exact fields it may hold, the fixed "aad" text the app expects)
BLOCKS = {
    "plans.enc.json": ("d-enc", {"v", "salt", "iter", "iv", "aad", "ct"}, "jaktplan-v3"),
    "map.enc.json": ("d-mapenc", {"v", "iv", "aad", "ct"}, "jaktplan-map-v1"),
}
SHELL_FILES = ["manifest.webmanifest", "icon-192.png", "icon-512.png"]  # saved on the phone together with the page


class BuildError(Exception):
    pass


def read(path):
    """Text with plain line endings, whatever the computer uses."""
    return (ROOT / path).read_bytes().decode("utf-8-sig").replace("\r\n", "\n")


def read_block(name):
    """An encrypted block as text. Stops if the file is anything else, so readable hunting data is never published."""
    _, fields, aad = BLOCKS[name]
    text = read(f"data/{name}").strip()
    try:
        block = json.loads(text)
        if not isinstance(block, dict) or set(block) != fields:
            raise ValueError(f"it must hold exactly these fields: {', '.join(sorted(fields))}")
        if block["aad"] != aad:
            raise ValueError(f'"aad" must be "{aad}"')
        if block["v"] != 1 or not isinstance(block.get("iter", 1), int):
            raise ValueError('"v" must be 1 and "iter" a whole number')
        raw = {k: base64.b64decode(block[k], validate=True) for k in ("salt", "iv", "ct") if k in block}
        if len(raw["iv"]) != 12 or len(raw.get("salt", b"x" * 16)) < 16 or len(raw["ct"]) < 1000:
            raise ValueError("iv, salt or ct has the wrong length")
        if len(set(raw["ct"][:1000])) < 200:  # encrypted bytes look random; text or JSON uses few different bytes
            raise ValueError("ct does not look encrypted")
    except (ValueError, TypeError) as e:
        raise BuildError(f"data/{name} is not a valid encrypted block: {e}") from None
    if "<" in text:
        raise BuildError(f"data/{name} holds a '<', which could break the page")
    return text, block


def check_against_published(blocks):
    """Compares new encrypted data with the page built last time, to catch two mistakes that are hard to see later."""
    if not (ROOT / "index.html").exists():
        return
    page = read("index.html")
    old = {}
    for name, (block_id, _, _) in BLOCKS.items():
        m = re.search(rf'id="{block_id}">(.*?)</script>', page, re.S)
        if not m:
            return
        old[name] = json.loads(m.group(1))
        if old[name]["iv"] == blocks[name]["iv"] and old[name]["ct"] != blocks[name]["ct"]:
            raise BuildError(f"data/{name} has new content but the old iv. Encrypt it again with a new random iv.")
    p, m = "plans.enc.json", "map.enc.json"
    if any(old[p][k] != blocks[p][k] for k in ("salt", "iter")) and old[m]["ct"] == blocks[m]["ct"]:
        raise BuildError("The plans have a new salt or iter, so their key is new, but data/map.enc.json is still locked "
                         "with the old key. The map layers would disappear. Keep the old salt, or encrypt the map again.")


def fill(text, values, where):
    def one(m):
        if m.group(1) not in values:
            raise BuildError(f"{where}: unknown marker {m.group(0)}")
        return values[m.group(1)]
    return re.sub(r"\{\{([\w.-]+)\}\}", one, text)


def build():
    """Returns {file name: bytes} for the built files."""
    texts, blocks = {}, {}
    for name in BLOCKS:
        texts[name], blocks[name] = read_block(name)
    check_against_published(blocks)

    info = json.loads(read("data/info.json"))
    for key in ("plans_built", "map_date"):
        if not re.fullmatch(r"[\w :.,-]+", info.get(key, "")):
            raise BuildError(f'data/info.json: "{key}" is missing or holds unusual characters')

    page = fill(read("src/page.html"), {
        "leaflet.css": read("src/vendor/leaflet.css").rstrip("\n"),
        "leaflet.js": read("src/vendor/leaflet.js").rstrip("\n"),
        "style.css": read("src/style.css").rstrip("\n"),
        "unlock.js": read("src/unlock.js").rstrip("\n"),
        "app.js": fill(read("src/app.js").rstrip("\n"), info, "src/app.js"),
        **texts,
    }, "src/page.html")
    # Windows line endings, as the page has always had
    index = page.replace("\n", "\r\n").encode("utf-8")

    # The cache name comes from the content: phones fetch a new copy exactly when something has changed.
    worker = read("src/sw.js")
    h = hashlib.sha256(worker.encode("utf-8") + index)
    for name in SHELL_FILES:
        h.update((ROOT / name).read_bytes())
    sw = fill(worker, {"cache": h.hexdigest()[:12]}, "src/sw.js").replace("\n", "\r\n").encode("utf-8")
    return {"index.html": index, "sw.js": sw}


def main():
    if sys.argv[1:] not in ([], ["--check"]):
        sys.exit(__doc__)
    try:
        built = build()
    except (BuildError, OSError, ValueError) as e:
        sys.exit(f"Build stopped, nothing was written. {e}")
    changed = [n for n, data in built.items() if not (ROOT / n).exists() or (ROOT / n).read_bytes() != data]
    if sys.argv[1:] == ["--check"]:
        if changed:
            sys.exit(f"Not up to date: {', '.join(changed)}. Run: python build.py")
        print("index.html and sw.js match src/ and data/.")
        return
    for name in changed:
        (ROOT / name).write_bytes(built[name])
    print(f"Built: {', '.join(changed)}" if changed else "Nothing to do, already up to date.")


if __name__ == "__main__":
    main()
