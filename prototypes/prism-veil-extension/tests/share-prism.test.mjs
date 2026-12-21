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

  it("is the last row for all sites: an icon, two words, one Share button", async () => {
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
