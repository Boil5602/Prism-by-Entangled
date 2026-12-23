#!/usr/bin/env node
// The PRISM extension's iPhone version in App Store Connect: the build the Mac uploaded is chosen for a new App Store version,
// the notes are set, and the version is sent for Apple's review.
//
//     node scripts/release/publish-apple.mjs [--status] [--dry-run] [--version 0.9.134] [--notes "<what is new>"] [--pictures <folder>] [--preview <film.mp4>] [--mac] [--daytime]
//
// - The owner's access is outside the repository: ~/.prism/AuthKey_<Key ID>.p8 (App Store Connect, Users and Access,
//   Integrations; downloaded once) and ~/.prism/apple.env with APPLE_ISSUER_ID=... The script signs a twenty-minute token with
//   the key and never prints the key or the token.
// - The version is the source manifest's unless --version names one. The notes are the version's entry in
//   docs/veil-release-notes.md unless --notes gives them (Apple's limit is 4000 characters).
// - The build is the newest one of that version that Apple has finished processing. The Mac makes and uploads it; with none
//   there the script stops and says so.
// - --mac does the same for the Mac version (pictures of 1280 x 800, 1440 x 900, 2560 x 1600 or 2880 x 1800; no film). The
//   Mac's first version takes its text from the newest iPhone version.
// - --status reads the versions and the builds and changes nothing. --dry-run does every check and changes nothing.
// - --pictures replaces the listing's iPhone pictures with the PNG files of that folder, in name order (1320 x 2868, the 6.9 inch
//   size; assets/store/iphone/made). Apple takes new pictures only with a new version. Pictures of other iPhone sizes are taken
//   off, so every size shows the new ones scaled. Without --pictures the listing keeps the pictures it has.
// - --preview sets the listing's one app preview, a film of 15 to 30 seconds, 886 x 1920 (assets/store/standin/cut-demo.py
//   --preview makes it). Like the pictures it goes in only with a new version, and the film it replaces is taken off. The still
//   Apple shows before the film plays is its picture at five seconds. Not yet run against Apple (written 2026-12-08).
// - A version of this number that is still being prepared is reused. The release setting is "after approval".
// - A build with no export answer stops the run: that answer is the company's to give, once, in the app's Info.plist
//   (ITSAppUsesNonExemptEncryption) or in App Store Connect.
// - On a weekday a submit waits for the evening (the public-after-hours rule; weekends at any hour), --daytime to override.
//
// The App Store Connect API, version 1 (developer.apple.com/documentation/appstoreconnectapi).
import { createSign, createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const APP = "6837872114";   // PRISM by Entangled in the App Store
const API = "https://api.appstoreconnect.apple.com";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOME = join(homedir(), ".prism");
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const stop = (m) => { console.error(m); process.exit(1); };
// --mac: the same steps for the Mac version of the app (2026-12-21). Its builds, versions and reviews are a line of their own.
const MAC = flag("--mac"), PLATFORM = MAC ? "MAC_OS" : "IOS", NAME = MAC ? "Mac" : "iPhone";
const SHOT = MAC ? "APP_DESKTOP" : "APP_IPHONE_67", SHOT_KIND = MAC ? /^APP_DESKTOP/ : /^APP_IPHONE_/;
const SIZES = MAC ? ["1280x800", "1440x900", "2560x1600", "2880x1800"] : ["1320x2868"];

// ---- the owner's access
const keyFile = existsSync(HOME) ? readdirSync(HOME).find((n) => /^AuthKey_[A-Z0-9]+\.p8$/.test(n)) : undefined;
if (!keyFile) stop(`no AuthKey_<Key ID>.p8 in ${HOME}: App Store Connect, Users and Access, Integrations makes it`);
const keyId = keyFile.slice(8, -3);
const envPath = join(HOME, "apple.env");
if (!existsSync(envPath)) stop(`no ${envPath}: one line, APPLE_ISSUER_ID=<the Issuer ID on the same page>`);
const issuer = (readFileSync(envPath, "utf8").match(/^\s*APPLE_ISSUER_ID\s*=\s*(\S+)/m) || [])[1];
if (!issuer) stop(`${envPath} has no APPLE_ISSUER_ID`);
const b64 = (x) => Buffer.from(x).toString("base64url");
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const body = b64(JSON.stringify({ iss: issuer, iat: now, exp: now + 1100, aud: "appstoreconnect-v1" }));
  const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: readFileSync(join(HOME, keyFile)), dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64(sig)}`;
}
const bearer = token();
async function call(method, path, body) {
  const r = await fetch(API + path, { method, headers: { Authorization: "Bearer " + bearer, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = {}; try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text.slice(0, 300) }; }
  if (!r.ok) {
    const why = (json.errors || []).map((e) => `${e.code}: ${e.detail || e.title}`).join("; ") || json.raw || "";
    if (r.status === 401) stop("Apple refused the saved access (HTTP 401): the key, its Key ID or the Issuer ID is wrong, or the key was revoked");
    stop(`${method} ${path.split("?")[0]}: HTTP ${r.status} ${why}`);
  }
  return json;
}

// ---- what the store has
const versions = (await call("GET", `/v1/apps/${APP}/appStoreVersions?filter[platform]=${PLATFORM}&limit=6`)).data || [];
for (const v of versions) console.log(`store: version ${v.attributes.versionString}, ${v.attributes.appStoreState}, release ${v.attributes.releaseType}`);
const want = value("--version") || JSON.parse(readFileSync(join(ROOT, "prototypes", "prism-veil-extension", "manifest.json"), "utf8")).version;
const builds = (await call("GET", `/v1/builds?filter[app]=${APP}&filter[preReleaseVersion.version]=${want}&filter[preReleaseVersion.platform]=${PLATFORM}&sort=-uploadedDate&limit=5`)).data || [];
for (const b of builds) console.log(`build: ${want} (${b.attributes.version}), ${b.attributes.processingState}, uploaded ${b.attributes.uploadedDate}, export answer ${b.attributes.usesNonExemptEncryption === null ? "none" : "given"}`);
if (!builds.length) console.log(`build: none of version ${want} yet`);
if (flag("--status")) process.exit(0);
// --next-build: the build number the next upload of this version takes (the nightly TestFlight build asks, 2026-12-10)
if (flag("--next-build")) { const top = Math.max(0, ...builds.map((b) => parseInt(b.attributes.version, 10) || 0)); console.log(`next-build: ${top + 1}`); process.exit(0); }

// ---- the checks
const live = versions.find((v) => v.attributes.versionString === want && !/PREPARE_FOR_SUBMISSION|REJECTED|DEVELOPER_REJECTED|METADATA_REJECTED|INVALID_BINARY/.test(v.attributes.appStoreState));
if (live) stop(`version ${want} is already ${live.attributes.appStoreState} in the store; nothing to send`);
const busy = versions.find((v) => /WAITING_FOR_REVIEW|IN_REVIEW|PENDING_DEVELOPER_RELEASE|PROCESSING_FOR_APP_STORE/.test(v.attributes.appStoreState));
if (busy) stop(`version ${busy.attributes.versionString} is ${busy.attributes.appStoreState}; a new version waits until that one is out`);
const build = builds.find((b) => b.attributes.processingState === "VALID" && !b.attributes.expired);
if (!build) stop(`no finished build of version ${want} in App Store Connect: the Mac makes and uploads it first`);
if (build.attributes.usesNonExemptEncryption === null) stop("the build has no export answer: it is given once in the app's Info.plist or in App Store Connect, by the company");
let notes = (value("--notes") || "").trim();
if (!notes) {
  const file = join(ROOT, "docs", "veil-release-notes.md");
  const m = existsSync(file) && readFileSync(file, "utf8").replace(/\r\n/g, "\n").match(new RegExp(`^## ${want.replace(/\./g, "\\.")}[ \\t]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m"));
  notes = m ? m[1].trim() : "";
}
if (!notes) stop(`no --notes and no entry for ${want} in docs/veil-release-notes.md`);
if (notes.length > 4000) stop(`the notes are ${notes.length} characters; Apple's limit is 4000`);
// the pictures, checked before anything changes: PNG, 1320 x 2868, ten at most
const picDir = value("--pictures") ? resolve(value("--pictures")) : "";
const pics = picDir ? readdirSync(picDir).filter((n) => /\.png$/i.test(n)).sort().map((n) => ({ name: n, data: readFileSync(join(picDir, n)) })) : [];
if (picDir && (!pics.length || pics.length > 10)) stop(`--pictures: ${pics.length} PNG files in ${picDir}; Apple takes one to ten`);
for (const p of pics) { const w = p.data.readUInt32BE(16), h = p.data.readUInt32BE(20); if (!SIZES.includes(`${w}x${h}`)) stop(`--pictures: ${p.name} is ${w} x ${h}, not ${SIZES.join(" or ")}`); }
const filmPath = value("--preview") ? resolve(value("--preview")) : "";
const film = filmPath ? { name: filmPath.split(sep).pop(), data: readFileSync(filmPath) } : null;
if (film && MAC) stop("--preview: the film is made for the iPhone; the Mac listing takes none here");
if (film && (!/\.mp4$/i.test(film.name) || film.data.length > 500e6)) stop(`--preview: ${film.name} must be an .mp4 file of 500 MB at most`);
console.log(`chosen: build ${build.attributes.version} of ${want}; notes ${notes.length} characters; ${pics.length ? pics.length + " new pictures" : "the pictures stay"}; ${film ? "a new preview film" : "the preview stays"}`);
if (flag("--dry-run")) { console.log("dry run: the checks pass; nothing changed"); process.exit(0); }
const now = new Date(); const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(now);
const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now));
if (!/Sat|Sun/.test(day) && hour >= 8 && hour < 18 && !flag("--daytime") && process.env.PRISM_DAYTIME !== "1") stop("it is a weekday before 6 PM Eastern: a submit waits for the evening (--daytime to override); nothing sent");

