#!/usr/bin/env python
"""The PRISM extension's Edge package sent to Microsoft Edge Add-ons as an update, and submitted for Microsoft's review.

    python scripts/release/publish-edge.py [--zip <package.zip>] [--dry-run] [--upload-only] [--daytime]

- The package is prototypes/prism-veil-extension/dist/prism-extension-edge-<version>.zip for the version in the source's manifest
  (node build-firefox.mjs edge makes it), or the one --zip names.
- The owner's access is in ~/.prism/edge.env, outside the repository, two lines: EDGE_CLIENT_ID=... and EDGE_API_KEY=...
  (Partner Center, Microsoft Edge, Publish API). The script reads it and never prints either value. A key has an expiry date
  that Partner Center shows; a refused key (HTTP 401) means a new one is made there.
- Checks before anything is sent: the package's manifest has the store's name and the version, there is no start page and no
  compressed file in it (Edge refuses a package that holds one), and the access is accepted.
- --dry-run does the checks and sends nothing. The interface has no call that reads the listing's version, so a package with
  nothing new is refused by Microsoft at the publish step (NoModulesUpdated), not here.
- --upload-only sends the package to the draft and does not submit it.
- The notes for certification are docs/veil-edge-certification-notes.md.
- On a weekday an upload waits for the evening (the public-after-hours rule; weekends at any hour), --daytime to override.
- The interface updates a listing that exists. The listing's text and pictures are changed in Partner Center.

The Microsoft Edge Add-ons API, version 1.1 (learn.microsoft.com/microsoft-edge/extensions/update/api/using-addons-api, read 2026-12-08).
"""
import argparse, io, json, os, re, sys, time, urllib.error, urllib.request, zipfile

PRODUCT = "d020900f-5af4-4852-8a88-8db6c1f4ce6a"   # PRISM by Entangled in Partner Center (Store ID 0RDCKDZVCZGQ)
API = "https://api.addons.microsoftedge.microsoft.com/v1/products/" + PRODUCT
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EXT = os.path.join(ROOT, "prototypes", "prism-veil-extension")
KEYS = os.path.expanduser("~/.prism/edge.env")
NOTES = os.path.join(ROOT, "docs", "veil-edge-certification-notes.md")

ap = argparse.ArgumentParser()
ap.add_argument("--zip")
ap.add_argument("--dry-run", action="store_true")
ap.add_argument("--upload-only", action="store_true")
ap.add_argument("--daytime", action="store_true", help="allow the upload in Eastern daytime")
a = ap.parse_args()

# ---- the package
with io.open(os.path.join(EXT, "manifest.json"), encoding="utf-8") as f: src_version = json.load(f)["version"]
path = a.zip or os.path.join(EXT, "dist", "prism-extension-edge-%s.zip" % src_version)
if not os.path.exists(path): sys.exit("no package at %s (node build-firefox.mjs edge makes it)" % path)
with zipfile.ZipFile(path) as z:
    names = z.namelist(); man = json.loads(z.read("manifest.json").decode("utf-8"))
version = man["version"]
if man.get("name") != "PRISM by Entangled": sys.exit("the package's name is %r: this is not the store build" % man.get("name"))
if any(re.match(r"ntp\.(html|js|css)$", n) for n in names): sys.exit("the package has the start page: this is not the store build")
packed = [n for n in names if re.search(r"\.(gz|zip|7z|rar|tgz|bz2|xz)$", n, re.I)]
if packed: sys.exit("the package holds a compressed file, which Edge refuses: %s (this is not the edge build)" % ", ".join(packed[:3]))
if not a.zip and version != src_version: sys.exit("the package is %s and the source is %s: build again" % (version, src_version))
print("package: %s, version %s, %.1f MB, %d files" % (os.path.basename(path), version, os.path.getsize(path) / 1e6, len(names)))

