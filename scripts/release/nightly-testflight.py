"""The nightly TestFlight build of the PRISM app for iPhone (2026-12-10: test builds each night when there are changes; the stores
take one update a week, on the weekend, of the build that was tested).

Each run:
  1. Looks at the extension and the Safari app as committed (HEAD). If neither changed since the last nightly build, it stops.
     If either has changes not committed, it stops too: a test build is made from committed work only.
  2. Runs the extension's tests and the brand audit. If one fails, nothing is built.
  3. Picks the version: the manifest's, or the next one when the manifest's is already in the App Store (sent or live). A
     weekend update's prepare step then gives the manifest that same version, and its build goes to the App Store.
  4. Asks App Store Connect for the next build number of that version.
  5. Builds the Safari extension, stamps the version in the built copy alone (the tree is not changed), copies it to the Mac,
     sets the two numbers in the Mac's copy of the Xcode project, archives, and uploads. The Internal TestFlight team gets
     every build without a review; nothing reaches the public.

  python scripts/release/nightly-testflight.py            the nightly run (Windows Task Scheduler, "PRISM nightly TestFlight")
  python scripts/release/nightly-testflight.py --now      build even when nothing changed (the weekend update uses this)
  python scripts/release/nightly-testflight.py --dry-run  everything up to the copy to the Mac

The log is ~/.prism/nightly-testflight.log; the last build is kept in ~/.prism/nightly-testflight.json. The Mac VM must be
running. The App Store issuer ID goes to the Mac in the command's environment and is never printed or logged.
"""
import json, os, re, subprocess, sys, tempfile, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
EXT = os.path.join(ROOT, "prototypes", "prism-veil-extension")
HOME = os.path.join(os.path.expanduser("~"), ".prism")
STATE = os.path.join(HOME, "nightly-testflight.json")
LOG = os.path.join(HOME, "nightly-testflight.log")
MAC = "entangled.world@192.168.33.128"
KEY = os.path.join(os.path.expanduser("~"), ".ssh", "merge_mac")
SSH_OPTS = ["-i", KEY, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20"]
PBX = "targets/safari-app/PRISM by Entangled/PRISM by Entangled.xcodeproj/project.pbxproj"
WATCH = ["prototypes/prism-veil-extension", "targets/safari-app"]


def log(line):
    stamp = time.strftime("%Y-%m-%d %H:%M")
    print(line)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write("%s  %s\n" % (stamp, line))


def run(cmd, cwd=ROOT, shell=False, env=None):
    r = subprocess.run(cmd, cwd=cwd, shell=shell, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def tool(name, windows_path):
    return windows_path if os.path.exists(windows_path) else name


def main():
    now, dry = "--now" in sys.argv, "--dry-run" in sys.argv
    os.makedirs(HOME, exist_ok=True)
    state = json.load(open(STATE, encoding="utf-8")) if os.path.exists(STATE) else {}

    # 1. what is committed, and whether it changed
    key = "/".join(run(["git", "rev-parse", "HEAD:" + p])[1].strip() for p in WATCH)
    if key == state.get("key") and not now:
        log("nothing new since build %s (%s): no build" % (state.get("build", "?"), state.get("version", "?")))
        return 0
    code, dirty = run(["git", "status", "--porcelain", "--"] + WATCH)
    if dirty.strip():
        log("changes not committed in the extension or the Safari app: no build tonight")
        return 1

    # 2. the checks
    code, out = run("npx vitest run --config prototypes/prism-veil-extension/tests/vitest.config.mjs", shell=True)
    m = re.search(r"Tests\s+(?:\x1b\[[0-9;]*m)*\s*(\d+) passed", re.sub(r"\x1b\[[0-9;]*m", "", out))
    if code != 0:
        log("the extension's tests failed: no build")
        return 1
    code, out2 = run(["node", "scripts/audit-brand.mjs"])
    if code != 0:
        log("the brand audit failed: no build")
        return 1

    # 3. the version
    manifest = json.load(open(os.path.join(EXT, "manifest.json"), encoding="utf-8"))["version"]
    code, status = run(["node", "scripts/release/publish-apple.mjs", "--status"])
    if code != 0:
        log("App Store Connect did not answer: no build")
        return 1
    in_store = set(re.findall(r"^store: version (\S+),", status, re.M))
    version = manifest
    if manifest in in_store:
        a, b, c = manifest.split(".")
        version = "%s.%s.%d" % (a, b, int(c) + 1)

    # 4. the build number
    code, nb = run(["node", "scripts/release/publish-apple.mjs", "--version", version, "--next-build"])
    m2 = re.search(r"^next-build: (\d+)", nb, re.M)
    if code != 0 or not m2:
        log("no next build number from App Store Connect: no build")
        return 1
    build = int(m2.group(1))
    # Apple lists a build only once it is processing, some minutes after the upload: the last build made here counts too
    if state.get("version") == version: build = max(build, int(state.get("build", 0)) + 1)

    # 5. build, stamp, copy, archive, upload
    code, out = run(["node", "build-firefox.mjs", "safari"], cwd=EXT)
    if code != 0:
        log("the Safari build failed: no build")
        return 1
    mp = os.path.join(EXT, "dist", "safari", "manifest.json")
    m3 = json.load(open(mp, encoding="utf-8")); m3["version"] = version
    f = open(mp, "w", encoding="utf-8"); json.dump(m3, f, indent=2); f.write("\n"); f.close()
    tgz = os.path.join(tempfile.gettempdir(), "prism-nightly-src.tgz")
    code, out = run([tool("tar", r"C:\Windows\System32\tar.exe"), "-czf", tgz, "targets/safari-app", "prototypes/prism-veil-extension/dist/safari"])
    if code != 0:
        log("packing the source failed: no build")
        return 1
    if dry:
        log("dry run: would build %s (%d) from %s; nothing sent" % (version, build, run(["git", "rev-parse", "--short", "HEAD"])[1].strip()))
        return 0
    issuer = (re.search(r"^\s*APPLE_ISSUER_ID\s*=\s*(\S+)", open(os.path.join(HOME, "apple.env"), encoding="utf-8").read(), re.M) or [None, ""])[1].strip('"')
    if not issuer:
        log("no APPLE_ISSUER_ID in ~/.prism/apple.env: no build")
        return 1
    ssh, scp = tool("ssh", r"C:\Windows\System32\OpenSSH\ssh.exe"), tool("scp", r"C:\Windows\System32\OpenSSH\scp.exe")
    code, out = run([scp] + SSH_OPTS + [tgz, MAC + ":/tmp/prism-nightly-src.tgz"])
    if code != 0:
        log("the Mac did not take the copy (is the VM running?): no build")
        return 1
    remote = (
        "export DEVELOPER_DIR=$HOME/Downloads/Xcode.app/Contents/Developer; read ISS; set -e; cd ~/prism-pc; "
        "tar -xzf /tmp/prism-nightly-src.tgz; rm -rf out/PRISM.xcarchive out/export; "
        "sed -i '' -e 's/MARKETING_VERSION = [0-9.]*;/MARKETING_VERSION = %s;/' -e 's/CURRENT_PROJECT_VERSION = [0-9]*;/CURRENT_PROJECT_VERSION = %d;/' '%s'; "
        "cd 'targets/safari-app/PRISM by Entangled'; "
        "xcodebuild -scheme 'PRISM by Entangled' -configuration Release -destination 'generic/platform=iOS' "
        "-archivePath ~/prism-pc/out/PRISM.xcarchive CODE_SIGNING_ALLOWED=NO archive > ~/prism-pc/out/nightly-archive.log 2>&1; "
        "K=$(/bin/ls ~/.appstoreconnect/private_keys/AuthKey_*.p8 | head -1); KID=$(basename $K .p8 | sed 's/AuthKey_//'); "
        "xcodebuild -exportArchive -archivePath ~/prism-pc/out/PRISM.xcarchive -exportPath ~/prism-pc/out/export "
        "-exportOptionsPlist ~/prism-mac-tools/export.plist -allowProvisioningUpdates -authenticationKeyPath $K "
        "-authenticationKeyID $KID -authenticationKeyIssuerID $ISS 2>&1 | tail -25"
    ) % (version, build, PBX)
    # bytes, not text: Windows turns a text newline into CR LF, and the CR then ends the issuer ID on the Mac
    r = subprocess.run([ssh] + SSH_OPTS + [MAC, remote], input=(issuer + "\n").encode("ascii"), capture_output=True)
    out = (r.stdout + r.stderr).decode("utf-8", "replace").replace(issuer, "<issuer>")
    if r.returncode != 0 or "EXPORT SUCCEEDED" not in out:
        why = [l.strip() for l in out.splitlines() if re.search(r"error|failed|redundant|already", l, re.I)][-3:]
        log("the build or the upload on the Mac failed (see ~/prism-pc/out/nightly-archive.log there): %s" % " | ".join(why))
        return 1
    head = run(["git", "rev-parse", "--short", "HEAD"])[1].strip()
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump({"key": key, "version": version, "build": build, "commit": head, "at": time.strftime("%Y-%m-%d %H:%M")}, f, indent=2)
    log("uploaded %s (%d) from %s to TestFlight (%s tests passed)" % (version, build, head, m.group(1) if m else "all"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
