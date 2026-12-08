"""The PRISM extension's release notes: one entry a version in docs/veil-release-notes.md, written once and read by every store's
step (the Firefox listing, the public snapshot's message, the Edge and App Store steps as they are added) and by the Mac session.

An entry is a `## <version>` heading and the lines under it, to the next heading. Plain sentences, what a person would see.
"""
import io, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PATH = os.path.join(ROOT, "docs", "veil-release-notes.md")
HEAD = "# PRISM extension: release notes\n\nOne entry a version, the newest first. `scripts/release/prepare-extension.py` writes an entry and every store's step reads it\n(`scripts/release/release_notes.py`). The text is public: the Firefox listing and the App Store show it.\n"


def read(version):
    """The entry's text for this version, or '' when there is none."""
    if not os.path.exists(PATH): return ""
    with io.open(PATH, encoding="utf-8") as f: s = f.read()
    m = re.search(r"^## %s[ \t]*\n(.*?)(?=^## |\Z)" % re.escape(version), s, re.S | re.M)
    return m.group(1).strip() if m else ""


def write(version, text):
    """Adds the entry over the older ones. An entry that is there already is left as it is (False)."""
    if read(version): return False
    s = HEAD
    if os.path.exists(PATH):
        with io.open(PATH, encoding="utf-8") as f: s = f.read()
    i = s.find("\n## ")
    entry = "\n## %s\n\n%s\n" % (version, text.strip())
    s = s.rstrip("\n") + "\n" + entry if i < 0 else s[:i] + entry + s[i:]
    f = io.open(PATH, "w", encoding="utf-8", newline="\n"); f.write(s); f.close()
    return True