# ---- the owner's access
if not os.path.exists(KEYS): sys.exit("no %s: Partner Center, Microsoft Edge, Publish API makes the two values" % KEYS)
k = {}
with io.open(KEYS, encoding="utf-8-sig") as f:
    for line in f:
        if "=" in line: n, v = line.split("=", 1); k[n.strip()] = v.strip()
for need in ("EDGE_CLIENT_ID", "EDGE_API_KEY"):
    if not k.get(need): sys.exit("%s has no %s" % (KEYS, need))


def call(method, url, body=None, ctype=None):
    """(status, headers, parsed body). A refusal ends the run with Microsoft's words, never with the key."""
    req = urllib.request.Request(url, data=body, method=method)
    req.add_header("Authorization", "ApiKey " + k["EDGE_API_KEY"]); req.add_header("X-ClientID", k["EDGE_CLIENT_ID"])
    if ctype: req.add_header("Content-Type", ctype)
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            raw = r.read().decode("utf-8", "replace")
            try: parsed = json.loads(raw) if raw.strip() else {}
            except ValueError: parsed = {"message": raw[:300]}
            return r.status, r.headers, parsed
    except urllib.error.HTTPError as e:
        return e.code, e.headers, {"message": e.read().decode("utf-8", "replace")[:600]}


def wait(url, what):
    """Asks until the operation is no longer in progress; a failure ends the run with Microsoft's reason."""
    for _ in range(120):
        code, _h, r = call("GET", url)
        st = r.get("status")
        if st == "Succeeded": return r
        if st and st != "InProgress" or code >= 400 or (code == 200 and not st):
            more = "; ".join((e.get("message", "") if isinstance(e, dict) else str(e)) for e in (r.get("errors") or []))
            sys.exit("%s failed (HTTP %d): %s %s %s" % (what, code, r.get("errorCode") or "", r.get("message") or "", more))
        time.sleep(5)
    sys.exit("%s: no answer after ten minutes; Partner Center shows where it stands" % what)


# the access, read-only: an operation that does not exist is 404 with a good key and 401 with a refused one
code, _h, r = call("GET", API + "/submissions/operations/00000000-0000-0000-0000-000000000000")
if code == 401: sys.exit("Microsoft refused the saved access (HTTP 401): the key may have expired; make a new one in Partner Center, Publish API")
if code not in (200, 404): sys.exit("the access check answered HTTP %d: %s" % (code, r.get("message", "")[:300]))
print("store: the access is accepted (the interface cannot read the listed version)")
notes = ""
if os.path.exists(NOTES):
    with io.open(NOTES, encoding="utf-8") as f: notes = f.read().strip()
print("notes for certification: %s" % ("%d characters" % len(notes) if notes else "none"))
if a.dry_run: print("dry run: the checks pass; nothing sent"); sys.exit(0)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import eastern
if eastern.daytime() and not (a.daytime or os.environ.get("PRISM_DAYTIME") == "1"):
    sys.exit("it is a weekday before 6 PM Eastern: an upload waits for the evening (--daytime to override); nothing sent")

# ---- the package into the draft
with io.open(path, "rb") as f: data = f.read()
code, h, r = call("POST", API + "/submissions/draft/package", data, "application/zip")
op = (h.get("Location") or "").rstrip("/").split("/")[-1] if h else ""
if code != 202 or not op: sys.exit("the upload was refused (HTTP %d): %s" % (code, r.get("message", "")))
wait(API + "/submissions/draft/package/operations/" + op, "the upload")
print("uploaded: the draft holds version %s" % version)
if a.upload_only: print("upload only: not submitted; Partner Center has the draft"); sys.exit(0)

# ---- submitted for review
code, h, r = call("POST", API + "/submissions", json.dumps({"notes": notes}).encode("utf-8"), "application/json")
op = (h.get("Location") or "").rstrip("/").split("/")[-1] if h else ""
if code != 202 or not op: sys.exit("the submit was refused (HTTP %d): %s; the draft holds the package" % (code, r.get("message", "")))
r = wait(API + "/submissions/operations/" + op, "the submit")
print("submitted for review: version %s (%s)" % (version, r.get("message") or "accepted"))
