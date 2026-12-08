#!/usr/bin/env python
"""One command for the steps before the stores, for a new version of the PRISM extension.

    python scripts/release/prepare-extension.py --notes "<what is new>" [--version 0.9.134] [--trailer "<line>"]... [--dry-run]

In order, stopping at the first thing that fails:
 1. the tree is clean and on main; origin is fetched; origin/safari-mac is merged when it has commits main lacks;
 2. the version in prototypes/prism-veil-extension/manifest.json goes up (the next patch number unless --version names one),
    the ledger's rows marked for the next build take the version, and the notes become the version's entry in
    docs/veil-release-notes.md (the one text every store's step reads);
 3. the packages are built (Firefox, Chromium, Edge), the extension's tests pass, the brand audit passes;
 4. one commit, `PRISM extension <version>: <the notes' first line>`, pushed to origin main.
--dry-run changes nothing: it says what 1 and 2 would do and runs 3 on the tree as it is.
Nothing here is public. The stores are scripts/release/publish-extension.py, which reads the same notes.
"""
import argparse, io, json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import release_notes

ROOT = release_notes.ROOT
EXT = os.path.join(ROOT, "prototypes", "prism-veil-extension")
MANIFEST = os.path.join(EXT, "manifest.json")
LEDGER = os.path.join(ROOT, "docs", "bugs", "LEDGER.md")
MARK = "in the next build"

ap = argparse.ArgumentParser()
ap.add_argument("--notes", required=True, help="what is new, plain sentences; the first line is the commit's summary")
ap.add_argument("--version")
ap.add_argument("--trailer", action="append", default=[], help="a line for the end of the commit message; may repeat")
ap.add_argument("--dry-run", action="store_true")
a = ap.parse_args()


def out(cmd): return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8").stdout.strip()


def run(cmd, cwd=ROOT, shell=False):
    print("> " + (cmd if isinstance(cmd, str) else " ".join(cmd)), flush=True)
    r = subprocess.run(cmd, cwd=cwd, shell=shell)
    if r.returncode != 0:
        sys.exit("stopped: that step failed (exit %d); nothing after it ran. Changes not committed are still in the tree "
                 "(`git status`; `git checkout -- .` puts the files back)." % r.returncode)


def rewrite(path, old, new, exactly=None):
    """One replace in a file, its bytes otherwise kept; the count is checked before and the result after."""
    with io.open(path, encoding="utf-8", newline="") as f: s = f.read()
    n = s.count(old)
    if exactly is not None and n != exactly: sys.exit("stopped: %s has %d of %r, expected %d" % (os.path.relpath(path, ROOT), n, old, exactly))
    if n and not a.dry_run:
        f = io.open(path, "w", encoding="utf-8", newline=""); f.write(s.replace(old, new)); f.close()
        with io.open(path, encoding="utf-8", newline="") as f: after = f.read()
        if after.count(new) < n or (old not in new and old in after): sys.exit("stopped: the edit of %s is not on disk" % path)
    return n


notes = a.notes.strip()
if not notes: sys.exit("--notes: say what is new in this version")

# 1. clean, on main, the Mac branch merged
dirty = out(["git", "status", "--porcelain"])
if dirty: sys.exit("the tree is not clean; commit first:\n" + dirty)
if out(["git", "rev-parse", "--abbrev-ref", "HEAD"]) != "main": sys.exit("not on main")
subprocess.run(["git", "fetch", "-q", "origin"], cwd=ROOT)
behind = out(["git", "rev-list", "--count", "HEAD..origin/main"])
if behind not in ("", "0"): sys.exit("origin/main has %s commits this tree lacks: pull first" % behind)
mac = out(["git", "rev-list", "--count", "HEAD..origin/safari-mac"])
if mac not in ("", "0"):
    print("origin/safari-mac: %s commits to merge" % mac)
    if not a.dry_run: run(["git", "merge", "--no-edit", "origin/safari-mac"])
else: print("origin/safari-mac: nothing to merge")

# 2. the version, the ledger, the notes
with io.open(MANIFEST, encoding="utf-8") as f: old = json.load(f)["version"]
parts = old.split(".")
new = a.version or ".".join(parts[:-1] + [str(int(parts[-1]) + 1)])
if not re.match(r"^\d+\.\d+\.\d+$", new): sys.exit("--version: three numbers, as 0.9.134")
if tuple(map(int, new.split("."))) <= tuple(map(int, parts)): sys.exit("version %s is not higher than %s" % (new, old))
print("version: %s -> %s%s" % (old, new, " (dry run)" if a.dry_run else ""))
rewrite(MANIFEST, '"version": "%s"' % old, '"version": "%s"' % new, exactly=1)
print("ledger: %d rows marked for the next build" % rewrite(LEDGER, MARK, "in " + new))
if release_notes.read(new): print("notes: %s has an entry already; it is kept" % new)
elif not a.dry_run: release_notes.write(new, notes); print("notes: written to docs/veil-release-notes.md")

# 3. builds, tests, the brand audit
run(["node", "build-firefox.mjs"], cwd=EXT)
run(["node", "build-firefox.mjs", "edge"], cwd=EXT)
run("npx vitest run --config tests/vitest.config.mjs", cwd=EXT, shell=True)
run(["node", os.path.join("scripts", "audit-brand.mjs")])
if a.dry_run: print("dry run: the checks pass; nothing changed"); sys.exit(0)

# 4. one commit, pushed
msg = "PRISM extension %s: %s" % (new, notes.splitlines()[0].rstrip("."))
rest = "\n".join(notes.splitlines()[1:]).strip()
if rest: msg += "\n\n" + rest
if a.trailer: msg += "\n\n" + "\n".join(a.trailer)
run(["git", "add", "-A"])
r = subprocess.run(["git", "commit", "-q", "-F", "-"], cwd=ROOT, input=msg, text=True, encoding="utf-8")
if r.returncode != 0: sys.exit("stopped: the commit was refused; the changes are staged")
run(["git", "push", "-q", "origin", "main"])
print("PRISM extension %s is committed and pushed. The stores: python scripts/release/publish-extension.py --dry-run" % new)