// ---- the version, its build and its notes
const app = { data: { type: "apps", id: APP } };
let ver = versions.find((v) => v.attributes.versionString === want);
// the Mac's record began with an empty version 1.0 in preparation: that one takes this number, since Apple holds one such version a platform
const prep = !ver && MAC ? versions.find((v) => v.attributes.appStoreState === "PREPARE_FOR_SUBMISSION") : null;
if (prep) ver = (await call("PATCH", `/v1/appStoreVersions/${prep.id}`, { data: { type: "appStoreVersions", id: prep.id, attributes: { versionString: want, releaseType: "AFTER_APPROVAL" } } })).data;
if (!ver) ver = (await call("POST", "/v1/appStoreVersions", { data: { type: "appStoreVersions", attributes: { platform: PLATFORM, versionString: want, releaseType: "AFTER_APPROVAL" }, relationships: { app } } })).data;
await call("PATCH", `/v1/appStoreVersions/${ver.id}/relationships/build`, { data: { type: "builds", id: build.id } });
const locs = (await call("GET", `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data || [];
// A platform's first version has no "what is new" (Apple refuses the field) and an empty listing. The Mac's first version takes
// its text, its copyright and its notes and contact for the reviewer from the newest iPhone version, with one line for the
// reviewer on where the extension is turned on in Safari on a Mac. Nothing of the contact is printed.
const first = !versions.some((v) => v.id !== ver.id && /READY_FOR_SALE|REPLACED_WITH_NEW_VERSION|REMOVED_FROM_SALE/.test(v.attributes.appStoreState));
if (first && MAC) {
  const from = ((await call("GET", `/v1/apps/${APP}/appStoreVersions?filter[platform]=IOS&limit=1`)).data || [])[0];
  if (!from) stop("no iPhone version to take the listing's text from");
  const src = (await call("GET", `/v1/appStoreVersions/${from.id}/appStoreVersionLocalizations`)).data || [];
  for (const l of locs) {
    const o = src.find((x) => x.attributes.locale === l.attributes.locale) || src[0]; if (!o) continue;
    const a = {}; for (const k of ["description", "keywords", "marketingUrl", "supportUrl", "promotionalText"]) if (o.attributes[k]) a[k] = o.attributes[k];
    await call("PATCH", `/v1/appStoreVersionLocalizations/${l.id}`, { data: { type: "appStoreVersionLocalizations", id: l.id, attributes: a } });
  }
  if (from.attributes.copyright) await call("PATCH", `/v1/appStoreVersions/${ver.id}`, { data: { type: "appStoreVersions", id: ver.id, attributes: { copyright: from.attributes.copyright } } });
  const rd = (await call("GET", `/v1/appStoreVersions/${from.id}/appStoreReviewDetail`)).data;
  const mine = (await call("GET", `/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`)).data;
  if (rd) {
    const a = {}; for (const k of ["contactFirstName", "contactLastName", "contactPhone", "contactEmail", "demoAccountRequired"]) if (rd.attributes[k] !== null && rd.attributes[k] !== undefined) a[k] = rd.attributes[k];
    a.notes = ("On a Mac: open the app, press its button, and turn PRISM on in Safari, Settings, Extensions. Then allow it on a website, or on every website.\n\n" + (rd.attributes.notes || "")).slice(0, 4000);
    if (mine) await call("PATCH", `/v1/appStoreReviewDetails/${mine.id}`, { data: { type: "appStoreReviewDetails", id: mine.id, attributes: a } });
    else await call("POST", "/v1/appStoreReviewDetails", { data: { type: "appStoreReviewDetails", attributes: a, relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: ver.id } } } } });
  }
  console.log(`version ${want}: the first for the Mac; its text, copyright and reviewer's notes are taken from iPhone version ${from.attributes.versionString}`);
}
if (!first) for (const l of locs) await call("PATCH", `/v1/appStoreVersionLocalizations/${l.id}`, { data: { type: "appStoreVersionLocalizations", id: l.id, attributes: { whatsNew: notes } } });
console.log(`version ${want}: build ${build.attributes.version} chosen${first ? "; a first version, so no notes" : `, notes set in ${locs.length} language(s)`}`);

// ---- the pictures
for (const l of pics.length ? locs : []) {
  const sets = (await call("GET", `/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets?limit=50`)).data || [];
  let set = null;
  for (const st of sets.filter((x) => SHOT_KIND.test(x.attributes.screenshotDisplayType))) {
    for (const old of (await call("GET", `/v1/appScreenshotSets/${st.id}/appScreenshots?limit=50`)).data || []) await call("DELETE", `/v1/appScreenshots/${old.id}`);
    if (st.attributes.screenshotDisplayType === SHOT) set = st; else await call("DELETE", `/v1/appScreenshotSets/${st.id}`);
  }
  if (!set) set = (await call("POST", "/v1/appScreenshotSets", { data: { type: "appScreenshotSets", attributes: { screenshotDisplayType: SHOT }, relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: l.id } } } } })).data;
  const ids = [];
  for (const p of pics) {
    const shot = (await call("POST", "/v1/appScreenshots", { data: { type: "appScreenshots", attributes: { fileName: p.name, fileSize: p.data.length }, relationships: { appScreenshotSet: { data: { type: "appScreenshotSets", id: set.id } } } } })).data;
    for (const op of shot.attributes.uploadOperations || []) {
      const headers = {}; for (const h of op.requestHeaders || []) headers[h.name] = h.value;
      const r = await fetch(op.url, { method: op.method, headers, body: p.data.subarray(op.offset, op.offset + op.length) });
      if (!r.ok) stop(`the upload of ${p.name} was refused (HTTP ${r.status}); the version is left in preparation, not submitted`);
    }
    await call("PATCH", `/v1/appScreenshots/${shot.id}`, { data: { type: "appScreenshots", id: shot.id, attributes: { uploaded: true, sourceFileChecksum: createHash("md5").update(p.data).digest("hex") } } });
    ids.push(shot.id);
  }
  await call("PATCH", `/v1/appScreenshotSets/${set.id}/relationships/appScreenshots`, { data: ids.map((id) => ({ type: "appScreenshots", id })) });
  // Apple reads each picture after the upload; a submit before that is refused
  for (let i = 0; i < 60; i++) {
    const st = ((await call("GET", `/v1/appScreenshotSets/${set.id}/appScreenshots?limit=50`)).data || []).map((x) => (x.attributes.assetDeliveryState || {}).state);
    if (st.includes("FAILED")) stop("Apple refused a picture after the upload; the version is left in preparation, not submitted");
    if (st.length === pics.length && st.every((x) => x === "COMPLETE")) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  console.log(`pictures: ${pics.length} set for ${MAC ? "the Mac" : "the 6.9 inch iPhone"}`);
}

