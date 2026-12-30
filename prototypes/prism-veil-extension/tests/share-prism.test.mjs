// Share PRISM in the menu's All sites tab (2026-12-11): a phone's share sheet, a PC's clipboard, the one page that links every store.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, "..", "src", f), "utf8");
const realAttach = Element.prototype.attachShadow, realMM = window.matchMedia;
const LINK = "https://entangled.world/prism/extensions";

async function openAllSites({ touch }) {
  window.happyDOM.setURL("https://news.example/");
  window.__prismVeilNS = undefined; window.PrismPopups = undefined;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => null });
  Object.defineProperty(document, "pictureInPictureElement", { configurable: true, get: () => null });
  Element.prototype.attachShadow = function () { return realAttach.call(this, { mode: "open" }); };
  window.matchMedia = (q) => ({ matches: touch && /pointer: ?coarse/.test(q), addEventListener() {}, addListener() {}, removeEventListener() {} });
  window.chrome = {
    storage: { local: { get: (k, cb) => cb({}), set: () => {}, remove: () => {} }, onChanged: { addListener: () => {} } },
    runtime: { onMessage: { addListener: () => {} }, sendMessage: () => {}, getURL: (p) => p },
  };
  (0, eval)(read("core-popups-iso.js"));
  (0, eval)(read("popups-ui.js"));
  const PV = window.__prismVeilNS;
  PV.uiPrefs = {}; PV.setUiPref = (k, v) => { PV.uiPrefs[k] = v; }; PV.veilSite = () => "news.example";
  PV.veilOff = () => false; PV.prefAll = () => false; PV.siteChoice = () => null;
  await vi.advanceTimersByTimeAsync(0);
  const root = () => document.querySelector("prism-popup-button").shadowRoot;
  root().querySelector(".pill").click(); await vi.advanceTimersByTimeAsync(0);
  root().querySelector('[data-q="more"]').click();
  root().querySelectorAll(".qtabs button")[1].click();
  const row = () => [...root().querySelectorAll(".qrow")].find((r) => r.querySelector(".l").textContent === "Share PRISM");
  return { row, button: () => row().querySelector(".qmini") };
}
function stub(share) {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
  return writeText;
}

describe("Share PRISM", () => {
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = ""; });
  afterEach(() => {
    vi.useRealTimers(); Element.prototype.attachShadow = realAttach; window.matchMedia = realMM;
    document.querySelectorAll("prism-popup-button").forEach((h) => h.remove());
  });

  it("has Rate PRISM under it: a press asks the background for the store, and gives no address of its own", async () => {
    const m = await openAllSites({ touch: false }), sent = [];
    window.chrome.runtime.sendMessage = (x) => { sent.push(x); };
    const rows = [...m.row().parentElement.querySelectorAll(".qrow")], rate = rows[rows.length - 1];
    expect(rows.indexOf(m.row())).toBe(rows.length - 2);
    expect(rate.querySelector(".l").textContent).toBe("Rate PRISM");
    expect(rate.querySelector("svg.qi")).not.toBeNull();
    rate.click();
    expect(sent).toEqual([{ type: "pv:rate" }]);
  });
  it("the background opens the store this copy came from, beside the tab the menu was on", async () => {
    const vm = await import("node:vm");
    const open = (base, id, ua, sender) => {
      const fs = [], made = [];
      const deep = () => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : deep()), apply: () => undefined });
      const rest = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : deep()) });
      const chrome = rest({ runtime: rest({ onMessage: { addListener: (f) => fs.push(f) }, lastError: undefined, id, getURL: (p) => base + p }), tabs: rest({ create: (o) => { made.push(o); } }) });
      try { vm.runInContext(readFileSync(join(here, "..", "bg.js"), "utf8"), vm.createContext({ chrome, navigator: { userAgent: ua }, setTimeout, clearTimeout, Promise, console: { log() {}, warn() {}, error() {} }, fetch: async () => ({ ok: false }), self: {} })); } catch { /* only the listener matters here */ }
      fs.forEach((f) => f({ type: "pv:rate", url: "https://evil.example/" }, sender || { tab: { id: 4, index: 2 } }, () => {}));
      return made;
    };
    const CHROME = "Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36", EDGE = CHROME + " Edg/140.0.0.0";
    expect(open("safari-web-extension://ABC/", "x", "Safari")).toEqual([{ url: "https://apps.apple.com/app/id6837872114?action=write-review", active: true, index: 3 }]);
    expect(open("moz-extension://abc/", "prism-veil@entangled.world", "Firefox")[0].url).toBe("https://addons.mozilla.org/firefox/addon/prism-by-entangled/reviews/");
    expect(open("chrome-extension://dhdlohmmnplaadhpafnbmamjciapcnfj/", "dhdlohmmnplaadhpafnbmamjciapcnfj", EDGE)[0].url).toMatch(/^https:\/\/chromewebstore\.google\.com\/detail\/dhdlohmmnplaadhpafnbmamjciapcnfj\/reviews$/);
    expect(open("chrome-extension://gknihggmfffmpocbfakckhkdlnhlegcb/", "gknihggmfffmpocbfakckhkdlnhlegcb", EDGE)[0].url).toBe("https://microsoftedge.microsoft.com/addons/detail/gknihggmfffmpocbfakckhkdlnhlegcb");
    expect(open("chrome-extension://devdevdev/", "devdevdev", EDGE)[0].url).toMatch(/microsoftedge/);
    expect(open("chrome-extension://devdevdev/", "devdevdev", CHROME, {})).toEqual([{ url: "https://chromewebstore.google.com/detail/dhdlohmmnplaadhpafnbmamjciapcnfj/reviews", active: true }]);
  });

  it("is the row before the last for all sites: an icon, two words, one Share button", async () => {
    const m = await openAllSites({ touch: false });
    expect(m.row().querySelector("svg.qi")).not.toBeNull();
    expect(m.button().textContent).toBe("Share");
  });

  it("on a PC copies the link and says so", async () => {
    const share = vi.fn(() => Promise.resolve()), writeText = stub(share);
    const m = await openAllSites({ touch: false });
    m.button().click(); await vi.advanceTimersByTimeAsync(0);
    expect(share).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(m.row().textContent).toContain("Link copied");
  });

  it("on a phone opens the share sheet; closing the sheet copies nothing", async () => {
    const share = vi.fn(() => Promise.reject(Object.assign(new Error("closed"), { name: "AbortError" }))), writeText = stub(share);
    const m = await openAllSites({ touch: true });
    m.button().click(); await vi.advanceTimersByTimeAsync(0);
    expect(share).toHaveBeenCalledWith({ title: "PRISM by Entangled", url: LINK });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("on a phone whose share sheet fails copies the link instead", async () => {
    const share = vi.fn(() => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" }))), writeText = stub(share);
    const m = await openAllSites({ touch: true });
    m.button().click(); await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(m.row().textContent).toContain("Link copied");
  });
});
