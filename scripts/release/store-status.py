#!/usr/bin/env python
"""What each store has of the PRISM extension, in one answer. Reads only; nothing is sent or changed.

    python scripts/release/store-status.py

Chrome (publish-chrome.py --status), Firefox (publish-firefox.py --status) and the App Store (publish-apple.mjs --status) say the
version each lists and the one in review. Microsoft's interface cannot read a listing, so Edge is read from its public page.
"""
import io, json, os, re, subprocess, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.join(os.path.dirname(os.path.dirname(HERE)), "prototypes", "prism-veil-extension", "manifest.json")
with io.open(EXT, encoding="utf-8") as f: print("source: version %s" % json.load(f)["version"])


def say(name, cmd, most=3):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    lines = [l for l in (r.stdout + r.stderr).splitlines() if l.strip()]
    for l in (lines or ["no answer"])[:most]: print("%-8s %s" % (name, l))


say("chrome", [sys.executable, os.path.join(HERE, "publish-chrome.py"), "--status"])
say("firefox", [sys.executable, os.path.join(HERE, "publish-firefox.py"), "--status"])
try:
    # the listing's public data, the address the store's own page reads; no identifiers are sent
    req = urllib.request.Request("https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/gknihggmfffmpocbfakckhkdlnhlegcb", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r: d = json.loads(r.read().decode("utf-8"))
    print("%-8s store: listed version %s" % ("edge", d.get("version")))
except Exception as e:
    print("%-8s the public page gave no version (%s); Partner Center shows it" % ("edge", str(e)[:80]))
say("iphone", ["node", os.path.join(HERE, "publish-apple.mjs"), "--status"])
say("mac", ["node", os.path.join(HERE, "publish-apple.mjs"), "--mac", "--status"])