// ---- the preview film
for (const l of film ? locs : []) {
  const sets = (await call("GET", `/v1/appStoreVersionLocalizations/${l.id}/appPreviewSets?limit=50`)).data || [];
  let set = null;
  for (const st of sets.filter((x) => /^IPHONE_/.test(x.attributes.previewType))) {
    for (const old of (await call("GET", `/v1/appPreviewSets/${st.id}/appPreviews?limit=50`)).data || []) await call("DELETE", `/v1/appPreviews/${old.id}`);
    if (st.attributes.previewType === "IPHONE_67") set = st; else await call("DELETE", `/v1/appPreviewSets/${st.id}`);
  }
  if (!set) set = (await call("POST", "/v1/appPreviewSets", { data: { type: "appPreviewSets", attributes: { previewType: "IPHONE_67" }, relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: l.id } } } } })).data;
  const pv = (await call("POST", "/v1/appPreviews", { data: { type: "appPreviews", attributes: { fileName: film.name, fileSize: film.data.length, mimeType: "video/mp4", previewFrameTimeCode: "00:00:05:00" }, relationships: { appPreviewSet: { data: { type: "appPreviewSets", id: set.id } } } } })).data;
  for (const op of pv.attributes.uploadOperations || []) {
    const headers = {}; for (const h of op.requestHeaders || []) headers[h.name] = h.value;
    const r = await fetch(op.url, { method: op.method, headers, body: film.data.subarray(op.offset, op.offset + op.length) });
    if (!r.ok) stop(`the upload of ${film.name} was refused (HTTP ${r.status}); the version is left in preparation, not submitted`);
  }
  await call("PATCH", `/v1/appPreviews/${pv.id}`, { data: { type: "appPreviews", id: pv.id, attributes: { uploaded: true, sourceFileChecksum: createHash("md5").update(film.data).digest("hex") } } });
  // Apple reads the film after the upload, which takes minutes; a submit before that is refused
  let state = "";
  for (let i = 0; i < 180 && state !== "COMPLETE"; i++) {
    state = (((await call("GET", `/v1/appPreviews/${pv.id}`)).data.attributes.assetDeliveryState) || {}).state || "";
    if (state === "FAILED") stop("Apple refused the preview film after the upload; the version is left in preparation, not submitted");
    if (state !== "COMPLETE") await new Promise((r) => setTimeout(r, 5000));
  }
  if (state !== "COMPLETE") stop("Apple had not finished reading the preview film after 15 minutes; the version is left in preparation, not submitted");
  console.log("preview: the film is set for the 6.9 inch iPhone");
}

// ---- sent for review
const open = ((await call("GET", `/v1/reviewSubmissions?filter[app]=${APP}&filter[platform]=${PLATFORM}&filter[state]=READY_FOR_REVIEW`)).data || [])[0];
const sub = open || (await call("POST", "/v1/reviewSubmissions", { data: { type: "reviewSubmissions", attributes: { platform: PLATFORM }, relationships: { app } } })).data;
const items = (await call("GET", `/v1/reviewSubmissions/${sub.id}/items`)).data || [];
if (!items.length) await call("POST", "/v1/reviewSubmissionItems", { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: sub.id } }, appStoreVersion: { data: { type: "appStoreVersions", id: ver.id } } } } });
await call("PATCH", `/v1/reviewSubmissions/${sub.id}`, { data: { type: "reviewSubmissions", id: sub.id, attributes: { submitted: true } } });
console.log(`submitted for review: version ${want} for ${NAME}`);
